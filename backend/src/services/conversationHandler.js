/**
 * Conversation Handler
 * Manages multi-step conversations for the Telegram bot
 * Uses Database for persistence (Stateless/Serverless compatible)
 */

import { conversationQueries } from '../database.js';

// Conversation states
const STATES = {
    IDLE: 'idle',
    AWAITING_SYMBOL: 'awaiting_symbol',
    AWAITING_TYPE: 'awaiting_type', // New state for selecting Volatility vs Periodic
    AWAITING_PERCENT: 'awaiting_percent',
    AWAITING_TIMEWINDOW: 'awaiting_timewindow',
    AWAITING_CUSTOM_TIME: 'awaiting_custom_time', // For custom periodic interval
    AWAITING_EDIT_CHOICE: 'awaiting_edit_choice',
    AWAITING_EDIT_VALUE: 'awaiting_edit_value',
    AWAITING_DELETE_CONFIRM: 'awaiting_delete_confirm'
};

/**
 * Get conversation state for a user
 * @param {string} userId 
 */
async function getConversation(userId) {
    try {
        const row = await conversationQueries.get.get(userId);
        if (row) {
            return {
                state: row.state,
                data: JSON.parse(row.data || '{}')
            };
        }
    } catch (error) {
        console.error(`[Conversation] Failed to get state for ${userId}:`, error.message);
    }
    
    // Default/Empty state
    return {
        state: STATES.IDLE,
        data: {}
    };
}

/**
 * Update conversation state
 * @param {string} userId 
 * @param {string} state 
 * @param {object} data 
 */
async function updateConversation(userId, state, data = {}) {
    try {
        // Merge with existing data if needed, but usually we pass full context or accumulate it
        // To be safe, let's fetch first to merge
        const current = await getConversation(userId);
        const newData = { ...current.data, ...data };
        
        await conversationQueries.upsert.run({
            user_id: userId,
            state: state,
            data: JSON.stringify(newData)
        });
    } catch (error) {
        console.error(`[Conversation] Failed to update state for ${userId}:`, error.message);
    }
}

/**
 * Reset conversation to idle
 * @param {string} userId 
 */
async function resetConversation(userId) {
    try {
        await conversationQueries.upsert.run({
            user_id: userId,
            state: STATES.IDLE,
            data: '{}'
        });
    } catch (error) {
        console.error(`[Conversation] Failed to reset state for ${userId}:`, error.message);
    }
}

/**
 * Check if user is in a conversation
 * @param {string} userId 
 */
async function isInConversation(userId) {
    const conv = await getConversation(userId);
    return conv.state !== STATES.IDLE;
}

export {
    STATES,
    getConversation,
    updateConversation,
    resetConversation,
    isInConversation
};
