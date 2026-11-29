import client from './client';
import type { NotificationItem } from '../types';

const unwrap = <T,>(payload: T[] | { items?: T[] }): T[] => Array.isArray(payload) ? payload : payload.items || [];

export const notificationApi = {
  getNotifications: async (category?: string) => {
    const res = await client.get<NotificationItem[] | { items?: NotificationItem[] }>('/notifications', {
      params: { ...(category && category !== 'All' ? { category } : {}), page_size: 100 },
    });
    return { ...res, data: unwrap(res.data) };
  },
  markRead: (id: number) => client.patch(`/notifications/${id}/read`, {}),
  markUnread: (id: number) => client.patch(`/notifications/${id}/unread`, {}),
  deleteOne: (id: number) => client.delete(`/notifications/${id}`),
  clearAll: () => client.delete('/notifications'),
  markAllAsRead: () => client.post('/notifications/mark-all-read', {}),
  unreadSummary: () => client.get('/notifications/unread'),
  broadcasts: () => client.get('/notifications/broadcasts'),
};

export default notificationApi;