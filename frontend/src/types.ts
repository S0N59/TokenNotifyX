export type AlertState = 'idle' | 'triggered' | 'confirmed' | string;

export interface Alert {
    id: number;
    symbol: string;
    percent_change: number;
    time_window_minutes: number;
    enabled: number | boolean;
    requires_confirmation: number | boolean;
    telegram_user_id: string;
    state: AlertState;
}

export interface User {
    telegram_id: string;
    username: string | null;
    is_active: number | boolean;
    added_at: string;
}

export interface HistoryEvent {
    id: number;
    alert_id: number;
    event_type: string;
    old_state: string | null;
    new_state: string | null;
    created_at: string;
    symbol?: string | null;
}

export interface Stats {
    total_alerts: number;
    active_alerts: number;
    by_state: Record<string, number>;
}

