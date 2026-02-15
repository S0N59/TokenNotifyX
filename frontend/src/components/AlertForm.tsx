import { useEffect, useState } from 'react';
import { getSymbols, getUsers } from '../api';
import type { Alert, User } from '../types';

type AlertFormData = {
    symbol: string;
    percent_change: number | string;
    time_window_minutes: number | string;
    enabled: boolean;
    requires_confirmation: boolean;
    telegram_user_id: string;
};

type Props = {
    token: string;
    onSubmit: (alertData: Record<string, unknown>) => Promise<void>;
    onCancel?: () => void;
    editingAlert: Alert | null;
    isTelegram: boolean;
};

const DEFAULT_SYMBOLS = ['BTC', 'ETH', 'SOL', 'XRP', 'ADA', 'DOGE', 'DOT', 'MATIC', 'LINK', 'AVAX'];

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

function normalizeUsers(data: unknown): User[] {
    if (!Array.isArray(data)) return [];
    return data.filter(Boolean) as User[];
}

export default function AlertForm({ token, onSubmit, onCancel, editingAlert, isTelegram }: Props) {
    const [symbols, setSymbols] = useState<string[]>([]);
    const [users, setUsers] = useState<User[]>([]);
    const [formData, setFormData] = useState<AlertFormData>({
        symbol: 'BTC',
        percent_change: 5,
        time_window_minutes: 10,
        enabled: true,
        requires_confirmation: false,
        telegram_user_id: ''
    });
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');

    useEffect(() => {
        void loadData();
    }, []);

    useEffect(() => {
        if (editingAlert) {
            setFormData({
                symbol: editingAlert.symbol,
                percent_change: editingAlert.percent_change,
                time_window_minutes: editingAlert.time_window_minutes,
                enabled: Boolean(editingAlert.enabled),
                requires_confirmation: Boolean(editingAlert.requires_confirmation),
                telegram_user_id: editingAlert.telegram_user_id
            });
        } else if (isTelegram) {
            setFormData((prev) => ({
                ...prev,
                telegram_user_id: 'me'
            }));
        }
    }, [editingAlert, isTelegram]);

    const loadData = async () => {
        try {
            const promises: Promise<unknown>[] = [getSymbols()];
            if (!isTelegram) {
                promises.push(getUsers(token));
            }

            const results = await Promise.all(promises);
            const symbolsData = results[0] as string[];
            const usersData = results[1];

            const normalizedSymbols = Array.isArray(symbolsData) && symbolsData.length > 0 ? symbolsData : DEFAULT_SYMBOLS;
            setSymbols(normalizedSymbols);

            if (!editingAlert && normalizedSymbols.length > 0) {
                setFormData((prev) => ({
                    ...prev,
                    symbol: normalizedSymbols.includes(prev.symbol) ? prev.symbol : normalizedSymbols[0]
                }));
            }

            if (usersData) {
                const userList = normalizeUsers(usersData);
                const activeUsers = userList.filter((u) => Boolean(u.is_active));
                setUsers(activeUsers);

                if (!editingAlert && userList.length > 0) {
                    setFormData((prev) => ({
                        ...prev,
                        telegram_user_id: userList[0].telegram_id
                    }));
                }
            }
        } catch (err) {
            console.error('Failed to load form data:', err);
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        const isCheckbox = e.target instanceof HTMLInputElement && e.target.type === 'checkbox';
        const checked = e.target instanceof HTMLInputElement ? e.target.checked : false;

        setFormData((prev) => ({
            ...prev,
            [name]: isCheckbox ? checked : value
        }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setError('');
        setLoading(true);

        try {
            await onSubmit({
                ...formData,
                percent_change: parseFloat(String(formData.percent_change)),
                time_window_minutes: parseInt(String(formData.time_window_minutes), 10)
            });
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    return (
        <div className="card">
            <div className="card-header">
                <h3 className="card-title">{editingAlert ? '✏️ Edit Alert' : '➕ Create New Alert'}</h3>
                {onCancel && (
                    <button className="btn btn-ghost btn-sm" onClick={onCancel}>
                        ✕ Cancel
                    </button>
                )}
            </div>

            {error && <div className="login-error mb-md">{error}</div>}

            <form onSubmit={handleSubmit}>
                <div className="form-row">
                    <div className="form-group">
                        <label className="form-label" htmlFor="symbol">
                            Symbol
                        </label>
                        <select
                            id="symbol"
                            name="symbol"
                            className="form-select"
                            value={formData.symbol}
                            onChange={handleChange}
                            required
                        >
                            {symbols.map((s) => (
                                <option key={s} value={s}>
                                    {SYMBOL_EMOJIS[s] || '💰'} {s}
                                </option>
                            ))}
                        </select>
                    </div>

                    {!isTelegram && (
                        <div className="form-group">
                            <label className="form-label" htmlFor="telegram_user_id">
                                Telegram User
                            </label>
                            <select
                                id="telegram_user_id"
                                name="telegram_user_id"
                                className="form-select"
                                value={formData.telegram_user_id}
                                onChange={handleChange}
                                required
                            >
                                <option value="">Select user...</option>
                                {users.map((u) => (
                                    <option key={u.telegram_id} value={u.telegram_id}>
                                        {u.username || u.telegram_id}
                                    </option>
                                ))}
                            </select>
                        </div>
                    )}
                </div>

                <div className="form-row">
                    <div className="form-group">
                        <label className="form-label" htmlFor="percent_change">
                            Price Change (%)
                        </label>
                        <input
                            id="percent_change"
                            name="percent_change"
                            type="number"
                            step="0.1"
                            className="form-input"
                            value={formData.percent_change}
                            onChange={handleChange}
                            placeholder="e.g., 5 or -5"
                            required
                        />
                        <small className="text-muted" style={{ fontSize: '0.7rem' }}>
                            Positive = price increase, Negative = price decrease
                        </small>
                    </div>

                    <div className="form-group">
                        <label className="form-label" htmlFor="time_window_minutes">
                            Time Window (minutes)
                        </label>
                        <input
                            id="time_window_minutes"
                            name="time_window_minutes"
                            type="number"
                            min="1"
                            max="1440"
                            className="form-input"
                            value={formData.time_window_minutes}
                            onChange={handleChange}
                            placeholder="e.g., 10"
                            required
                        />
                    </div>
                </div>

                <div className="form-row">
                    <div className="form-group">
                        <label className="form-checkbox">
                            <input type="checkbox" name="enabled" checked={formData.enabled} onChange={handleChange} />
                            <span>Enabled</span>
                        </label>
                    </div>

                    <div className="form-group">
                        <label className="form-checkbox">
                            <input
                                type="checkbox"
                                name="requires_confirmation"
                                checked={formData.requires_confirmation}
                                onChange={handleChange}
                            />
                            <span>Require Confirmation</span>
                        </label>
                    </div>
                </div>

                <div className="form-actions">
                    <button type="submit" className="btn btn-primary" disabled={loading}>
                        {loading ? 'Saving...' : editingAlert ? 'Update Alert' : 'Create Alert'}
                    </button>
                </div>
            </form>
        </div>
    );
}

