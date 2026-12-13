const express = require('express');
const { all, get, run } = require('../database/db');

const router = express.Router();

/**
 * Compute inventory summary counts across all products.
 */
function getInventorySummary() {
    return get(`
        SELECT
            COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN stock_quantity <= low_stock_threshold THEN 1 ELSE 0 END), 0) AS low_stock_count,
            COALESCE(SUM(CASE WHEN stock_quantity = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count,
            COALESCE(SUM(stock_quantity), 0) AS total_units
        FROM products
    `);
}

/**
 * Validate and normalize product payload for create/update.
 */
function validateProductInput(body, isUpdate = false) {
    const errors = [];
    const data = {};

    if (!isUpdate || body.sku !== undefined) {
        const sku = typeof body.sku === 'string' ? body.sku.trim().toUpperCase() : '';
        if (!sku) errors.push('SKU is required.');
        else data.sku = sku;
    }

    if (!isUpdate || body.name !== undefined) {
        const name = typeof body.name === 'string' ? body.name.trim() : '';
        if (!name) errors.push('Product name is required.');
        else data.name = name;
    }

    if (!isUpdate || body.category !== undefined) {
        const category = typeof body.category === 'string' && body.category.trim()
            ? body.category.trim()
            : 'General';
        data.category = category;
    }

    if (!isUpdate || body.price !== undefined) {
        const price = Number(body.price);
        if (!Number.isFinite(price) || price < 0) {
            errors.push('Price must be a non-negative number.');
        } else {
            data.price = Math.round(price * 100) / 100;
        }
    }

    if (!isUpdate || body.stock_quantity !== undefined) {
        const stock = Number(body.stock_quantity ?? 0);
        if (!Number.isInteger(stock) || stock < 0) {
            errors.push('Stock quantity must be a non-negative integer.');
        } else {
            data.stock_quantity = stock;
        }
    }

    if (!isUpdate || body.low_stock_threshold !== undefined) {
        const threshold = Number(body.low_stock_threshold ?? 5);
        if (!Number.isInteger(threshold) || threshold < 0) {
            errors.push('Low-stock threshold must be a non-negative integer.');
        } else {
            data.low_stock_threshold = threshold;
        }
    }

    return { errors, data };
}

/**
 * GET /api/products
 * Supports ?search=, ?category=, and ?low_stock=true
 */
router.get('/', (req, res, next) => {
    try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const category = typeof req.query.category === 'string' ? req.query.category.trim() : '';
        const lowStockOnly = req.query.low_stock === 'true' || req.query.low_stock === '1';

        const conditions = [];
        const params = [];

        if (search) {
            conditions.push('(name LIKE ? OR sku LIKE ? OR category LIKE ?)');
            const pattern = `%${search}%`;
            params.push(pattern, pattern, pattern);
        }

        if (category && category.toLowerCase() !== 'all') {
            conditions.push('category = ?');
            params.push(category);
        }

        if (lowStockOnly) {
            conditions.push('stock_quantity <= low_stock_threshold');
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const products = all(
            `SELECT id, sku, name, category, price, stock_quantity, low_stock_threshold, created_at
             FROM products
             ${whereClause}
             ORDER BY
                CASE WHEN stock_quantity = 0 THEN 2 ELSE 0 END,
                name ASC`,
            params
        );

        const categories = all('SELECT DISTINCT category FROM products ORDER BY category ASC').map(
            (row) => row.category
        );

        res.json({
            products,
            categories,
            summary: getInventorySummary(),
        });
    } catch (err) {
        next(err);
    }
});

/**
 * GET /api/products/:id
 */
router.get('/:id', (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'Invalid product ID.' });
        }

        const product = get('SELECT * FROM products WHERE id = ?', [id]);
        if (!product) {
            return res.status(404).json({ error: 'Product not found.' });
        }

        res.json({ product });
    } catch (err) {
        next(err);
    }
});

/**
 * POST /api/products
 */
router.post('/', (req, res, next) => {
    try {
        const { errors, data } = validateProductInput(req.body, false);
        if (errors.length > 0) {
            return res.status(400).json({ error: errors.join(' ') });
        }

        const result = run(
            `INSERT INTO products (sku, name, category, price, stock_quantity, low_stock_threshold)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
                data.sku,
                data.name,
                data.category,
                data.price,
                data.stock_quantity,
                data.low_stock_threshold,
            ]
        );

        const created = get('SELECT * FROM products WHERE id = ?', [result.lastInsertRowid]);
        res.status(201).json({
            product: created,
            summary: getInventorySummary(),
        });
    } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({ error: `SKU "${req.body.sku}" already exists.` });
        }
        next(err);
    }
});

/**
 * PUT /api/products/:id
 * Supports updating fields and/or incrementing stock via restock_delta.
 */
router.put('/:id', (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'Invalid product ID.' });
        }

        const existing = get('SELECT * FROM products WHERE id = ?', [id]);
        if (!existing) {
            return res.status(404).json({ error: 'Product not found.' });
        }

        const payload = { ...req.body };
        if (payload.restock_delta !== undefined) {
            const delta = Number(payload.restock_delta);
            if (!Number.isInteger(delta) || delta <= 0) {
                return res.status(400).json({ error: 'Restock quantity must be a positive integer.' });
            }
            payload.stock_quantity = existing.stock_quantity + delta;
            delete payload.restock_delta;
        }

        const { errors, data } = validateProductInput(payload, true);
        if (errors.length > 0) {
            return res.status(400).json({ error: errors.join(' ') });
        }

        const fields = Object.keys(data);
        if (fields.length === 0) {
            return res.status(400).json({ error: 'No valid fields provided for update.' });
        }

        const assignments = fields.map((field) => `${field} = ?`).join(', ');
        const values = fields.map((field) => data[field]);

        run(`UPDATE products SET ${assignments} WHERE id = ?`, [...values, id]);

        const updated = get('SELECT * FROM products WHERE id = ?', [id]);
        res.json({
            product: updated,
            summary: getInventorySummary(),
        });
    } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
            return res.status(409).json({ error: `SKU "${req.body.sku}" already exists.` });
        }
        next(err);
    }
});

/**
 * DELETE /api/products/:id
 * Prevents deletion if the product is linked to past orders.
 */
router.delete('/:id', (req, res, next) => {
    try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
            return res.status(400).json({ error: 'Invalid product ID.' });
        }

        const existing = get('SELECT * FROM products WHERE id = ?', [id]);
        if (!existing) {
            return res.status(404).json({ error: 'Product not found.' });
        }

        const linkedOrder = get(
            'SELECT COUNT(*) AS count FROM order_items WHERE product_id = ?',
            [id]
        );
        if (linkedOrder && linkedOrder.count > 0) {
            return res.status(409).json({
                error: `Cannot delete "${existing.name}" because it is linked to ${linkedOrder.count} past order line(s).`,
            });
        }

        run('DELETE FROM products WHERE id = ?', [id]);
        res.json({
            deleted: true,
            id,
            summary: getInventorySummary(),
        });
    } catch (err) {
        if (err.code === 'SQLITE_CONSTRAINT_FOREIGNKEY') {
            return res.status(409).json({
                error: 'Cannot delete product because it is referenced by existing orders.',
            });
        }
        next(err);
    }
});

module.exports = router;
