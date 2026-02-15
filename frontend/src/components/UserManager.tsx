import { useEffect, useState } from 'react';
import { addUser, deleteUser, getUsers, toggleUser } from '../api';
import type { User } from '../types';

type Props = {
    token: string;
};

function getErrorMessage(error: unknown) {
    if (error instanceof Error) return error.message;
    return String(error);
}

function normalizeUsers(data: unknown): User[] {
    if (!Array.isArray(data)) return [];
    return data.filter(Boolean) as User[];
}

export default function UserManager({ token }: Props) {
    const [users, setUsers] = useState<User[]>([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [newUserId, setNewUserId] = useState('');
    const [newUsername, setNewUsername] = useState('');
    const [adding, setAdding] = useState(false);

    useEffect(() => {
        void loadUsers();
    }, []);

    const loadUsers = async () => {
        try {
            setLoading(true);
            const data = await getUsers(token);
            setUsers(normalizeUsers(data));
        } catch (err) {
            setError(getErrorMessage(err));
        } finally {
            setLoading(false);
        }
    };

    const handleAdd = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!newUserId.trim()) return;

        try {
            setAdding(true);
            await addUser(token, {
                telegram_id: newUserId.trim(),
                username: newUsername.trim() || null
            });
            setNewUserId('');
            setNewUsername('');
            void loadUsers();
        } catch (err) {
            alert('Failed to add user: ' + getErrorMessage(err));
        } finally {
            setAdding(false);
        }
    };

    const handleToggle = async (telegramId: string) => {
        try {
            await toggleUser(token, telegramId);
            void loadUsers();
        } catch (err) {
            alert('Failed to toggle user: ' + getErrorMessage(err));
        }
    };

    const handleDelete = async (telegramId: string) => {
        if (!confirm('Remove this user from the allowed list?')) return;

        try {
            await deleteUser(token, telegramId);
            void loadUsers();
        } catch (err) {
            alert('Failed to delete user: ' + getErrorMessage(err));
        }
    };

    if (loading) {
        return (
            <div className="loading-container">
                <div className="loading-spinner"></div>
            </div>
        );
    }

    return (
        <div>
            <div className="card mb-md">
                <div className="card-header">
                    <h3 className="card-title">➕ Add Allowed User</h3>
                </div>
                <form onSubmit={handleAdd}>
                    <div className="form-row">
                        <div className="form-group">
                            <label className="form-label" htmlFor="telegram_id">
                                Telegram User ID *
                            </label>
                            <input
                                id="telegram_id"
                                type="text"
                                className="form-input"
                                value={newUserId}
                                onChange={(e) => setNewUserId(e.target.value)}
                                placeholder="e.g., 123456789"
                                required
                            />
                            <small className="text-muted" style={{ fontSize: '0.7rem' }}>
                                User can get their ID by messaging @userinfobot on Telegram
                            </small>
                        </div>
                        <div className="form-group">
                            <label className="form-label" htmlFor="username">
                                Username (optional)
                            </label>
                            <input
                                id="username"
                                type="text"
                                className="form-input"
                                value={newUsername}
                                onChange={(e) => setNewUsername(e.target.value)}
                                placeholder="e.g., john_doe"
                            />
                        </div>
                    </div>
                    <button type="submit" className="btn btn-primary" disabled={adding || !newUserId.trim()}>
                        {adding ? 'Adding...' : '➕ Add User'}
                    </button>
                </form>
            </div>

            <div className="card">
                <div className="card-header">
                    <h3 className="card-title">👥 Allowed Users ({users.length})</h3>
                </div>

                {error && <div className="login-error">{error}</div>}

                {users.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-state-icon">👤</div>
                        <h3 className="empty-state-title">No Users Added</h3>
                        <p>Add Telegram user IDs to allow them to receive alerts.</p>
                    </div>
                ) : (
                    <table className="data-table">
                        <thead>
                            <tr>
                                <th>Telegram ID</th>
                                <th>Username</th>
                                <th>Status</th>
                                <th>Added</th>
                                <th>Actions</th>
                            </tr>
                        </thead>
                        <tbody>
                            {users.map((user) => (
                                <tr key={user.telegram_id}>
                                    <td className="font-mono">{user.telegram_id}</td>
                                    <td>{user.username || '-'}</td>
                                    <td>
                                        <span className={`badge ${user.is_active ? 'badge-success' : 'badge-warning'}`}>
                                            {user.is_active ? '✅ Active' : '⏸️ Inactive'}
                                        </span>
                                    </td>
                                    <td className="text-muted">{new Date(user.added_at).toLocaleDateString()}</td>
                                    <td>
                                        <div className="flex gap-sm">
                                            <button className="btn btn-ghost btn-sm" onClick={() => handleToggle(user.telegram_id)}>
                                                {user.is_active ? '⏸️' : '▶️'}
                                            </button>
                                            <button className="btn btn-danger btn-sm" onClick={() => handleDelete(user.telegram_id)}>
                                                🗑️
                                            </button>
                                        </div>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                )}
            </div>
        </div>
    );
}

