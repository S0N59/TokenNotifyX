const API_BASE = import.meta.env.VITE_API_URL || '/api';

function getAuthHeaders(token: string) {
    return {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Bypass-Tunnel-Reminder': 'true'
    };
}

function getPublicHeaders() {
    return {
        'Content-Type': 'application/json',
        'Bypass-Tunnel-Reminder': 'true'
    };
}

async function handleResponse<T>(response: Response): Promise<T> {
    const text = await response.text();
    const data: unknown = text ? JSON.parse(text) : null;
    if (!response.ok) {
        const message =
            typeof data === 'object' && data !== null && ('message' in data || 'error' in data)
                ? String((data as any).message || (data as any).error)
                : 'Request failed';
        throw new Error(message);
    }
    return data as T;
}

export async function login(token: string) {
    const response = await fetch(`${API_BASE}/auth/login`, {
        method: 'POST',
        headers: getPublicHeaders(),
        body: JSON.stringify({ token })
    });
    return handleResponse<unknown>(response);
}

export async function getSymbols() {
    const response = await fetch(`${API_BASE}/symbols`, {
        headers: getPublicHeaders()
    });
    return handleResponse<string[]>(response);
}

export async function getAlerts(token: string) {
    const response = await fetch(`${API_BASE}/alerts`, {
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function createAlert(token: string, alertData: unknown) {
    const response = await fetch(`${API_BASE}/alerts`, {
        method: 'POST',
        headers: getAuthHeaders(token),
        body: JSON.stringify(alertData)
    });
    return handleResponse<unknown>(response);
}

export async function updateAlert(token: string, id: number, alertData: unknown) {
    const response = await fetch(`${API_BASE}/alerts/${id}`, {
        method: 'PUT',
        headers: getAuthHeaders(token),
        body: JSON.stringify(alertData)
    });
    return handleResponse<unknown>(response);
}

export async function toggleAlert(token: string, id: number) {
    const response = await fetch(`${API_BASE}/alerts/${id}/toggle`, {
        method: 'PATCH',
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function deleteAlert(token: string, id: number) {
    const response = await fetch(`${API_BASE}/alerts/${id}`, {
        method: 'DELETE',
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function getUsers(token: string) {
    const response = await fetch(`${API_BASE}/users`, {
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function addUser(token: string, userData: unknown) {
    const response = await fetch(`${API_BASE}/users`, {
        method: 'POST',
        headers: getAuthHeaders(token),
        body: JSON.stringify(userData)
    });
    return handleResponse<unknown>(response);
}

export async function toggleUser(token: string, telegramId: string) {
    const response = await fetch(`${API_BASE}/users/${telegramId}/toggle`, {
        method: 'PATCH',
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function deleteUser(token: string, telegramId: string) {
    const response = await fetch(`${API_BASE}/users/${telegramId}`, {
        method: 'DELETE',
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function getHistory(token: string) {
    const response = await fetch(`${API_BASE}/history`, {
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

export async function getStats(token: string) {
    const response = await fetch(`${API_BASE}/history/stats`, {
        headers: getAuthHeaders(token)
    });
    return handleResponse<unknown>(response);
}

