/**
 * src/index.ts
 * ---------------------------------------------------------------------------
 * TodoSQLite MCP Server — Main Entry Point
 *
 * Uses FastMCP to expose 5 MCP tools for managing a personal todo list.
 * All data is persisted to ~/.todo_mcp.db via the `db.ts` module.
 *
 * Tools:
 *   1. add_todo    — Add a new task (with optional due date, supports "tomorrow")
 *   2. list_todos  — List all tasks with [x]/[ ] status indicator
 *   3. toggle_todo — Toggle completed status by ID
 *   4. delete_todo — Delete a task by ID
 *   5. search_todos — Search tasks by keyword (LIKE query)
 *
 * Transport: stdio (for local use with Antigravity / Claude Desktop)
 * ---------------------------------------------------------------------------
 */

import { FastMCP } from 'fastmcp';
import { z } from 'zod';
import {
    dbAddTodo,
    dbListTodos,
    dbToggleTodo,
    dbDeleteTodo,
    dbSearchTodos,
    type Todo,
} from './db.js';

// ---------------------------------------------------------------------------
// Helper utilities
// ---------------------------------------------------------------------------

/**
 * Resolve a human-friendly due_date string to an ISO date string.
 * Supports:
 *   - "tomorrow"  → next calendar day (YYYY-MM-DD)
 *   - "today"     → today's date
 *   - Any other string is passed through as-is (e.g. "2026-03-15")
 */
function resolveDueDate(raw: string): string {
    const lc = raw.trim().toLowerCase();

    if (lc === 'tomorrow') {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        return d.toISOString().slice(0, 10); // YYYY-MM-DD
    }

    if (lc === 'today') {
        return new Date().toISOString().slice(0, 10);
    }

    return raw; // Pass through as-is for explicit dates
}

/**
 * Format a single `Todo` row into a human-readable line.
 * Example: "[x] #3 — Buy groceries (due: 2026-03-01)"
 */
function formatTodo(todo: Todo): string {
    const status = todo.completed === 1 ? '[x]' : '[ ]';
    const due = todo.due_date ? ` (due: ${todo.due_date})` : '';
    return `${status} #${todo.id} — ${todo.task}${due}`;
}

// ---------------------------------------------------------------------------
// FastMCP server setup
// ---------------------------------------------------------------------------

const server = new FastMCP({
    name: 'TodoSQLite MCP',
    version: '1.0.0',
});

// ---------------------------------------------------------------------------
// Tool 1: add_todo
// ---------------------------------------------------------------------------

server.addTool({
    name: 'add_todo',
    description:
        "Add a new task to your todo list. Optionally set a due date — supports natural language like 'tomorrow' or 'today', or ISO format like '2026-03-15'.",
    parameters: z.object({
        task: z
            .string()
            .min(1, 'Task description must not be empty')
            .describe(
                'The task description to add (required, non-empty string)',
            ),
        due_date: z
            .string()
            .optional()
            .describe(
                "Optional due date. Accepts 'tomorrow', 'today', or an ISO date string like '2026-03-15'",
            ),
    }),
    execute: async ({ task, due_date }) => {
        try {
            const resolvedDate = due_date ? resolveDueDate(due_date) : null;
            const id = dbAddTodo(task, resolvedDate);

            const dueLine = resolvedDate ? `\n📅 Due: ${resolvedDate}` : '';
            return `✅ Task added successfully!\n🆔 ID: ${id}\n📝 Task: ${task}${dueLine}`;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return `❌ Failed to add task: ${message}`;
        }
    },
});

// ---------------------------------------------------------------------------
// Tool 2: list_todos
// ---------------------------------------------------------------------------

server.addTool({
    name: 'list_todos',
    description:
        "List all todos in your todo list. Displays each task's ID, completion status [x]/[ ], description, and due date (if set). Returns a friendly message if the list is empty.",
    parameters: z.object({}),
    execute: async () => {
        try {
            const todos = dbListTodos();

            if (todos.length === 0) {
                return '📭 Your todo list is empty! Use `add_todo` to create your first task.';
            }

            const completed = todos.filter((t) => t.completed === 1).length;
            const total = todos.length;
            const lines = todos.map(formatTodo).join('\n');

            return (
                `📋 Your Todo List (${completed}/${total} completed)\n` +
                `${'─'.repeat(40)}\n` +
                lines +
                `\n${'─'.repeat(40)}`
            );
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return `❌ Failed to list todos: ${message}`;
        }
    },
});

// ---------------------------------------------------------------------------
// Tool 3: toggle_todo
// ---------------------------------------------------------------------------

server.addTool({
    name: 'toggle_todo',
    description:
        'Toggle the completion status of a todo by its ID. If the task is currently pending, it will be marked as completed (and vice versa). Get IDs via `list_todos`.',
    parameters: z.object({
        id: z
            .number()
            .int()
            .positive('ID must be a positive integer')
            .describe(
                'The numeric ID of the todo to toggle (from `list_todos`)',
            ),
    }),
    execute: async ({ id }) => {
        try {
            const updated = dbToggleTodo(id);

            if (!updated) {
                return `⚠️ No todo found with ID ${id}. Use \`list_todos\` to see available IDs.`;
            }

            // Fetch the updated row to show its new state
            const { dbGetTodoById } = await import('./db.js');
            const todo = dbGetTodoById(id);
            if (!todo) return `✅ Todo #${id} toggled.`;

            const newStatus =
                todo.completed === 1 ? '✅ Completed' : '🔲 Pending';
            return `🔄 Toggled todo #${id}!\n${newStatus}: ${todo.task}`;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return `❌ Failed to toggle todo: ${message}`;
        }
    },
});

// ---------------------------------------------------------------------------
// Tool 4: delete_todo
// ---------------------------------------------------------------------------

server.addTool({
    name: 'delete_todo',
    description:
        'Permanently delete a todo by its ID. This action is irreversible. Get IDs via `list_todos`.',
    parameters: z.object({
        id: z
            .number()
            .int()
            .positive('ID must be a positive integer')
            .describe(
                'The numeric ID of the todo to delete (from `list_todos`)',
            ),
    }),
    execute: async ({ id }) => {
        try {
            const deleted = dbDeleteTodo(id);

            if (!deleted) {
                return `⚠️ No todo found with ID ${id}. Use \`list_todos\` to see available IDs.`;
            }

            return `🗑️ Todo #${id} has been permanently deleted.`;
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return `❌ Failed to delete todo: ${message}`;
        }
    },
});

// ---------------------------------------------------------------------------
// Tool 5: search_todos
// ---------------------------------------------------------------------------

server.addTool({
    name: 'search_todos',
    description:
        'Search for todos by keyword. Performs a case-insensitive LIKE search over task descriptions. Returns all matching tasks with their IDs and status.',
    parameters: z.object({
        keyword: z
            .string()
            .min(1, 'Search keyword must not be empty')
            .describe(
                'The search keyword to look for in task descriptions (case-insensitive, supports partial matches)',
            ),
    }),
    execute: async ({ keyword }) => {
        try {
            const results = dbSearchTodos(keyword);

            if (results.length === 0) {
                return `🔍 No todos found matching "${keyword}". Try a different keyword.`;
            }

            const lines = results.map(formatTodo).join('\n');
            return (
                `🔍 Found ${results.length} todo(s) matching "${keyword}":\n` +
                `${'─'.repeat(40)}\n` +
                lines
            );
        } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            return `❌ Search failed: ${message}`;
        }
    },
});

// ---------------------------------------------------------------------------
// Start server
// ---------------------------------------------------------------------------

// Use stdio transport for local MCP clients (Antigravity, Claude Desktop, etc.)
server.start({
    transportType: 'stdio',
});

console.error('🚀 TodoSQLite MCP Server started (stdio transport)');
