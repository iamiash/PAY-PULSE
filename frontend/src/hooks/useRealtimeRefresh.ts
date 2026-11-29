import { useEffect, useRef } from 'react';
import { useAuth } from '../context/AuthContext';

export const useRealtimeRefresh = (callback: () => void | Promise<void>, pattern: RegExp = /subscription|wallet|notification|broadcast|budget|admin|security|audit/i) => {
  const { token } = useAuth();
  const cb = useRef(callback);
  cb.current = callback;
  useEffect(() => {
    if (!token) return;
    const base = (import.meta.env.VITE_WS_BASE_URL || '').replace(/\/$/, '');
    if (!base) return;
    const ws = new WebSocket(`${base}/ws?token=${encodeURIComponent(token)}`);
    ws.onmessage = (event) => {
      try { const payload = JSON.parse(event.data); const name = String(payload?.event || payload?.type || payload?.topic || ''); if (pattern.test(name)) cb.current(); } catch { /* ignore malformed WS payload */ }
    };
    return () => ws.close();
  }, [token, pattern]);
};

export default useRealtimeRefresh;