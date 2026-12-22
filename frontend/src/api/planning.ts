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
    listPlans: async (): Promise<MonthlyPlan[]> => {
        const { data } = await apiClient.get('/planning/plans');
        return data;
    },
    createPlan: async (payload: MonthlyPlanPayload): Promise<MonthlyPlan> => {
        const { data } = await apiClient.post('/planning/plans', payload);
        return data;
    },
    updatePlan: async (planId: number, payload: MonthlyPlanPayload): Promise<MonthlyPlan> => {
        const { data } = await apiClient.put(`/planning/plans/${planId}`, payload);
        return data;
    },
    setPlanActive: async (planId: number, isActive: boolean, startDate?: string): Promise<MonthlyPlan> => {
        const { data } = await apiClient.patch(`/planning/plans/${planId}/active`, {
            is_active: isActive,
            ...(startDate ? { start_date: startDate } : {}),
        });
        return data;
    },
    deletePlan: async (planId: number): Promise<void> => {
        await apiClient.delete(`/planning/plans/${planId}`);
    },
};
