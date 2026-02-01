# Personal Finance Telegram Bot (Node.js)

A simple and efficient Telegram bot to track your daily finances (income, expenses, and balance), built with Node.js and Telegraf.

## Features

- **Income Tracking**: Add income with categories and notes.
- **Expense Tracking**: Add expenses with categories and notes.
- **Balance Overview**: View your total income, expenses, and current balance.
- **Transaction History**: See your last 10 transactions.
- **Monthly Summary**: Get a snapshot of your spending for the current month.
- **Debt Management**: Track who owes you and who you owe.

## Setup Instructions

### 1. Prerequisites
- Node.js installed on your machine.
- A Telegram account.

### 2. Get a Bot Token
1. Message [@BotFather](https://t.me/botfather) on Telegram.
2. Use the `/newbot` command and follow the instructions.
3. Copy your API Token.

### 3. Installation
1. Clone or download this project.
2. Open a terminal in the project directory.
3. Install dependencies:
   ```bash
   npm install
   ```

### 4. Configuration
1. Open the `.env` file and replace the `TELEGRAM_BOT_TOKEN` with your actual token.
   ```
   TELEGRAM_BOT_TOKEN=your_token_here
   ```

Update the `.env` file with your token and run:
```bash
npm start
```

## Commands List

- `/start` - Start the bot and see instructions.
- `/income <amount> <category> [note]` - Add an income entry.
- `/expense <amount> <category> [note]` - Add an expense entry.
- `/balance` - Show your financial status.
- `/history` - View recent transactions.
- `/summary` - View current month's summary.
- `/settle` - Manage debts and balances.
