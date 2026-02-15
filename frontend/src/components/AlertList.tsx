import { useEffect, useState } from 'react';
import { deleteAlert, getAlerts, toggleAlert } from '../api';
import type { Alert } from '../types';

type Props = {
    token: string;
    onEdit: (alert: Alert) => void;
    refreshTrigger: number;
};

const SYMBOL_EMOJIS: Record<string, string> = {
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

function getErrorMessage(error: unknown) {
    if (error instanceof Error) return error.message;
    return String(error);
}

function normalizeAlerts(data: unknown): Alert[] {
    if (!Array.isArray(data)) return [];
    return data.filter(Boolean) as Alert[];
}

export default function AlertList({ token, onEdit, refreshTrigger }: Props) {
    const [alerts, setAlerts] = useState<Alert[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');

    useEffect(() => {
        void loadAlerts();
    }, [refreshTrigger]);

    const loadAlerts = async () => {
        try {
            setLoading(true);
            const data = await getAlerts(token);
            setAlerts(normalizeAlerts(data));
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    const handleToggle = async (id: number) => {
        try {
            await toggleAlert(token, id);
            void loadAlerts();
        } catch (err) {
            alert('Failed to toggle alert: ' + getErrorMessage(err));
        }
    };

    const handleDelete = async (id: number) => {
        if (!confirm('Are you sure you want to delete this alert?')) return;

        try {
            await deleteAlert(token, id);
            void loadAlerts();
        } catch (err) {
            alert('Failed to delete alert: ' + getErrorMessage(err));
        }
    };

    const getStateBadge = (state: string) => {
        switch (state) {
            case 'idle':
                return <span className="badge badge-idle">⏸️ Idle</span>;
            case 'triggered':
                return <span className="badge badge-triggered">⚡ Triggered</span>;
            case 'confirmed':
                return <span className="badge badge-confirmed">✅ Confirmed</span>;
            default:
                return <span className="badge">{state}</span>;
        }
    };

    if (loading) {
        return (
            <div className="loading-container">
                <div className="loading-spinner"></div>
            </div>
        );
    }

    if (error) {
        return (
            <div className="card">
                <div className="login-error">{error}</div>
                <button className="btn btn-ghost" onClick={loadAlerts}>
                    🔄 Retry
                </button>
            </div>
        );
    }

    if (alerts.length === 0) {
        return (
            <div className="card">
                <div className="empty-state">
                    <div className="empty-state-icon">📭</div>
                    <h3 className="empty-state-title">No Alerts Yet</h3>
                    <p>Create your first alert using the form above.</p>
                </div>
            </div>
        );
    }

    return (
        <div className="alert-grid">
            {alerts.map((alertItem) => (
                <div key={alertItem.id} className={`card alert-card ${alertItem.state}`}>
                    <div className="flex items-center justify-between">
                        <span className="alert-symbol">
                            {SYMBOL_EMOJIS[alertItem.symbol] || '💰'} {alertItem.symbol}
                        </span>
                        {getStateBadge(String(alertItem.state))}
                    </div>

                    <div className="alert-details">
                        <div className="alert-detail">
                            <span className="alert-detail-label">Threshold</span>
                            <span className="alert-detail-value">
                                {alertItem.percent_change > 0 ? '+' : ''}
                                {alertItem.percent_change}%
                            </span>
                        </div>
                        <div className="alert-detail">
                            <span className="alert-detail-label">Time Window</span>
                            <span className="alert-detail-value">{alertItem.time_window_minutes}min</span>
                        </div>
                        <div className="alert-detail">
                            <span className="alert-detail-label">User ID</span>
                            <span className="alert-detail-value font-mono">{alertItem.telegram_user_id}</span>
                        </div>
                        <div className="alert-detail">
                            <span className="alert-detail-label">Confirmation</span>
                            <span className="alert-detail-value">{alertItem.requires_confirmation ? '✅ Required' : '❌ Not required'}</span>
                        </div>
                    </div>

                    <div className="flex items-center justify-between">
                        <div className="flex items-center gap-sm">
                            <span className={`status-dot ${alertItem.enabled ? 'active' : 'inactive'}`}></span>
                            <span className="text-muted" style={{ fontSize: '0.75rem' }}>
                                {alertItem.enabled ? 'Active' : 'Paused'}
                            </span>
                        </div>
                        <div
                            className={`toggle-switch ${alertItem.enabled ? 'active' : ''}`}
                            onClick={() => handleToggle(alertItem.id)}
                            title={alertItem.enabled ? 'Click to disable' : 'Click to enable'}
                        ></div>
                    </div>

                    <div className="alert-actions">
                        <button className="btn btn-ghost btn-sm flex-1" onClick={() => onEdit(alertItem)}>
                            ✏️ Edit
                        </button>
                        <button className="btn btn-danger btn-sm" onClick={() => handleDelete(alertItem.id)}>
                            🗑️ Delete
                        </button>
                    </div>
                </div>
            ))}
        </div>
    );
}

