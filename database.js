const Database = require('better-sqlite3');
const path = require('path');

class FinanceDatabase {
    constructor(dbName = 'finance.db') {
        const dbPath = process.env.DATABASE_PATH || path.join(__dirname, dbName);
        this.db = new Database(dbPath);
        this.createTables();
    }

    createTables() {
        const query = `
        CREATE TABLE IF NOT EXISTS transactions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            type TEXT NOT NULL,
            amount REAL NOT NULL,
            category TEXT NOT NULL,
            note TEXT,
            date TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        )
        `;
        this.db.prepare(query).run();

        const debtTableQuery = `
        CREATE TABLE IF NOT EXISTS debts (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            person_name TEXT NOT NULL,
            amount REAL DEFAULT 0,
            UNIQUE(user_id, person_name)
        )
        `;
        this.db.prepare(debtTableQuery).run();
    }

    addTransaction(userId, type, amount, category, note) {
        const query = `
        INSERT INTO transactions (user_id, type, amount, category, note)
        VALUES (?, ?, ?, ?, ?)
        `;
        return this.db.prepare(query).run(userId, type, amount, category, note);
    }

    getBalance(userId) {
        const incomeQuery = "SELECT SUM(amount) as total FROM transactions WHERE user_id = ? AND type = 'income'";
        const expenseQuery = "SELECT SUM(amount) as total FROM transactions WHERE user_id = ? AND type = 'expense'";

        const income = this.db.prepare(incomeQuery).get(userId).total || 0;
        const expense = this.db.prepare(expenseQuery).get(userId).total || 0;

        return { income, expense, balance: income - expense };
    }

    getHistory(userId, limit = 10) {
        const query = `
        SELECT type, amount, category, note, date 
        FROM transactions 
        WHERE user_id = ? 
        ORDER BY date DESC 
        LIMIT ?
        `;
        return this.db.prepare(query).all(userId, limit);
    }

    getMonthlySummary(userId) {
        const query = `
        SELECT type, SUM(amount) as total 
        FROM transactions 
        WHERE user_id = ? AND strftime('%Y-%m', date, 'localtime') = strftime('%Y-%m', 'now', 'localtime')
        GROUP BY type
        `;
        const results = this.db.prepare(query).all(userId);
        const summary = { income: 0, expense: 0 };
        results.forEach(row => {
            summary[row.type] = row.total;
        });
        return summary;
    }

    getAllTransactions(userId) {
        const query = "SELECT * FROM transactions WHERE user_id = ?";
        return this.db.prepare(query).all(userId);
    }

    getDebts(userId) {
        const query = "SELECT person_name, amount FROM debts WHERE user_id = ? ORDER BY person_name ASC";
        return this.db.prepare(query).all(userId);
    }

    updateDebt(userId, personName, delta) {
        const name = personName.trim().toLowerCase();
        // Use UPSERT (INSERT OR REPLACE) logic
        const query = `
        INSERT INTO debts (user_id, person_name, amount)
        VALUES (?, ?, ?)
        ON CONFLICT(user_id, person_name) DO UPDATE SET amount = amount + EXCLUDED.amount
        `;
        return this.db.prepare(query).run(userId, name, delta);
    }

    resetDebt(userId, personName) {
        const name = personName.trim().toLowerCase();
        const query = "UPDATE debts SET amount = 0 WHERE user_id = ? AND person_name = ?";
        return this.db.prepare(query).run(userId, name);
    }
}

module.exports = new FinanceDatabase();
