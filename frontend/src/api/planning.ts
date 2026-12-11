import { apiClient } from './client';
import type { MonthlyPlan, MonthlyPlanPayload } from '../types';

export const planningApi = {
    getPlan: async (): Promise<MonthlyPlan> => {
        const { data } = await apiClient.get('/planning/plan');
        return data;
    },
    savePlan: async (payload: MonthlyPlanPayload): Promise<MonthlyPlan> => {
        const { data } = await apiClient.put('/planning/plan', payload);
        return data;
    },
};
