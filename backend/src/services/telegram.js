import TelegramBot from 'node-telegram-bot-api';
import config from '../config.js';
import { alertQueries, userQueries, historyQueries } from '../database.js';
import { confirmAlert } from './alertEngine.js';
import { getCurrentPrice } from './pricePoller.js';
import {
    STATES,
    getConversation,
    updateConversation,
    resetConversation
} from './conversationHandler.js';

let bot = null;

// Colorful emojis for each crypto
const CRYPTO_EMOJIS = {
    BTC: '🟠',
    ETH: '🔷',
    SOL: '🟣',
    XRP: '⚪',
    ADA: '🔵',
    DOGE: '🐕',
    DOT: '🔴',
    MATIC: '💜',
    LINK: '🔗',
    AVAX: '🔺'
};

const SYMBOL_LIST = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE', 'DOT', 'MATIC', 'LINK', 'AVAX'];
const MAX_ALERTS_PER_USER = 10;

function getEmoji(symbol) {
    return CRYPTO_EMOJIS[symbol] || '💰';
}

function isValidHttpsUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return false;
    try {
        const url = new URL(value);
        return url.protocol === 'https:';
    } catch {
        return false;
    }
}

/**
 * Initialize Telegram bot
 */
export function initializeTelegramBot() {
    if (bot) {
        return bot;
    }

    if (!config.telegramBotToken) {
        console.warn('[Telegram] Bot token not configured.');
        return null;
    }

    try {
        // Fix for ETIMEDOUT errors on some networks:
        // Add polling options to make it more resilient
        const options = {
            polling: config.telegramPolling ? {
                interval: 300, // Check every 300ms
                autoStart: true,
                params: {
                    timeout: 10 // Long polling timeout in seconds (shortened from default to prevent long hangs)
                }
            } : false,
            request: {
                agentOptions: {
                    keepAlive: true,
                    family: 4 // Force IPv4
                }
            }
        };
        bot = new TelegramBot(config.telegramBotToken, options);

        if (!config.telegramPolling) {
             console.log('[Telegram] Polling disabled (Webhook mode or inactive)');
             // OPTIMIZATION: In serverless/production, do NOT set webhook on every cold start.
             // It slows down startup and hits rate limits.
             // Webhook should be set once manually via /api/telegram/set-webhook
             if (process.env.NODE_ENV !== 'production' && !process.env.VERCEL) {
                 const vercelHost = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
                 const webhookUrl = process.env.TELEGRAM_WEBHOOK_URL
                     || (vercelHost ? `https://${vercelHost}/api/telegram/webhook` : null);

                 if (webhookUrl) {
                     bot.setWebHook(webhookUrl, { drop_pending_updates: true })
                         .then(() => {
                             console.log(`[Telegram] Webhook set: ${webhookUrl}`);
                         })
                         .catch((error) => {
                             console.error('[Telegram] Failed to set webhook:', error?.message || error);
                         });
                 }
             }
        }

        bot.onText(/\/start/, handleStart);
        bot.onText(/\/menu/, showMainMenu);

        bot.on('callback_query', handleCallbackQuery);
        bot.on('message', handleMessage);

        console.log('[Telegram] Bot initialized successfully');
        return bot;
    } catch (error) {
        console.error('[Telegram] Failed to initialize bot:', error.message);
        return null;
    }
}

/**
 * Handle incoming webhook update manually
 * Used by Vercel serverless function
 * Awaits the async handlers to ensure completion before response
 */
export async function processUpdate(update) {
    if (!bot) {
        initializeTelegramBot();
    }
    
    if (!bot) return;

    // Direct routing for Vercel (Awaitable)
    try {
        if (update.callback_query) {
            await handleCallbackQuery(update.callback_query);
            return;
        }

        if (update.message) {
            const msg = update.message;
            if (msg.text && msg.text.startsWith('/start')) {
                await handleStart(msg);
            } else if (msg.text && msg.text.startsWith('/menu')) {
                await showMainMenu(msg);
            } else {
                await handleMessage(msg);
            }
            return;
        }
        
        // Fallback to standard event emission for other types
        bot.processUpdate(update);
    } catch (error) {
        console.error('[Telegram] processUpdate failed:', error);
    }
}

async function ensureUserRegistered(userId, username) {
    try {
        const existing = await userQueries.getById.get(String(userId));
        if (!existing) {
            await userQueries.create.run({
                telegram_id: String(userId),
                username: username || null
            });
        }
    } catch (error) {
        console.error('[Telegram] Failed to ensure user registration:', error.message);
    }
}

/**
 * Show main menu
 */
async function showMainMenu(msg, editMessage = false) {
    const chatId = msg?.chat?.id ?? msg?.message?.chat?.id ?? msg;
    const userId = String(msg?.from?.id ?? msg?.message?.from?.id ?? msg);

    if (msg.from) {
        await ensureUserRegistered(userId, msg.from.username);
    }

    let alerts = [];
    try {
        alerts = await alertQueries.getByUser.all(userId);
    } catch (error) {
        console.error('[Telegram] Failed to load alerts:', error.message);
    }
    const activeCount = alerts.filter(a => a.enabled).length;

    const text = `🚀 <b>Crypto Alerts Dashboard</b> 📊

📱 <b>Status</b>
📬 Total: ${alerts.length} | ✅ Active: ${activeCount}

👇 <b>Choose an action:</b>`;

    const inlineKeyboard = [
        [{ text: '➕ Create New Alert', callback_data: 'menu:new' }],
        [{ text: '📋 View My Alerts', callback_data: 'menu:list' }]
    ];

    const canShowMiniApp = isValidHttpsUrl(config.webAppUrl) && config.webAppUrl !== 'https://example.com';
    if (canShowMiniApp) {
        inlineKeyboard.push([{ text: '🌐 Open Mini App', web_app: { url: config.webAppUrl } }]);
    }

    inlineKeyboard.push([{ text: '❓ How It Works', callback_data: 'menu:help' }]);

    const keyboard = { inline_keyboard: inlineKeyboard };

    if (editMessage && msg.message) {
        await editOrSendMessageText({
            chatId: msg.message.chat.id,
            messageId: msg.message.message_id,
            text,
            options: {
                parse_mode: 'HTML',
                reply_markup: keyboard
            }
        });
    } else {
        await bot.sendMessage(chatId, text, {
            parse_mode: 'HTML',
            reply_markup: keyboard
        });
    }
}



/**
 * Handle /start
 */
async function handleStart(msg) {
    try {
        const chatId = msg.chat.id;
        const username = msg.from.first_name || 'friend';

        await ensureUserRegistered(String(msg.from.id), msg.from.username);
        await showMainMenu(msg);
    } catch (error) {
        console.error('[Telegram] /start handler failed:', error);
        try {
            await bot.sendMessage(msg.chat.id, '⚠️ Bot failed to start. Please try again in a moment.');
        } catch {
        }
    }
}

/**
 * Handle callback queries
 */
async function handleCallbackQuery(query) {
    const userId = String(query.from.id);
    const data = query.data || '';

    await ensureUserRegistered(userId, query.from.username);

    try {
        if (data === 'menu:main') {
            await resetConversation(userId);
            await bot.answerCallbackQuery(query.id);
            await showMainMenu(query, true);
            return;
        }

        if (data === 'menu:new') {
            await handleNewAlert(query);
            return;
        }

        if (data === 'menu:list') {
            await handleMyAlerts(query);
            return;
        }

        if (data === 'menu:help') {
            await showHelp(query);
            return;
        }

        if (data === 'cancel') {
            await resetConversation(userId);
            await bot.answerCallbackQuery(query.id, { text: '❌ Cancelled' });
            await showMainMenu(query, true);
            return;
        }

        if (data.startsWith('sym:')) {
            const symbol = data.split(':')[1];
            await handleSymbolSelection(query, symbol);
            return;
        }

        if (data.startsWith('type:')) {
            const type = data.split(':')[1];
            await handleTypeSelection(query, type);
            return;
        }

        if (data.startsWith('toggle:')) {
            await handleToggleAlert(query);
            return;
        }

        if (data.startsWith('del:')) {
            const alertId = data.split(':')[1];
            // If alertId is present in callback data, delete directly
            if (alertId) {
                await handleDeleteAlert(query, alertId);
            } else {
                // Otherwise show list to delete (existing behavior)
                await handleDeleteAlert(query);
            }
            return;
        }

        if (data.startsWith('pct:')) {
            const percent = parseInt(data.split(':')[1], 10);
            await updateConversation(userId, STATES.AWAITING_TIMEWINDOW, { percent_change: percent });
            
            const keyboard = {
                inline_keyboard: [
                    [{ text: '⏱ 1 Hour', callback_data: 'time:60' }, { text: '⏱ 4 Hours', callback_data: 'time:240' }],
                    [{ text: '⏱ 24 Hours', callback_data: 'time:1440' }, { text: '🔙 Cancel', callback_data: 'cancel' }]
                ]
            };

            await editOrSendMessageText({
                chatId: query.message.chat.id,
                messageId: query.message.message_id,
                text: `🕒 <b>Set Time Window</b>\n\nReset trigger if price change happens within:`,
                options: { parse_mode: 'HTML', reply_markup: keyboard }
            });
            return;
        }

        if (data.startsWith('time:')) {
            const val = data.split(':')[1];
            
            if (val === 'custom') {
                await updateConversation(userId, STATES.AWAITING_CUSTOM_TIME);
                await editOrSendMessageText({
                    chatId: query.message.chat.id,
                    messageId: query.message.message_id,
                    text: `✍️ <b>Enter Minutes</b>\n\nType a number (e.g. <code>15</code> for 15 mins, <code>120</code> for 2 hours).`,
                    options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '🔙 Cancel', callback_data: 'cancel' }]] } }
                });
                return;
            }

            const minutes = parseInt(val, 10);
            await createAlert(userId, minutes);
            return;
        }

        if (data === 'noop') {
            await bot.answerCallbackQuery(query.id);
            return;
        }

        await bot.answerCallbackQuery(query.id, { text: 'Unknown action' });
    } catch (error) {
        console.error('[Telegram] Callback handler failed:', error?.message || error);
        try {
            await bot.answerCallbackQuery(query.id, { text: '⚠️ Something went wrong', show_alert: true });
        } catch {
        }
        try {
            await resetConversation(userId);
            await showMainMenu(query, true);
        } catch {
        }
    }
}

/**
 * New alert flow
 */
async function handleNewAlert(query) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    const userAlerts = await alertQueries.getByUser.all(userId);
    if (userAlerts.length >= MAX_ALERTS_PER_USER) {
        await bot.answerCallbackQuery(query.id, {
            text: `⚠️ Max ${MAX_ALERTS_PER_USER} alerts reached!`,
            show_alert: true
        });
        return;
    }

    await updateConversation(userId, STATES.AWAITING_SYMBOL, { flow_chat_id: chatId, flow_message_id: messageId });

    const rows = [];
    for (let i = 0; i < SYMBOL_LIST.length; i += 2) {
        const row = [];
        row.push({
            text: `${getEmoji(SYMBOL_LIST[i])} ${SYMBOL_LIST[i]}`,
            callback_data: `sym:${SYMBOL_LIST[i]}`
        });
        if (SYMBOL_LIST[i + 1]) {
            row.push({
                text: `${getEmoji(SYMBOL_LIST[i + 1])} ${SYMBOL_LIST[i + 1]}`,
                callback_data: `sym:${SYMBOL_LIST[i + 1]}`
            });
        }
        rows.push(row);
    }
    rows.push([{ text: '🔙 Back to Menu', callback_data: 'menu:main' }]);

    await bot.answerCallbackQuery(query.id);
    await editOrSendMessageText({
        chatId,
        messageId,
        text: `🪙 <b>Select Cryptocurrency</b>

Pick a coin to track:`,
        options: {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: rows }
        }
    });
}

/**
 * Handle symbol selection
 */
async function handleSymbolSelection(query, symbol) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    await updateConversation(userId, STATES.AWAITING_TYPE, { symbol, flow_chat_id: chatId, flow_message_id: messageId });

    await bot.answerCallbackQuery(query.id);

    const keyboard = {
        inline_keyboard: [
            [{ text: '📉 Price Volatility (Change %)', callback_data: 'type:volatility' }],
            [{ text: '⏰ Periodic Update (Time)', callback_data: 'type:periodic' }],
            [{ text: '🔙 Cancel', callback_data: 'cancel' }]
        ]
    };

    await editOrSendMessageText({
        chatId,
        messageId,
        text: `You selected <b>${getEmoji(symbol)} ${symbol}</b>.\n\nWhat kind of alert do you want?`,
        options: { parse_mode: 'HTML', reply_markup: keyboard }
    });
}

/**
 * Handle alert type selection
 */
async function handleTypeSelection(query, type) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    await updateConversation(userId, type === 'volatility' ? STATES.AWAITING_PERCENT : STATES.AWAITING_TIMEWINDOW, { type });

    if (type === 'volatility') {
        const keyboard = {
            inline_keyboard: [
                [{ text: '🚀 +5% (Pump)', callback_data: 'pct:5' }, { text: '💥 -5% (Dump)', callback_data: 'pct:-5' }],
                [{ text: '📈 +10% (Moon)', callback_data: 'pct:10' }, { text: '📉 -10% (Crash)', callback_data: 'pct:-10' }],
                [{ text: '🔙 Cancel', callback_data: 'cancel' }]
            ]
        };

        await editOrSendMessageText({
            chatId,
            messageId,
            text: `🎯 <b>Set Target Percentage</b>\n\nTrigger when price moves by:`,
            options: { parse_mode: 'HTML', reply_markup: keyboard }
        });
    } else {
        // Periodic
        const keyboard = {
            inline_keyboard: [
                [{ text: '⏱ 30 min', callback_data: 'time:30' }, { text: '⏱ 1 Hour', callback_data: 'time:60' }],
                [{ text: '⏱ 4 Hours', callback_data: 'time:240' }, { text: '⏱ 24 Hours', callback_data: 'time:1440' }],
                [{ text: '✍️ Custom Time', callback_data: 'time:custom' }],
                [{ text: '🔙 Cancel', callback_data: 'cancel' }]
            ]
        };

        await editOrSendMessageText({
            chatId,
            messageId,
            text: `⏰ <b>Set Update Interval</b>\n\nHow often should I notify you?`,
            options: { parse_mode: 'HTML', reply_markup: keyboard }
        });
    }
}

/**
 * My alerts list
 */
async function handleMyAlerts(query) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    await resetConversation(userId);

    const alerts = await alertQueries.getByUser.all(userId);

    if (alerts.length === 0) {
        await editOrSendMessageText({
            chatId,
            messageId,
            text: '📭 <b>No alerts found.</b>',
            options: {
                parse_mode: 'HTML',
                reply_markup: {
                    inline_keyboard: [[{ text: '➕ Create New Alert', callback_data: 'menu:new' }]]
                }
            }
        });
        return;
    }

    // Just list the alerts, no header about "Active" status
    // IMPORTANT: Telegram does not allow sending empty text messages.
    // We must provide some text.
    let text = '📋 <b>Your Alerts:</b>';
    const rows = [];

    alerts.forEach(alert => {
        const typeIcon = alert.type === 'periodic' ? '⏰' : '📉';
        const typeInfo = alert.type === 'periodic' 
            ? `${alert.time_window_minutes}m` 
            : `${alert.percent_change}%`;
            
        // Compact button with all info
        rows.push([
            { text: `${typeIcon} ${alert.symbol} (${typeInfo}) 🗑️`, callback_data: `del:${alert.id}` }
        ]);
    });

    rows.push([{ text: '➕ Create New', callback_data: 'menu:new' }]);
    rows.push([{ text: '🔙 Back to Menu', callback_data: 'menu:main' }]);

    await editOrSendMessageText({
        chatId,
        messageId,
        text,
        options: {
            parse_mode: 'HTML',
            reply_markup: { inline_keyboard: rows }
        }
    });
}

/**
 * Toggle alert
 */
async function handleToggleAlert(query) {
    const userId = String(query.from.id);
    const alertId = parseInt(query.data.split(':')[1], 10);
    const alert = await alertQueries.getById.get(alertId);

    if (!alert || alert.telegram_user_id !== userId) {
        await bot.answerCallbackQuery(query.id, { text: '❌ Alert not found' });
        return;
    }

    await alertQueries.toggleEnabled.run({ id: alertId, enabled: alert.enabled ? 0 : 1 });

    await bot.answerCallbackQuery(query.id, {
        text: alert.enabled ? '⏸️ Paused' : '▶️ Resumed'
    });

    await handleMyAlerts(query);
}

/**
 * Delete alert flow
 */
async function handleDeleteAlert(query, alertId = null) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    // Direct deletion from notification button
    if (alertId) {
        try {
            await alertQueries.delete.run(alertId, userId);
            await bot.answerCallbackQuery(query.id, { text: '🗑️ Alert stopped' });
            
            // Update the notification message to show it's stopped
            await bot.editMessageText(`${query.message.text}\n\n❌ <b>Alert Stopped</b>`, {
                chat_id: chatId,
                message_id: messageId,
                parse_mode: 'HTML',
                reply_markup: { inline_keyboard: [] }
            });
        } catch (error) {
            console.error('Delete failed:', error);
            await bot.answerCallbackQuery(query.id, { text: '❌ Failed to stop alert' });
        }
        return;
    }

    // Existing flow: Show list of alerts to delete
    const alerts = await alertQueries.getByUser.all(userId);
    if (alerts.length === 0) {
        await bot.answerCallbackQuery(query.id, { text: 'No alerts to delete', show_alert: true });
        return;
    }

    await updateConversation(userId, STATES.AWAITING_DELETE_CONFIRM, { flow_chat_id: chatId, flow_message_id: messageId });

    const rows = alerts.map(a => [{
        text: `🗑️ ${a.symbol} (${a.percent_change}%)`,
        callback_data: `del:${a.id}`
    }]);
    
    rows.push([{ text: '🔙 Cancel', callback_data: 'cancel' }]);

    await bot.answerCallbackQuery(query.id);
    await editOrSendMessageText({
        chatId,
        messageId,
        text: `🗑️ <b>Delete Alert</b>\n\nTap to remove:`,
        options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: rows } }
    });
}

/**
 * Confirm alert
 */
async function handleConfirmAlert(query) {
    const userId = String(query.from.id);
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;
    const alertId = parseInt(query.data.split(':')[1], 10);

    const alert = await alertQueries.getById.get(alertId);

    if (!alert || alert.telegram_user_id !== userId) {
        await bot.answerCallbackQuery(query.id, { text: '❌ Alert not found' });
        return;
    }

    const success = await confirmAlert(alertId, String(messageId));

    if (success) {
        await bot.answerCallbackQuery(query.id, { text: '✅ Confirmed!' });

        // Update the message text to show it's historical/confirmed
        const originalText = query.message.text || '';
        const timestamp = new Date().toLocaleTimeString();
        const newText = `<b>✅ CONFIRMED AT ${timestamp}</b>\n\n${originalText}`;

        await bot.editMessageText(newText, {
            chat_id: chatId,
            message_id: messageId,
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [[
                    { text: '✓ Received', callback_data: 'noop' }
                ]]
            }
        });
    } else {
        await bot.answerCallbackQuery(query.id, { text: '⚠️ Already confirmed', show_alert: true });
    }
}

/**
 * Show help
 */
async function showHelp(query) {
    const chatId = query.message.chat.id;
    const messageId = query.message.message_id;

    const text = `❓ <b>How It Works</b>

1️⃣ <b>Create Alert</b>: Pick a coin and threshold.
2️⃣ <b>Threshold</b>: e.g., +5% = notify on rise.
3️⃣ <b>Time Window</b>: e.g., 10 min window.
4️⃣ <b>Notify</b>: Get pinged when it hits.

💡 <b>Example:</b>
${getEmoji('BTC')} BTC +5% in 10 min.`;

    await bot.answerCallbackQuery(query.id);
    await editOrSendMessageText({
        chatId,
        messageId,
        text,
        options: {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [[{ text: '🔙 Back to Menu', callback_data: 'menu:main' }]]
            }
        }
    });
}

async function editOrSendMessageText({ chatId, messageId, text, options }) {
    try {
        await bot.editMessageText(text, {
            chat_id: chatId,
            message_id: messageId,
            ...options
        });
    } catch (error) {
        await bot.sendMessage(chatId, text, options);
    }
}

/**
 * Handle text messages
 */
async function handleMessage(msg) {
    if (!msg.text || msg.text.startsWith('/')) return;

    const chatId = msg.chat.id;
    const userId = String(msg.from.id);
    const text = msg.text.trim();

    const conv = await getConversation(userId);
    const flowChatId = conv.data?.flow_chat_id || chatId;
    const flowMessageId = conv.data?.flow_message_id;

    if (conv.state === STATES.AWAITING_PERCENT) {
        const percent = parseFloat(text);

        if (isNaN(percent) || percent === 0) {
            const errorText = `❌ <b>Enter a valid number</b>\nExample: <code>5</code> or <code>-3</code>`;
            if (flowMessageId) {
                await editOrSendMessageText({
                    chatId: flowChatId,
                    messageId: flowMessageId,
                    text: errorText,
                    options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel' }]] } }
                });
            } else {
                await bot.sendMessage(chatId, errorText, { parse_mode: 'HTML' });
            }
            return;
        }

        await updateConversation(userId, STATES.AWAITING_TIMEWINDOW, { percent_change: percent });

        const dir = percent >= 0 ? '📈' : '📉';
        const nextText = `${dir} <b>Got it: ${percent >= 0 ? '+' : ''}${percent}%</b>

⏱️ <b>Enter time window (min)</b>
Example: <code>10</code> for 10 minutes`;

        if (flowMessageId) {
            await editOrSendMessageText({
                chatId: flowChatId,
                messageId: flowMessageId,
                text: nextText,
                options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel' }]] } }
            });
        } else {
            await bot.sendMessage(chatId, nextText, { parse_mode: 'HTML' });
        }
        return;
    }

    if (conv.state === STATES.AWAITING_TIMEWINDOW) {
        const minutes = parseInt(text, 10);

        if (isNaN(minutes) || minutes < 1 || minutes > 1440) {
            const errorText = `❌ <b>Enter 1-1440 minutes</b>`;
            if (flowMessageId) {
                await editOrSendMessageText({
                    chatId: flowChatId,
                    messageId: flowMessageId,
                    text: errorText,
                    options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel' }]] } }
                });
            } else {
                await bot.sendMessage(chatId, errorText, { parse_mode: 'HTML' });
            }
            return;
        }

        await createAlert(userId, minutes);
        return;
    }

    if (conv.state === STATES.AWAITING_CUSTOM_TIME) {
        const minutes = parseInt(text, 10);

        if (isNaN(minutes) || minutes < 1) {
            const errorText = `❌ <b>Enter a valid number (minutes)</b>`;
            if (flowMessageId) {
                await editOrSendMessageText({
                    chatId: flowChatId,
                    messageId: flowMessageId,
                    text: errorText,
                    options: { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: '❌ Cancel', callback_data: 'cancel' }]] } }
                });
            } else {
                await bot.sendMessage(chatId, errorText, { parse_mode: 'HTML' });
            }
            return;
        }

        await createAlert(userId, minutes);
        return;
    }
}

/**
 * Final step: Create the alert in DB
 */
async function createAlert(userId, timeWindowMinutes) {
    const conv = await getConversation(userId);
    const symbol = conv.data.symbol;
    const type = conv.data.type || 'volatility';
    const percent = type === 'volatility' ? (conv.data.percent_change || 5) : 0;
    
    const chatId = conv.data.flow_chat_id;
    const flowMessageId = conv.data.flow_message_id;

    if (!symbol) {
        await bot.sendMessage(chatId, '❌ Session expired. Please start again.');
        return;
    }

    // Get current price for baseline
    const currentPrice = await getCurrentPrice(symbol) || 0;

    try {
        await alertQueries.create.run({
            symbol,
            percent_change: percent,
            time_window_minutes: timeWindowMinutes,
            telegram_user_id: userId,
            baseline_price: currentPrice,
            type: type,
            next_trigger_at: type === 'periodic' ? new Date(Date.now() + timeWindowMinutes * 60000).toISOString() : null
        });

        const successText = type === 'periodic' 
            ? `✅ <b>Periodic Alert Created!</b>\n\nI will check <b>${symbol}</b> every <b>${timeWindowMinutes} minutes</b>.`
            : `✅ <b>Alert Created!</b>\n\nI will watch <b>${symbol}</b> for a <b>${percent}%</b> move within <b>${timeWindowMinutes} minutes</b>.`;

        const replyMarkup = {
            inline_keyboard: [
                [{ text: '➕ Add Another', callback_data: 'menu:new' }],
                [{ text: '📖 Back to Menu', callback_data: 'menu:main' }]
            ]
        };

        if (flowMessageId) {
            await editOrSendMessageText({
                chatId,
                messageId: flowMessageId,
                text: successText,
                options: { parse_mode: 'HTML', reply_markup: replyMarkup }
            });
        } else {
            await bot.sendMessage(chatId, successText, {
                parse_mode: 'HTML',
                reply_markup: replyMarkup
            });
        }

        await resetConversation(userId);
    } catch (error) {
        console.error('[Telegram] Alert creation failed:', error);
        await bot.sendMessage(chatId, '⚠️ Failed to create alert. Please try again.');
    }
}

/**
 * Send price alert notification
 */
export async function sendAlertMessage(alert, currentPrice, percentChange, baselinePrice, isPeriodic = false) {
    if (!bot) return null;

    const emoji = getEmoji(alert.symbol);
    const isUp = percentChange >= 0;

    // Directional emojis
    const headerEmoji = isUp ? '🚀' : '🔻';
    const sign = isUp ? '+' : '';
    
    let text;
    if (isPeriodic) {
        const now = new Date();
        const month = now.toLocaleString('en-US', { month: 'short' });
        const timeString = `${now.getDate()} ${month} • ${now.getUTCHours().toString().padStart(2, '0')}:${now.getUTCMinutes().toString().padStart(2, '0')} UTC`;
        
        const minutes = alert.time_window_minutes || 60;
        const timeWindowText = minutes >= 60 
            ? `${(minutes / 60).toFixed(1).replace(/\.0$/, '')}h` 
            : `${minutes}m`;
            
        const changeEmoji = isUp ? '📈' : '📉';

        text = `🚨 <b>PRICE ALERT</b>

<b>${alert.symbol}/USDT</b>
💰 <b>Price:</b> $${currentPrice.toLocaleString()}
${changeEmoji} <b>Change:</b> ${sign}${percentChange.toFixed(2)}% (${timeWindowText})

⏱ ${timeString}`;
    } else {
        text = `${headerEmoji} <b>${alert.symbol} Alert</b>
💰 <b>$${currentPrice.toLocaleString()}</b> (${sign}${percentChange.toFixed(2)}%)`;
    }

    try {
        const sent = await bot.sendMessage(alert.telegram_user_id, text, {
            parse_mode: 'HTML',
            reply_markup: {
                inline_keyboard: [[
                    { text: '🗑️ Stop Alert', callback_data: `del:${alert.id}` }
                ]]
            }
        });

        console.log(`[Telegram] Alert sent: ${alert.symbol} to ${alert.telegram_user_id}`);
        return sent.message_id;
    } catch (error) {
        console.error('[Telegram] Send failed:', error.message);
        return null;
    }
}

export function getBot() {
    return bot;
}
