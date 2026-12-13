# SwiftPOS — Retail Inventory & Point-of-Sale System

A full-stack Retail Inventory & Point-of-Sale (POS) web application built with **HTML5, CSS3, Vanilla JavaScript (ES6+)**, **Node.js + Express**, and **SQLite** (with normalized schema, strict `CHECK` constraints, SQL triggers, and atomic transactions).

## Project Structure

```text
pos-system/
├── database/
│   ├── schema.sql          # Tables, indexes, constraints, triggers, and seed data
│   └── db.js               # SQLite connection, trigger verification, and transaction helpers
├── public/
│   ├── index.html          # Main POS Checkout terminal view
│   ├── inventory.html      # Inventory & Low-Stock Management + Sales History view
│   ├── css/
│   │   ├── style.css       # Responsive POS terminal & inventory dashboard styles
│   │   └── print.css       # Dedicated @media print 80mm thermal receipt stylesheet
│   └── js/
│       ├── pos.js          # Cart math, Cashier Speed Mode shortcuts, checkout & receipt
│       └── inventory.js    # Stock CRUD, low-stock alerts, restock & sales history
├── routes/
│   ├── products.js         # REST API for products, search, restock & low-stock alerts
│   └── orders.js           # Atomic checkout transactions, order history & daily metrics
├── server.js               # Express entry point serving static files & REST API
└── package.json
```

## Database & SQL Triggers (`database/schema.sql`)

- **`trg_prevent_oversell` (`BEFORE INSERT ON order_items`)**: Raises `RAISE(ABORT, 'Insufficient stock')` if `products.stock_quantity < NEW.quantity`.
- **`trg_deduct_stock_after_insert` (`AFTER INSERT ON order_items`)**: Automatically deducts `NEW.quantity` from `products.stock_quantity`.
- **`trg_restore_stock_after_delete` (`AFTER DELETE ON order_items`)**: Automatically restores `OLD.quantity` when an order item is deleted.

## API Endpoints

- `GET /api/health` — Health check and active SQL trigger verification
- `GET /api/products` — List products (`?search=`, `?category=`, `?low_stock=true`)
- `GET /api/products/:id` — Fetch a single product
- `POST /api/products` — Add a new product
- `PUT /api/products/:id` — Update product details or restock via `restock_delta`
- `DELETE /api/products/:id` — Delete a product (blocked with `409 Conflict` if linked to past orders)
- `POST /api/orders` — Atomic checkout transaction (`201 Created`, or `400 Bad Request` on insufficient stock rollback)
- `GET /api/orders` — Recent orders (`?limit=`, `?receipt=`) and daily sales summary metrics
- `GET /api/orders/:id` — Fetch single order receipt details

## Cashier Keyboard Shortcuts (`index.html`)

- `F2` or `/`: Focus product search / SKU scanner
- `ArrowUp` / `ArrowDown` + `Enter`: Navigate search results and add item to cart
- `+` / `-`: Increment or decrement selected cart item quantity
- `Delete`: Remove selected item from cart
- `F8`: Open Checkout / Payment modal
- `F9`: Complete sale and trigger 80mm thermal receipt print preview
- `Esc`: Close open modal or clear active search

## Getting Started

```bash
npm install
npm start
```

Open `http://localhost:3000` in your browser.
