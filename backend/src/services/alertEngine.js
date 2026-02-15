import { alertQueries, historyQueries, confirmationQueries } from '../database.js';
import { fetchPrices, getHistoricalPrice, calculatePercentChange, getCurrentPrice } from './pricePoller.js';
import { sendAlertMessage } from './telegram.js';

/**
 * Alert State Machine
 * 
 * States:
 * - idle: Alert is active but threshold not crossed
 * - triggered: Threshold crossed, notification sent, awaiting confirmation (if required)
 * - confirmed: User confirmed the alert (only if requires_confirmation)
 * 
 * Transitions:
 * - idle -> triggered: When price change exceeds threshold
 * - triggered -> confirmed: When user clicks "Confirm" button
 * - triggered -> idle: When price recovers (optional, configurable)
 * - any -> deleted: When user deletes the alert
 */

/**
 * Main function to check all active alerts against current prices
 * Called either by internal poller or n8n webhook
 */
export async function checkPricesAndTriggerAlerts() {
    const results = {
        checked: 0,
        triggered: 0,
        errors: []
    };

    try {
        console.log(`[AlertEngine] Heartbeat: Checking alerts at ${new Date().toISOString()}`);

        // Get all active alerts
        const activeAlerts = await alertQueries.getActive.all();

        if (activeAlerts.length === 0) {
            console.log('[AlertEngine] No active alerts found in DB.');
            return results;
        }

        console.log(`[AlertEngine] Found ${activeAlerts.length} active alerts.`);

        // Get unique symbols from alerts
        const symbols = [...new Set(activeAlerts.map(a => a.symbol))];

        // Fetch current prices
        await fetchPrices(symbols);

        // Check each alert
        for (const alert of activeAlerts) {
            results.checked++;

            try {
                if (alert.type === 'periodic') {
                    await checkPeriodicAlert(alert);
                } else {
                    await checkSingleAlert(alert);
                }
            } catch (error) {
                results.errors.push({ alertId: alert.id, error: error.message });
                console.error(`[AlertEngine] Error checking alert ${alert.id}:`, error.message);
            }
        }

        if (results.triggered > 0) {
            console.log(`[AlertEngine] Checked ${results.checked} alerts, triggered ${results.triggered}`);
        }
        return results;
    } catch (error) {
        console.error('[AlertEngine] Error in checkPricesAndTriggerAlerts:', error);
        throw error;
    }
}

/**
 * Check a periodic alert
 */
async function checkPeriodicAlert(alert) {
    const now = Date.now(); // Using timestamp for easier comparison
    const nextTrigger = alert.next_trigger_at ? new Date(alert.next_trigger_at).getTime() : 0;
    
    console.log(`[AlertEngine] Alert ${alert.id} (${alert.symbol}): Now=${now}, Next=${nextTrigger}, Diff=${(nextTrigger - now)/1000}s`);

    // If never triggered or time passed
    if (nextTrigger === 0 || now >= nextTrigger) {
        console.log(`[AlertEngine] Checking periodic alert ${alert.id} for ${alert.symbol}`);
        
        let currentPrice = getCurrentPrice(alert.symbol);
        
        // Force fetch if missing
        if (!currentPrice) {
            console.log(`[AlertEngine] Cache miss for ${alert.symbol}, fetching...`);
            await fetchPrices([alert.symbol]);
            currentPrice = getCurrentPrice(alert.symbol);
        }

        if (!currentPrice) {
            console.log(`[AlertEngine] Failed to get price for ${alert.symbol}, skipping.`);
            return;
        }

        const baselinePrice = alert.baseline_price || currentPrice;
        const percentChange = calculatePercentChange(baselinePrice, currentPrice);

        // Send notification
        console.log(`[AlertEngine] Sending periodic notification for ${alert.symbol}`);
        // Pass true for isPeriodic
        const messageId = await sendAlertMessage(alert, currentPrice, percentChange, baselinePrice, true);

        if (messageId) {
            // Calculate next trigger time from NOW (not from last scheduled time, to prevent catch-up bursts)
            const intervalMinutes = alert.time_window_minutes || 60;
            const nextTime = new Date(now + intervalMinutes * 60000);

            // Update alert
            await alertQueries.update.run({
                id: alert.id,
                baseline_price: currentPrice,
                next_trigger_at: nextTime.toISOString(),
                last_triggered_at: new Date().toISOString(),
                telegram_message_id: messageId.toString()
            });
            
            console.log(`[AlertEngine] Rescheduled ${alert.symbol} for ${nextTime.toISOString()}`);
        } else {
            console.log(`[AlertEngine] Failed to send notification for ${alert.symbol}, will retry next cycle.`);
        }
    }
}

async function updateNextTrigger(alert) {
    const intervalMinutes = alert.time_window_minutes || 60; // Default 60m if missing
    const nextTime = new Date(Date.now() + intervalMinutes * 60000);
    
    await alertQueries.update.run({
        id: alert.id,
        next_trigger_at: nextTime.toISOString()
    });
}

/**
 * Check a single alert against current price
 */
async function checkSingleAlert(alert) {
    const currentPrice = getCurrentPrice(alert.symbol);
    if (!currentPrice) {
        console.log(`[AlertEngine] No price available for ${alert.symbol}`);
        return;
    }

    const historicalPrice = await getHistoricalPrice(alert.symbol, alert.time_window_minutes);
    if (!historicalPrice) {
        // console.log(`[AlertEngine] No historical price for ${alert.symbol} (${alert.time_window_minutes}min ago)`);
        return;
    }

    const percentChange = calculatePercentChange(historicalPrice, currentPrice);
    const thresholdExceeded = Math.abs(percentChange) >= Math.abs(alert.percent_change);

    // Direction check: positive threshold = price increase, negative = decrease
    const directionMatches = alert.percent_change > 0
        ? percentChange >= alert.percent_change
        : percentChange <= alert.percent_change;

    // console.log(`[AlertEngine] ${alert.symbol}: ${percentChange.toFixed(2)}% change (threshold: ${alert.percent_change}%)`);

    // State machine logic
    if (alert.state === 'idle' && thresholdExceeded && directionMatches) {
        await transitionToTriggered(alert, currentPrice, percentChange, historicalPrice);
    }
}

/**
 * Handle state transition: idle -> triggered
 */
async function transitionToTriggered(alert, currentPrice, percentChange, historicalPrice) {
    // Send notification
    // Note: Single alerts are NOT periodic, so we pass false for isPeriodic
    const messageId = await sendAlertMessage(alert, currentPrice, percentChange, historicalPrice, false);

    if (messageId) {
        // Update history
        await historyQueries.create.run({
            alert_id: alert.id,
            event_type: 'TRIGGERED',
            old_state: 'idle',
            new_state: 'triggered', // Log as triggered
            metadata: JSON.stringify({ price: currentPrice, change: percentChange })
        });

        // IMPORTANT: We do NOT set state to 'triggered' anymore.
        // We keep it 'idle' so it can trigger again immediately if conditions match.
        // But we update 'last_triggered_at' and 'baseline_price' to reset the volatility window.
        
        await alertQueries.update.run({
            id: alert.id,
            last_triggered_at: new Date().toISOString(),
            telegram_message_id: messageId.toString(),
            baseline_price: currentPrice // Reset baseline to current price so we track NEW volatility from here
        });
    }
}

/**
 * Handle user confirmation of an alert
 * Called from Telegram callback handler
 * @param {number} alertId - ID of the alert to confirm
 * @param {string} messageId - Telegram message ID
 * @returns {boolean} True if confirmation was successful
 */
export async function confirmAlert(alertId, messageId) {
    const alert = await alertQueries.getById.get(alertId);

    if (!alert) {
        console.log(`[AlertEngine] Alert ${alertId} not found`);
        return false;
    }

    if (alert.state !== 'triggered') {
        console.log(`[AlertEngine] Alert ${alertId} is not in triggered state (current: ${alert.state})`);
        return false;
    }

    // Idempotency check - can only confirm once
    const existingConfirmation = await confirmationQueries.exists.get(alertId);
    if (existingConfirmation) {
        console.log(`[AlertEngine] Alert ${alertId} already confirmed`);
        return false;
    }

    // Record confirmation
    await confirmationQueries.create.run({
        alert_id: alertId,
        message_id: String(messageId)
    });

    // Update state
    await alertQueries.updateState.run({
        id: alertId,
        state: 'confirmed'
    });

    // Log the transition
    await historyQueries.create.run({
        alert_id: alertId,
        event_type: 'CONFIRMED',
        old_state: 'triggered',
        new_state: 'confirmed',
        metadata: JSON.stringify({ message_id: messageId })
    });

    console.log(`[AlertEngine] Alert ${alertId} confirmed`);
    return true;
}

/**
 * Handle deletion of an alert via Telegram
 * @param {number} alertId - ID of the alert to delete
 * @returns {boolean} True if deletion was successful
 */
export async function deleteAlertFromTelegram(alertId) {
    const alert = await alertQueries.getById.get(alertId);

    if (!alert) {
        console.log(`[AlertEngine] Alert ${alertId} not found`);
        return false;
    }

    // Log the deletion
    await historyQueries.create.run({
        alert_id: alertId,
        event_type: 'DELETED_VIA_TELEGRAM',
        old_state: alert.state,
        new_state: null,
        metadata: JSON.stringify({ symbol: alert.symbol })
    });

    // Delete confirmation record if exists
    await confirmationQueries.delete.run(alertId);

    // Delete the alert
    await alertQueries.delete.run(alertId);

    console.log(`[AlertEngine] Alert ${alertId} deleted`);
    return true;
}

/**
 * Manually trigger an alert (for testing via n8n webhook)
 * @param {number} alertId - ID of the alert to trigger
 */
export async function triggerAlertManually(alertId) {
    const alert = await alertQueries.getById.get(alertId);

    if (!alert) {
        throw new Error(`Alert ${alertId} not found`);
    }

    if (alert.state !== 'idle') {
        throw new Error(`Alert ${alertId} is not in idle state`);
    }

    // Fetch current price
    await fetchPrices([alert.symbol]);
    const currentPrice = getCurrentPrice(alert.symbol);

    if (!currentPrice) {
        throw new Error(`Could not fetch price for ${alert.symbol}`);
    }

    // Force trigger with current values
    await transitionToTriggered(alert, currentPrice, alert.percent_change, currentPrice);

    return { success: true, alertId, symbol: alert.symbol, price: currentPrice };
}

/**
 * Reset an alert back to idle state
 * @param {number} alertId - ID of the alert to reset
 */
export async function resetAlert(alertId) {
    const alert = await alertQueries.getById.get(alertId);

    if (!alert) {
        throw new Error(`Alert ${alertId} not found`);
    }

    // Clear confirmation if exists
    await confirmationQueries.delete.run(alertId);

    // Reset state
    await alertQueries.updateState.run({
        id: alertId,
        state: 'idle'
    });

    // Log the reset
    await historyQueries.create.run({
        alert_id: alertId,
        event_type: 'RESET',
        old_state: alert.state,
        new_state: 'idle',
        metadata: null
    });

    return { success: true, alertId };
}