import client from './client';
import type { BudgetOut, BudgetCreate, BudgetUpdate } from './types';

export const budgetApi = {
  list: async () => {
    const res = await client.get<BudgetOut[]>('/budgets');
    return res.data;
  },
  create: async (body: BudgetCreate) => (await client.post<BudgetOut>('/budgets', body)).data,
  update: async (id: number, body: BudgetUpdate) => (await client.patch<BudgetOut>(`/budgets/${id}`, body)).data,
  remove: async (id: number) => (await client.delete(`/budgets/${id}`)).data,
};

export default budgetApi;