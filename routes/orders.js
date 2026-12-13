const express = require('express');
const { all, get, run, transaction } = require('../database/db');

const router = express.Router();

const VALID_PAYMENT_METHODS = new Set(['CASH', 'CARD', 'UPI']);

function round2(value) {
    return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

class HttpError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

/**
 * Normalize and combine duplicate product_id rows in an order payload.
 */
function normalizeOrderItems(rawItems) {
    if (!Array.isArray(rawItems) || rawItems.length === 0) {
        throw new HttpError(400, 'Order must contain at least one item.');
    }

    const combined = new Map();
    for (const item of rawItems) {
        const productId = Number(item?.product_id);
        const quantity = Number(item?.quantity);

        if (!Number.isInteger(productId) || productId <= 0) {
            throw new HttpError(400, 'Each order item must include a valid product_id.');
        }
        if (!Number.isInteger(quantity) || quantity <= 0) {
            throw new HttpError(400, 'Each order item quantity must be a positive integer.');
        }

        combined.set(productId, (combined.get(productId) || 0) + quantity);
    }

    return Array.from(combined.entries()).map(([product_id, quantity]) => ({
        product_id,
        quantity,
    }));
}

/**
 * Fetch order items joined with product metadata for an array of order IDs.
 */
function getItemsForOrders(orderIds) {
    if (orderIds.length === 0) return new Map();

    const placeholders = orderIds.map(() => '?').join(', ');
    const rows = all(
        `SELECT
            oi.id,
            oi.order_id,
            oi.product_id,
            p.sku,
            p.name AS product_name,
            oi.quantity,
            oi.unit_price,
            oi.line_total
         FROM order_items oi
         JOIN products p ON p.id = oi.product_id
         WHERE oi.order_id IN (${placeholders})
         ORDER BY oi.id ASC`,
        orderIds
    );

    const grouped = new Map();
    for (const row of rows) {
        if (!grouped.has(row.order_id)) {
            grouped.set(row.order_id, []);
        }
        grouped.get(row.order_id).push(row);
    }
    return grouped;
}

/**
 * Atomic transaction for creating an order and its line items.
 * Relies on SQL triggers (`trg_prevent_oversell` and `trg_deduct_stock_after_insert`)
 * to validate stock and deduct inventory at the database level.
 */
const createOrderTransaction = transaction((payload) => {
    const items = normalizeOrderItems(payload.items);

    const paymentMethod = String(payload.payment_method || 'CASH').toUpperCase();
    if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
        throw new HttpError(400, 'Payment method must be CASH, CARD, or UPI.');
    }

    const taxRate = payload.tax_rate !== undefined ? Number(payload.tax_rate) : 0.08;
    if (!Number.isFinite(taxRate) || taxRate < 0 || taxRate > 1) {
        throw new HttpError(400, 'Tax rate must be between 0 and 1.');
    }

    const rawDiscount = payload.discount_amount !== undefined ? Number(payload.discount_amount) : 0;
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
        throw new HttpError(400, 'Discount amount must be non-negative.');
    }

    // Resolve authoritative product prices inside the transaction
    const resolvedItems = items.map(({ product_id, quantity }) => {
        const product = get('SELECT id, sku, name, price FROM products WHERE id = ?', [product_id]);
        if (!product) {
            throw new HttpError(404, `Product ID ${product_id} not found.`);
        }
        const unitPrice = round2(product.price);
        const lineTotal = round2(unitPrice * quantity);
        return {
            product_id,
            sku: product.sku,
            name: product.name,
            quantity,
            unit_price: unitPrice,
            line_total: lineTotal,
        };
    });

    const subtotal = round2(resolvedItems.reduce((sum, item) => sum + item.line_total, 0));
    const discountAmount = round2(Math.min(rawDiscount, subtotal));
    const taxableAmount = round2(subtotal - discountAmount);
    const taxAmount = round2(taxableAmount * taxRate);
    const grandTotal = round2(taxableAmount + taxAmount);

    let amountTendered =
        payload.amount_tendered !== undefined && payload.amount_tendered !== ''
            ? round2(Number(payload.amount_tendered))
            : grandTotal;

    if (!Number.isFinite(amountTendered) || amountTendered < 0) {
        throw new HttpError(400, 'Amount tendered must be a valid non-negative number.');
    }

    if (paymentMethod === 'CASH') {
        if (amountTendered + 0.001 < grandTotal) {
            throw new HttpError(
                400,
                `Insufficient cash tendered ($${amountTendered.toFixed(2)}) for total $${grandTotal.toFixed(2)}.`
            );
        }
    } else {
        amountTendered = grandTotal;
    }

    const changeDue = paymentMethod === 'CASH' ? round2(Math.max(0, amountTendered - grandTotal)) : 0;

    // Generate unique sequential receipt number e.g. RCP-2026-0001
    const year = new Date().getFullYear();
    const seqRow = get('SELECT COALESCE(MAX(id), 0) + 1 AS next_seq FROM orders');
    const receiptNumber = `RCP-${year}-${String(seqRow.next_seq).padStart(4, '0')}`;

    const orderResult = run(
        `INSERT INTO orders (
            receipt_number,
            subtotal,
            tax_amount,
            discount_amount,
            grand_total,
            payment_method,
            amount_tendered,
            change_due
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            receiptNumber,
            subtotal,
            taxAmount,
            discountAmount,
            grandTotal,
            paymentMethod,
            amountTendered,
            changeDue,
        ]
    );

    const orderId = orderResult.lastInsertRowid;

    // Insert each line item; SQL triggers enforce stock & auto-deduct inventory
    for (const item of resolvedItems) {
        try {
            run(
                `INSERT INTO order_items (order_id, product_id, quantity, unit_price, line_total)
                 VALUES (?, ?, ?, ?, ?)`,
                [orderId, item.product_id, item.quantity, item.unit_price, item.line_total]
            );
        } catch (err) {
            if (err.message && err.message.includes('Insufficient stock')) {
                throw new HttpError(
                    400,
                    `Insufficient stock for "${item.name}" (${item.sku}). Order rolled back.`
                );
            }
            throw err;
        }
    }

    const order = get('SELECT * FROM orders WHERE id = ?', [orderId]);
    const savedItems = getItemsForOrders([orderId]).get(orderId) || [];

    return {
        order,
        items: savedItems,
        tax_rate: taxRate,
    };
});

/**
 * POST /api/orders
 */
router.post('/', (req, res, next) => {
    try {
        const result = createOrderTransaction(req.body);
        res.status(201).json(result);
    } catch (err) {
        if (err instanceof HttpError) {
            return res.status(err.status).json({ error: err.message });
        }
        if (err.message && err.message.includes('Insufficient stock')) {
            return res.status(400).json({ error: err.message });
        }
        next(err);
    }
});

/**
 * GET /api/orders
 * Returns recent orders and daily sales summary metrics.
 */
router.get('/', (req, res, next) => {
    try {
        const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 25, 1), 100);
        const receiptFilter = typeof req.query.receipt === 'string' ? req.query.receipt.trim() : '';

        const orders = receiptFilter
            ? all(
                  `SELECT * FROM orders
                   WHERE receipt_number LIKE ?
                   ORDER BY created_at DESC, id DESC
                   LIMIT ?`,
                  [`%${receiptFilter}%`, limit]
              )
            : all(
                  `SELECT * FROM orders
                   ORDER BY created_at DESC, id DESC
                   LIMIT ?`,
                  [limit]
              );

        const orderIds = orders.map((o) => o.id);
        const itemsByOrder = getItemsForOrders(orderIds);

        const enrichedOrders = orders.map((order) => ({
            ...order,
            items: itemsByOrder.get(order.id) || [],
        }));

        const todaySummary = get(`
            SELECT
                COUNT(*) AS orders_count,
                COALESCE(SUM(grand_total), 0) AS revenue,
                COALESCE(SUM(subtotal), 0) AS subtotal,
                COALESCE(SUM(tax_amount), 0) AS tax_collected,
                COALESCE(SUM(discount_amount), 0) AS discounts_given
            FROM orders
            WHERE DATE(created_at, 'localtime') = DATE('now', 'localtime')
        `);

        const todayItemsRow = get(`
            SELECT COALESCE(SUM(oi.quantity), 0) AS items_sold
            FROM order_items oi
            JOIN orders o ON o.id = oi.order_id
            WHERE DATE(o.created_at, 'localtime') = DATE('now', 'localtime')
        `);

        const paymentBreakdown = all(`
            SELECT
                payment_method,
                COUNT(*) AS count,
                COALESCE(SUM(grand_total), 0) AS total
            FROM orders
            WHERE DATE(created_at, 'localtime') = DATE('now', 'localtime')
            GROUP BY payment_method
        `);

        const allTimeSummary = get(`
            SELECT
                COUNT(*) AS orders_count,
                COALESCE(SUM(grand_total), 0) AS revenue
            FROM orders
        `);

        res.json({
            orders: enrichedOrders,
            summary: {
                today: {
                    ...todaySummary,
                    items_sold: todayItemsRow.items_sold,
                    payment_breakdown: paymentBreakdown,
                },
                all_time: allTimeSummary,
            },
        });
    } catch (err) {
        next(err);
    }
});

/**
 * GET /api/orders/:id
 */
router.get('/:id', (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'Invalid order ID.' });
        }

        const order = get('SELECT * FROM orders WHERE id = ?', [id]);
        if (!order) {
            return res.status(404).json({ error: 'Order not found.' });
        }

        const items = getItemsForOrders([id]).get(id) || [];
        res.json({ order, items });
    } catch (err) {
        next(err);
    }
});

module.exports = router;
