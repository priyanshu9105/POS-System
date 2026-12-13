const fs = require('fs');
const path = require('path');

const DB_PATH = process.env.POS_DB_PATH || path.join(__dirname, 'pos.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

let driverName = 'better-sqlite3';
let db;

try {
    const BetterSqlite3 = require('better-sqlite3');
    db = new BetterSqlite3(DB_PATH);
    db.pragma('foreign_keys = ON');
    db.pragma('journal_mode = WAL');
} catch (_err) {
    // Fallback to Node.js built-in synchronous SQLite (available in Node 22.5+ / Node 26)
    const { DatabaseSync } = require('node:sqlite');
    driverName = 'node:sqlite';
    db = new DatabaseSync(DB_PATH);
    db.exec('PRAGMA foreign_keys = ON;');
    db.exec('PRAGMA journal_mode = WAL;');
}

/**
 * Normalize SQLite constraint error codes across better-sqlite3 and node:sqlite.
 */
function normalizeSqliteError(err) {
    if (!err) return err;
    if (!err.code || err.code === 'ERR_SQLITE_ERROR') {
        const msg = String(err.message || '');
        if (err.errcode === 2067 || msg.includes('UNIQUE constraint failed')) {
            err.code = 'SQLITE_CONSTRAINT_UNIQUE';
        } else if (err.errcode === 1811 && msg.includes('FOREIGN KEY constraint failed')) {
            err.code = 'SQLITE_CONSTRAINT_FOREIGNKEY';
        }
    }
    return err;
}

/**
 * Initialize database schema, triggers, and seed data, then verify required triggers exist.
 */
function initializeDatabase() {
    const schemaSql = fs.readFileSync(SCHEMA_PATH, 'utf8');
    db.exec(schemaSql);

    const expectedTriggers = [
        'trg_prevent_oversell',
        'trg_deduct_stock_after_insert',
        'trg_restore_stock_after_delete',
    ];

    const triggers = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'")
        .all()
        .map((row) => row.name);

    const missing = expectedTriggers.filter((name) => !triggers.includes(name));
    if (missing.length > 0) {
        throw new Error(`Missing required SQL triggers: ${missing.join(', ')}`);
    }

    return {
        dbPath: DB_PATH,
        driver: driverName,
        triggers,
    };
}

/**
 * Query helper returning all matching rows.
 */
function all(sql, params = []) {
    try {
        const stmt = db.prepare(sql);
        const rows = driverName === 'better-sqlite3' ? stmt.all(params) : stmt.all(...params);
        return rows.map((row) => ({ ...row }));
    } catch (err) {
        throw normalizeSqliteError(err);
    }
}

/**
 * Query helper returning the first matching row.
 */
function get(sql, params = []) {
    try {
        const stmt = db.prepare(sql);
        const row = driverName === 'better-sqlite3' ? stmt.get(params) : stmt.get(...params);
        return row ? { ...row } : undefined;
    } catch (err) {
        throw normalizeSqliteError(err);
    }
}

/**
 * Execution helper returning { changes, lastInsertRowid }.
 */
function run(sql, params = []) {
    try {
        const stmt = db.prepare(sql);
        const res = driverName === 'better-sqlite3' ? stmt.run(params) : stmt.run(...params);
        return {
            changes: Number(res.changes),
            lastInsertRowid: Number(res.lastInsertRowid),
        };
    } catch (err) {
        throw normalizeSqliteError(err);
    }
}

/**
 * Wrap a function inside an atomic SQLite transaction (BEGIN / COMMIT / ROLLBACK).
 */
function transaction(fn) {
    if (driverName === 'better-sqlite3') {
        return db.transaction(fn);
    }

    return (...args) => {
        db.exec('BEGIN IMMEDIATE');
        try {
            const result = fn(...args);
            db.exec('COMMIT');
            return result;
        } catch (err) {
            try {
                db.exec('ROLLBACK');
            } catch (_rollbackErr) {
                // Ignore rollback failure if transaction already aborted
            }
            throw normalizeSqliteError(err);
        }
    };
}

module.exports = {
    db,
    all,
    get,
    run,
    transaction,
    initializeDatabase,
};
