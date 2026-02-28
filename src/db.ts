/**
 * src/db.ts
 * ---------------------------------------------------------------------------
 * Database layer for TodoSQLite MCP Server.
 *
 * Responsibilities:
 *   - Open / create the SQLite database at ~/.todo_mcp.db
 *   - Create the `todos` table on first run (idempotent)
 *   - Expose typed CRUD functions backed by prepared statements
 *     (no raw SQL string interpolation → safe from SQL injection)
 *
 * Uses `better-sqlite3` which is synchronous but safe for a local MCP server
 * that handles one request at a time.
 * ---------------------------------------------------------------------------
 */

import Database from 'better-sqlite3';
import os from 'os';
import path from 'path';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/** Shape of a row in the `todos` table as returned by SQLite. */
export interface Todo {
    id: number;
    task: string;
    /** 0 = pending, 1 = completed — stored as INTEGER in SQLite */
    completed: number;
    created_at: string;
    /** ISO date string (e.g. "2026-03-01") or null if not set */
    due_date: string | null;
}

// ---------------------------------------------------------------------------
// DB initialisation
// ---------------------------------------------------------------------------

/** Resolve DB path: use TODO_DB_PATH env var or fall back to ~/`.todo_mcp.db` */
const DB_PATH =
    process.env['TODO_DB_PATH'] ?? path.join(os.homedir(), '.todo_mcp.db');

/** Singleton DB connection — opened once when this module is first imported. */
const db = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance (good practice).
db.pragma('journal_mode = WAL');

/**
 * Create the `todos` table if it does not already exist.
 * Called automatically on module load.
 */
db.exec(`
  CREATE TABLE IF NOT EXISTS todos (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    task        TEXT    NOT NULL,
    completed   INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    due_date    TEXT
  )
`);

// ---------------------------------------------------------------------------
// Prepared statements
// ---------------------------------------------------------------------------
// Prepared once → reused on every call → zero SQL injection risk.

const stmtInsert = db.prepare<[string, string | null]>(
    'INSERT INTO todos (task, due_date) VALUES (?, ?)',
);

const stmtSelectAll = db.prepare<[], Todo>(
    'SELECT id, task, completed, created_at, due_date FROM todos ORDER BY id ASC',
);

const stmtSelectById = db.prepare<[number], Todo>(
    'SELECT id, task, completed, created_at, due_date FROM todos WHERE id = ?',
);

const stmtToggle = db.prepare<[number]>(
    'UPDATE todos SET completed = CASE WHEN completed = 0 THEN 1 ELSE 0 END WHERE id = ?',
);

const stmtDelete = db.prepare<[number]>('DELETE FROM todos WHERE id = ?');

const stmtSearch = db.prepare<[string], Todo>(
    'SELECT id, task, completed, created_at, due_date FROM todos WHERE task LIKE ? ORDER BY id ASC',
);

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

/**
 * Insert a new todo into the database.
 *
 * @param task     - Task description (required, non-empty)
 * @param due_date - Optional ISO date string (e.g. "2026-03-01")
 * @returns The auto-generated row `id` of the new todo.
 */
export function dbAddTodo(
    task: string,
    due_date: string | null = null,
): number {
    const result = stmtInsert.run(task, due_date);
    return result.lastInsertRowid as number;
}

/**
 * Retrieve all todos ordered by insertion (id ASC).
 */
export function dbListTodos(): Todo[] {
    return stmtSelectAll.all();
}

/**
 * Toggle the `completed` flag of a todo by its id.
 *
 * @returns `true` if a row was updated, `false` if id was not found.
 */
export function dbToggleTodo(id: number): boolean {
    const result = stmtToggle.run(id);
    return result.changes > 0;
}

/**
 * Delete a todo by its id.
 *
 * @returns `true` if a row was deleted, `false` if id was not found.
 */
export function dbDeleteTodo(id: number): boolean {
    const result = stmtDelete.run(id);
    return result.changes > 0;
}

/**
 * Full-text search using a LIKE query over the `task` column.
 *
 * @param keyword - Plain text keyword (wrapped in % wildcards internally).
 */
export function dbSearchTodos(keyword: string): Todo[] {
    return stmtSearch.all(`%${keyword}%`);
}

/**
 * Fetch a single todo by id (used internally for existence checks).
 */
export function dbGetTodoById(id: number): Todo | undefined {
    return stmtSelectById.get(id);
}
