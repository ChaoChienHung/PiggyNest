import axios from 'axios';

export const getApiError = (error: unknown, fallback: string): string => {
    if (axios.isAxiosError(error) && typeof error.response?.data?.detail === 'string') {
        return error.response.data.detail;
    }
    return fallback;
};

// The phone build is served together with the API, so it calls the address it was opened from.
const BACKEND_URL = import.meta.env.MODE === 'phone'
    ? '/api/v1'
    : (import.meta.env.VITE_API_BASE_URL || 'http://127.0.0.1:8000/api/v1').replace(/\/$/, '');

/** Sent when the session has ended, so the app can show the unlock page. */
export const SESSION_ENDED = 'piggynest:session-ended';

export const apiClient = axios.create({
    baseURL: BACKEND_URL,
    headers: {
        'Content-Type': 'application/json',
    },
});

apiClient.interceptors.request.use((config) => {
    const token = localStorage.getItem('piggy_token');
    if (token) {
        config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
});

apiClient.interceptors.response.use(
    (response) => response,
    (error) => {
        if (error.response?.status === 401) {
            localStorage.removeItem('piggy_token');
            window.dispatchEvent(new Event(SESSION_ENDED));
        }
        return Promise.reject(error);
    }
);
