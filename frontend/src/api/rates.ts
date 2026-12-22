import { apiClient } from './client';

export interface CurrencyRate {
    currency: string;
    rate_to_ntd: number;
    /** The user's own rate, the daily web rate, or the starting default. */
    source: 'manual' | 'web' | 'default';
    updated_at: string;
    web_rate_to_ntd: number | null;
}

export const ratesApi = {
    list: async (): Promise<CurrencyRate[]> => {
        const { data } = await apiClient.get('/auth/me/rates');
        return data;
    },
    save: async (currency: string, rateToNtd: number): Promise<CurrencyRate> => {
        const { data } = await apiClient.put(`/auth/me/rates/${currency}`, { rate_to_ntd: rateToNtd });
        return data;
    },
    useWebRate: async (currency: string): Promise<CurrencyRate> => {
        const { data } = await apiClient.delete(`/auth/me/rates/${currency}`);
        return data;
    },
};
