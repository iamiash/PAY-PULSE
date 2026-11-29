import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { NotificationItem } from '../types';
import { notificationApi } from '../api/notificationApi';
import { useAuth } from './AuthContext';

interface NotificationContextType {
  notifications: NotificationItem[];
  unreadCount: number;
  selectedCategory: string;
  setSelectedCategory: (cat: string) => void;
  refreshNotifications: (category?: string) => void;
  markAsRead: (id: number) => void;
  markAllAsRead: () => void;
  removeNotification: (id: number) => void;
}

const NotificationContext = createContext<NotificationContextType>({
  notifications: [],
  unreadCount: 0,
  selectedCategory: 'All',
  setSelectedCategory: () => {},
  refreshNotifications: () => {},
  markAsRead: () => {},
  markAllAsRead: () => {},
  removeNotification: () => {},
});

export const NotificationProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { token } = useAuth();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [selectedCategory, setSelectedCategory] = useState<string>('All');

  const refreshNotifications = useCallback((cat?: string) => {
    if (!token) return;
    const categoryToFetch = cat !== undefined ? cat : selectedCategory;
    notificationApi.getNotifications(categoryToFetch === 'All' ? undefined : categoryToFetch)
      .then((res) => setNotifications(res.data))
      .catch(() => setNotifications((prev) => prev));
  }, [selectedCategory, token]);

  const markAsRead = (id: number) => {
    notificationApi.markRead(id)
      .then(() => setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))))
      .catch((err) => console.error('Error marking notification read', err));
  };

  const markAllAsRead = () => {
    notificationApi.markAllAsRead()
      .then(() => setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true }))))
      .catch((err) => console.error('Error marking all read', err));
  };

  const removeNotification = (id: number) => {
    setNotifications((prev) => prev.filter((n) => n.id !== id));
    notificationApi.deleteOne(id).catch(() => refreshNotifications());
  };

  // Initial load + realtime push over websocket; 45s poll stays as a fallback.
  useEffect(() => {
    if (!token) { setNotifications([]); return; }
    refreshNotifications();
    const interval = setInterval(refreshNotifications, 45000);
    const base = (import.meta.env.VITE_WS_BASE_URL || '').replace(/\/$/, '');
    let ws: WebSocket | undefined;
    if (base) {
      ws = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          const name = String(payload?.event || payload?.type || payload?.topic || '');
          if (/notification|broadcast|message|alert|subscription|admin/i.test(name)) {
            refreshNotifications();
          }
        } catch { /* malformed WS payload */ }
      };
    }
    return () => { clearInterval(interval); ws?.close(); };
  }, [token, refreshNotifications]);

  const unreadCount = notifications.filter((n) => !n.is_read).length;

  return (
    <NotificationContext.Provider value={{
      notifications,
      unreadCount,
      selectedCategory,
      setSelectedCategory,
      refreshNotifications,
      markAsRead,
      markAllAsRead,
      removeNotification,
    }}>
      {children}
    </NotificationContext.Provider>
  );
};

export const useNotifications = () => useContext(NotificationContext);