-- ============================================================================
-- Retail Inventory & Point-of-Sale (POS) System - SQLite Schema
-- ============================================================================

PRAGMA foreign_keys = ON;

-- ----------------------------------------------------------------------------
-- 1. Tables
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS products (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    sku                 TEXT    NOT NULL UNIQUE,
    name                TEXT    NOT NULL,
    category            TEXT    NOT NULL DEFAULT 'General',
    price               REAL    NOT NULL CHECK (price >= 0),
    stock_quantity      INTEGER NOT NULL DEFAULT 0 CHECK (stock_quantity >= 0),
    low_stock_threshold INTEGER NOT NULL DEFAULT 5 CHECK (low_stock_threshold >= 0),
    created_at          DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS orders (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    receipt_number  TEXT    NOT NULL UNIQUE,
    subtotal        REAL    NOT NULL CHECK (subtotal >= 0),
    tax_amount      REAL    NOT NULL CHECK (tax_amount >= 0),
    discount_amount REAL    NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    grand_total     REAL    NOT NULL CHECK (grand_total >= 0),
    payment_method  TEXT    NOT NULL CHECK (payment_method IN ('CASH', 'CARD', 'UPI')),
    amount_tendered REAL    NOT NULL DEFAULT 0 CHECK (amount_tendered >= 0),
    change_due      REAL    NOT NULL DEFAULT 0 CHECK (change_due >= 0),
    created_at      DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS order_items (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id   INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
    product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE RESTRICT,
    quantity   INTEGER NOT NULL CHECK (quantity > 0),
    unit_price REAL    NOT NULL CHECK (unit_price >= 0),
    line_total REAL    NOT NULL CHECK (line_total >= 0)
);

-- ----------------------------------------------------------------------------
-- 2. Indexes
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category);
CREATE INDEX IF NOT EXISTS idx_products_stock ON products(stock_quantity, low_stock_threshold);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_order_items_order_id ON order_items(order_id);
CREATE INDEX IF NOT EXISTS idx_order_items_product_id ON order_items(product_id);

-- ----------------------------------------------------------------------------
-- 3. Mandatory SQL Triggers (Atomic Oversell Protection & Stock Sync)
-- ----------------------------------------------------------------------------

-- Stock Prevention Trigger: Block overselling at the database level
CREATE TRIGGER IF NOT EXISTS trg_prevent_oversell
BEFORE INSERT ON order_items
FOR EACH ROW
BEGIN
    SELECT CASE
        WHEN NOT EXISTS (SELECT 1 FROM products WHERE id = NEW.product_id) THEN
            RAISE(ABORT, 'Product not found')
        WHEN (SELECT stock_quantity FROM products WHERE id = NEW.product_id) < NEW.quantity THEN
            RAISE(ABORT, 'Insufficient stock')
    END;
END;

-- Auto-Deduction Trigger: Automatically deduct stock after an item is sold
CREATE TRIGGER IF NOT EXISTS trg_deduct_stock_after_insert
AFTER INSERT ON order_items
FOR EACH ROW
BEGIN
    UPDATE products
    SET stock_quantity = stock_quantity - NEW.quantity
    WHERE id = NEW.product_id;
END;

-- Stock Restoration Trigger: Automatically restore stock if an item is voided
CREATE TRIGGER IF NOT EXISTS trg_restore_stock_after_delete
AFTER DELETE ON order_items
FOR EACH ROW
BEGIN
    UPDATE products
    SET stock_quantity = stock_quantity + OLD.quantity
    WHERE id = OLD.product_id;
END;

-- ----------------------------------------------------------------------------
-- 4. Seed Data (15 realistic retail items; 4 items at/below low-stock threshold)
-- ----------------------------------------------------------------------------

INSERT INTO products (sku, name, category, price, stock_quantity, low_stock_threshold)
SELECT sku, name, category, price, stock_quantity, low_stock_threshold
FROM (
    SELECT 'SKU-101' AS sku, 'Artisan Cold Brew Coffee'      AS name, 'Beverages'   AS category,  4.50 AS price, 28 AS stock_quantity,  8 AS low_stock_threshold UNION ALL
    SELECT 'SKU-102',        'Organic Matcha Green Tea',              'Beverages',               5.25,           18,                   6 UNION ALL
    SELECT 'SKU-103',        'Sparkling Blood Orange Soda',           'Beverages',               2.75,            4,                   8 UNION ALL
    SELECT 'SKU-104',        'Sourdough Croissant',                   'Bakery',                  3.95,           15,                   5 UNION ALL
    SELECT 'SKU-105',        'Blueberry Muffin',                      'Bakery',                  3.50,            3,                   6 UNION ALL
    SELECT 'SKU-106',        'Sea Salt Kettle Chips',                 'Snacks',                  2.99,           34,                  10 UNION ALL
    SELECT 'SKU-107',        'Dark Chocolate Almonds',                'Snacks',                  6.49,           22,                   6 UNION ALL
    SELECT 'SKU-108',        'Protein Granola Bar',                   'Snacks',                  2.49,           40,                  10 UNION ALL
    SELECT 'SKU-109',        'Whole Oat Barista Milk 1L',             'Dairy',                   4.29,           16,                   5 UNION ALL
    SELECT 'SKU-110',        'Greek Strained Yogurt Cup',             'Dairy',                   2.89,            5,                   5 UNION ALL
    SELECT 'SKU-111',        'USB-C Braided Cable 1.5m',              'Electronics',            14.99,           19,                   4 UNION ALL
    SELECT 'SKU-112',        '20W Fast Wall Charger',                 'Electronics',            19.99,            0,                   4 UNION ALL
    SELECT 'SKU-113',        'Hardcover Dotted Notebook',             'Stationery',             11.50,           14,                   4 UNION ALL
    SELECT 'SKU-114',        'Gel Ink Pen 3-Pack',                    'Stationery',              5.99,           26,                   6 UNION ALL
    SELECT 'SKU-115',        'Reusable Canvas Tote Bag',              'Household',               8.99,           12,                   4
)
WHERE NOT EXISTS (SELECT 1 FROM products);
