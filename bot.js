require('dotenv').config();
const { Telegraf, Markup, Scenes, session, Composer } = require('telegraf');
const db = require('./database');

// --- Configuration ---
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) {
    console.error('❌ ERROR: TELEGRAM_BOT_TOKEN is missing! Please set it in your environment variables.');
    process.exit(1);
}

const bot = new Telegraf(token);

// --- Constants & UI Formatter ---
const CATEGORIES = {
    income: ['💰 Salary', '🎁 Gift', '📈 Interest', '💼 Freelance', '✨ Other'],
    expense: ['💳 Payment', '🍕 Food', '🚗 Transport', '🏠 Rent', '🛍️ Shopping', '🎬 Entertainment', '💡 Utilities', '✨ Other']
};

const BUTTONS = {
    income: '💰 Add Income',
    expense: '💸 Add Expense',
    debts: '👥 Debts',
    balance: '📊 Balance',
    history: '📜 History',
    summary: '📅 Summary',
    settle: '✅ Settle',
    cancel: '❌ Cancel'
};

// --- Interruption Logic ---
const isNavMessage = (text) => {
    const navButtons = Object.values(BUTTONS);
    const navCommands = ['/start', '/cancel', '/income', '/expense', '/pay', '/balance', '/history', '/summary', '/settle', '/debts'];
    return navButtons.includes(text) || navCommands.includes(text);
};

const Formatter = {
    divider: '----------------------------',

    currency: (amount) => `$${amount.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,

    header: (title) => `✨ *${title}* ✨\n----------------------------`,

    summary: (lines) => lines.join('\n'),

    transactionSummary: (label, amount, category, note) => {
        return Formatter.summary([
            `📝 *Transaction Summary*`,
            Formatter.divider,
            `Type: *${label}*`,
            `Amount: *${Formatter.currency(amount)}*`,
            `Category: *${category}*`,
            `Note: *${note || 'N/A'}*`,
            Formatter.divider,
            `Confirm saving?`
        ]);
    },

    healthSummary: (income, expense, balance, owedToMe = 0, iOwe = 0) => {
        let healthIcon = "🟢";
        let healthStatus = "EXCELLENT";
        if (balance < 0) {
            healthIcon = "🔴";
            healthStatus = "OVERSPENT";
        } else if (balance < (income * 0.1)) {
            healthIcon = "🟡";
            healthStatus = "CAUTION";
        }

        const lines = [
            `🏁 *Financial Health Check*`,
            Formatter.divider,
            `💰 *Total In:*  ${Formatter.currency(income)}`,
            `💸 *Total Out:* ${Formatter.currency(expense)}`,
            Formatter.divider,
            `📉 *Net Balance:* *${Formatter.currency(balance)}*`,
            `📈 *Status:*      ${healthIcon} *${healthStatus}*`
        ];

        if (owedToMe > 0 || iOwe > 0) {
            lines.push(Formatter.divider);
            if (owedToMe > 0) lines.push(`📥 *Owed to You:* ${Formatter.currency(owedToMe)}`);
            if (iOwe > 0) lines.push(`📤 *You Owe:*     ${Formatter.currency(iOwe)}`);
        }

        return Formatter.summary(lines);
    }
};

// --- Command/Menu Handlers ---
const showMainMenu = (ctx) => {
    return ctx.reply(
        "✨ *Main Menu*",
        {
            parse_mode: 'Markdown',
            ...Markup.keyboard([
                [BUTTONS.income, BUTTONS.expense],
                [BUTTONS.debts, BUTTONS.balance],
                [BUTTONS.history, BUTTONS.summary],
                [BUTTONS.settle, BUTTONS.cancel]
            ]).resize()
        }
    );
};

const handleCancel = async (ctx) => {
    if (ctx.scene && ctx.scene.current) await ctx.scene.leave();
    await ctx.reply("❌ *Action cancelled.* Returning to menu.", { parse_mode: 'Markdown' });
    return showMainMenu(ctx);
};

const handleBalance = async (ctx) => {
    const { income, expense, balance } = db.getBalance(ctx.from.id);
    const debts = db.getDebts(ctx.from.id);

    let owedToMe = 0;
    let iOwe = 0;

    debts.forEach(d => {
        if (d.amount > 0) owedToMe += d.amount;
        else iOwe += Math.abs(d.amount);
    });

    return ctx.reply(Formatter.healthSummary(income, expense, balance, owedToMe, iOwe), { parse_mode: 'Markdown' });
};

const handleHistory = async (ctx) => {
    const history = db.getHistory(ctx.from.id);
    if (history.length === 0) return ctx.reply("📭 *No transactions found.*", { parse_mode: 'Markdown' });

    let msg = Formatter.header('Recent Transactions') + '\n';
    history.forEach((t) => {
        const icon = t.type === 'income' ? '💰' : '💸';
        const dateStr = t.date.slice(5, 10).replace('-', '/');
        const amountStr = Formatter.currency(t.amount).padEnd(10);
        const noteStr = t.note ? `\n   └ 📝 _${t.note}_` : '';
        msg += `\`${dateStr}\` | ${icon} *${amountStr}* | ${t.category}${noteStr}\n`;
    });
    msg += Formatter.divider + '\n💡 _Tip: Use /summary for monthly stats._';
    return ctx.reply(msg, { parse_mode: 'Markdown' });
};

const handleSummary = async (ctx) => {
    const { income, expense } = db.getMonthlySummary(ctx.from.id);
    const balance = income - expense;
    const dayOfMonth = new Date().getDate();
    const dailyAvg = (expense / dayOfMonth).toFixed(2);

    const lines = [
        `📅 *Monthly Report* (${new Date().toLocaleString('default', { month: 'long' })})`,
        Formatter.divider,
        `💰 *In:*  ${Formatter.currency(income)}`,
        `💸 *Out:* ${Formatter.currency(expense)}`,
        Formatter.divider,
        `🏁 *Monthly Net:* *${Formatter.currency(balance)}*`,
        `📉 *Daily Avg:*   *${Formatter.currency(parseFloat(dailyAvg))}*`
    ];
    return ctx.reply(Formatter.summary(lines), { parse_mode: 'Markdown' });
};

const handleSettle = async (ctx) => {
    return ctx.scene.enter('debt-wizard');
};

const handleQuickEntry = (ctx, type) => {
    const args = ctx.message.text.split(' ').slice(1);
    if (args.length < 2) {
        return ctx.scene.enter(`${type}-wizard`);
    }

    const amount = parseFloat(args[0]);
    if (isNaN(amount) || amount <= 0) {
        return ctx.reply(`❌ *Invalid amount.* Usage: /${type} <amount> <category> [note]`, { parse_mode: 'Markdown' });
    }

    const category = args[1];
    const note = args.slice(2).join(' ') || '';
    db.addTransaction(ctx.from.id, type, amount, category, note);
    return ctx.reply(`✅ *${type === 'income' ? 'Income' : 'Expense'} Added!*\n${Formatter.currency(amount)} in ${category}.`, { parse_mode: 'Markdown' });
};

// --- Transaction Wizard Factory ---
const createTransactionWizard = (type) => {
    const isIncome = type === 'income';
    const label = isIncome ? 'Income' : 'Expense';
    const icon = isIncome ? '💰' : '💸';

    const wizard = new Scenes.WizardScene(
        `${type}-wizard`,
        (ctx) => {
            ctx.reply(
                `${icon} *Add ${label}*\n\nEnter the amount:`,
                { parse_mode: 'Markdown', ...Markup.keyboard([['❌ Cancel']]).resize() }
            );
            return ctx.wizard.next();
        },
        (ctx) => {
            const amount = parseFloat(ctx.message.text);
            if (isNaN(amount) || amount <= 0) {
                ctx.reply("❌ *Invalid amount.* Please enter a positive number:");
                return;
            }
            ctx.wizard.state.amount = amount;

            const categories = CATEGORIES[type];
            const buttons = [];
            for (let i = 0; i < categories.length; i += 2) {
                buttons.push(categories.slice(i, i + 2));
            }
            buttons.push(['❌ Cancel']);

            ctx.reply(
                "📂 *Select a category* (or type a new one):",
                { parse_mode: 'Markdown', ...Markup.keyboard(buttons).resize() }
            );
            return ctx.wizard.next();
        },
        (ctx) => {
            const text = ctx.message.text;
            // The stage middleware already handles universal cancel, 
            // but we keep step-specific skip logic if needed.

            // Safer category parsing: Only remove emoji if it matches the pattern
            ctx.wizard.state.category = text.includes(' ') && text.match(/^[\u{1F300}-\u{1F9FF}]/u)
                ? text.replace(/^[^\s]+\s/, '')
                : text;

            ctx.reply(
                "📝 *Add a note* (optional):\nType 'none' to skip.",
                { parse_mode: 'Markdown', ...Markup.keyboard([['❌ Cancel']]).resize() }
            );
            return ctx.wizard.next();
        },
        async (ctx) => {
            const note = ctx.message.text.toLowerCase() === 'none' ? '' : ctx.message.text;
            const { amount, category } = ctx.wizard.state;
            ctx.wizard.state.note = note;

            ctx.reply(Formatter.transactionSummary(label, amount, category, note), {
                parse_mode: 'Markdown',
                ...Markup.keyboard([['✅ Confirm', '❌ Cancel']]).oneTime().resize()
            });
            return ctx.wizard.next();
        },
        async (ctx) => {
            if (ctx.message.text === '✅ Confirm') {
                const { amount, category, note } = ctx.wizard.state;
                db.addTransaction(ctx.from.id, type, amount, category, note);
                await ctx.reply(`✅ *${label} Saved!*\n${Formatter.currency(amount)} added to ${category}.`, { parse_mode: 'Markdown' });
            } else {
                await ctx.reply("❌ *Transaction discarded.*", { parse_mode: 'Markdown' });
            }
            return showMainMenu(ctx);
        }
    );
    return wizard;
};

const incomeWizard = createTransactionWizard('income');
const expenseWizard = createTransactionWizard('expense');

// --- Specialized Wizards ---
const debtWizard = new Scenes.WizardScene(
    'debt-wizard',
    async (ctx) => {
        const debts = db.getDebts(ctx.from.id);
        let msg = Formatter.header('Debt Management') + '\n\n';

        if (debts.length === 0) {
            msg += "No debts tracked yet. Type a name or select a contact to start:";
        } else {
            msg += "Current Balances:\n";
            debts.forEach(d => {
                const icon = d.amount >= 0 ? "🟢" : "🔴";
                const status = d.amount >= 0 ? "owes you" : "you owe";
                const displayName = d.person_name.charAt(0).toUpperCase() + d.person_name.slice(1);
                msg += `${icon} *${displayName}*: *${Formatter.currency(Math.abs(d.amount))}* (${status})\n`;
            });
            msg += "\nSelect a person or type a new name:";
        }

        const contactButtons = debts.map(d => d.person_name);
        const quickContacts = contactButtons.length > 0 ? contactButtons : ['Family', 'Work', 'Friends'];

        const chunkedButtons = [];
        for (let i = 0; i < quickContacts.length; i += 3) {
            chunkedButtons.push(quickContacts.slice(i, i + 3));
        }
        chunkedButtons.push(['❌ Cancel']);

        ctx.reply(msg, {
            parse_mode: 'Markdown',
            ...Markup.keyboard(chunkedButtons).resize()
        });
        return ctx.wizard.next();
    },
    (ctx) => {
        ctx.wizard.state.person_name = ctx.message.text;
        ctx.reply(
            `Action for *${ctx.wizard.state.person_name}*?`,
            {
                parse_mode: 'Markdown',
                ...Markup.keyboard([
                    ['➕ Add Debt', '➖ Settle/Reduce'],
                    ['🔄 Reset to 0'],
                    ['❌ Cancel']
                ]).resize()
            }
        );
        return ctx.wizard.next();
    },
    (ctx) => {
        const action = ctx.message.text;
        if (action === '🔄 Reset to 0') {
            ctx.wizard.state.action = 'reset';
            ctx.reply(
                `⚠️ *Confirm Reset*\n\nReset debt for *${ctx.wizard.state.person_name}* to $0?`,
                {
                    parse_mode: 'Markdown',
                    ...Markup.keyboard([['✅ Confirm Reset', '❌ Cancel']]).oneTime().resize()
                }
            );
            return ctx.wizard.next();
        }
        ctx.wizard.state.action = action;
        ctx.reply(`Amount for *${ctx.wizard.state.person_name}*:`, { parse_mode: 'Markdown', ...Markup.keyboard([['❌ Cancel']]).resize() });
        return ctx.wizard.next();
    },
    async (ctx) => {

        if (ctx.wizard.state.action === 'reset') {
            if (ctx.message.text === '✅ Confirm Reset') {
                db.resetDebt(ctx.from.id, ctx.wizard.state.person_name);
                await ctx.reply(`✅ Debt for *${ctx.wizard.state.person_name}* reset to $0.`);
            } else {
                await ctx.reply("❌ *Reset cancelled.*", { parse_mode: 'Markdown' });
            }
            return showMainMenu(ctx);
        }

        const amount = parseFloat(ctx.message.text);
        if (isNaN(amount) || amount <= 0) {
            ctx.reply("❌ *Invalid amount.* Please enter a positive number:");
            return;
        }

        const { person_name, action } = ctx.wizard.state;
        const delta = action === '➕ Add Debt' ? amount : -amount;
        const actionLabel = action === '➕ Add Debt' ? 'added to debt' : 'settled/reduced from debt';

        const summary = Formatter.summary([
            `📝 *Debt Update Summary*`,
            Formatter.divider,
            `Person: *${person_name}*`,
            `Amount: *${Formatter.currency(amount)}*`,
            `Action: *${actionLabel}*`,
            Formatter.divider,
            `Confirm this update?`
        ]);

        ctx.reply(summary, {
            parse_mode: 'Markdown',
            ...Markup.keyboard([['✅ Confirm Update', '❌ Cancel']]).oneTime().resize()
        });
        ctx.wizard.state.delta = delta;
        ctx.wizard.state.update_amount = amount;
        return ctx.wizard.next();
    },
    async (ctx) => {
        if (ctx.message.text === '✅ Confirm Update') {
            const { person_name, delta, update_amount } = ctx.wizard.state;
            db.updateDebt(ctx.from.id, person_name, delta);
            await ctx.reply(`✅ Updated *${person_name}* by ${Formatter.currency(update_amount)}.`, { parse_mode: 'Markdown' });
        } else {
            await ctx.reply("❌ *Update discarded.*", { parse_mode: 'Markdown' });
        }
        return showMainMenu(ctx);
    }
);


const stage = new Scenes.Stage([incomeWizard, expenseWizard, debtWizard]);

bot.use(session());

// Global Logger & Interrupter
bot.use(async (ctx, next) => {
    if (ctx.message && ctx.message.text) {
        const text = ctx.message.text;
        console.log(`[MSG] ${ctx.from.id}: ${text}`);

        if (isNavMessage(text)) {
            if (ctx.session?.__scenes?.current) {
                console.log(`[NAV] Interrupted ${ctx.session.__scenes.current}`);
                delete ctx.session.__scenes;
            }
        }
    }
    return next();
});

bot.use(stage.middleware());

// --- Command Mapping ---
bot.start(showMainMenu);
bot.command('cancel', handleCancel);
bot.command('income', (ctx) => handleQuickEntry(ctx, 'income'));
bot.command('expense', (ctx) => handleQuickEntry(ctx, 'expense'));
bot.command('pay', (ctx) => ctx.scene.enter('expense-wizard'));
bot.command('balance', handleBalance);
bot.command('history', handleHistory);
bot.command('summary', handleSummary);
bot.command('settle', handleSettle);

// --- Button Listeners ---
bot.hears(BUTTONS.income, (ctx) => ctx.scene.enter('income-wizard'));
bot.hears(BUTTONS.expense, (ctx) => ctx.scene.enter('expense-wizard'));
bot.hears(BUTTONS.debts, (ctx) => ctx.scene.enter('debt-wizard'));
bot.hears(BUTTONS.balance, handleBalance);
bot.hears(BUTTONS.history, handleHistory);
bot.hears(BUTTONS.summary, handleSummary);
bot.hears(BUTTONS.settle, handleSettle);
bot.hears(BUTTONS.cancel, handleCancel);

// --- Fallback & Error Handling ---
bot.on('text', (ctx) => {
    // If not in a scene and text doesn't match a command, show menu
    if (!ctx.scene.current) {
        return showMainMenu(ctx);
    }
});

bot.catch((err, ctx) => {
    console.error(`Error for ${ctx.updateType}`, err);
    ctx.reply("❌ *An error occurred.* Please try again later.", { parse_mode: 'Markdown' });
});

console.log('Attempting to connect to Telegram API...');
bot.telegram.getMe()
    .then((info) => {
        console.log(`✅ Connected as ${info.username}`);
        console.log('Starting polling...');
        return bot.launch();
    })
    .then(() => console.log('🚀 Finance Bot is connected and polling...'))
    .catch((err) => {
        console.error('❌ CRITICAL: Bot failed to start:', err);
        process.exit(1);
    });

process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));
