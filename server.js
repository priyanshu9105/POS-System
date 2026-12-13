const path = require('path');
const express = require('express');
const cors = require('cors');
const { initializeDatabase, db } = require('./database/db');
const productsRouter = require('./routes/products');
const ordersRouter = require('./routes/orders');

const PORT = Number(process.env.PORT) || 3000;
const app = express();

// Initialize database schema, SQL triggers, and seed data before accepting requests
const dbStatus = initializeDatabase();

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Serve static frontend files
app.use(express.static(path.join(__dirname, 'public')));

// API Routes
app.get('/api/health', (_req, res) => {
    res.json({
        status: 'ok',
        triggers: dbStatus.triggers,
    });
});

app.use('/api/products', productsRouter);
app.use('/api/orders', ordersRouter);

// API 404 handler
app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
});

// Centralized error handler
app.use((err, _req, res, _next) => {
    console.error('[Server Error]', err);
    const status = err.status || 500;
    res.status(status).json({
        error: err.message || 'Internal server error.',
    });
});

const server = app.listen(PORT, () => {
    console.log(`SwiftPOS server listening on http://localhost:${PORT}`);
    console.log(`SQLite DB initialized at ${dbStatus.dbPath} (driver: ${dbStatus.driver})`);
    console.log(`Active SQL triggers: ${dbStatus.triggers.join(', ')}`);
});

function shutdown() {
    server.close(() => {
        db.close();
        process.exit(0);
    });
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
