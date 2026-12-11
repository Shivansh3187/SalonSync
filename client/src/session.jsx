import React, { createContext, useContext, useEffect, useState } from 'react';
import axios from 'axios';
import { io } from 'socket.io-client';
export const api = axios.create({
  baseURL: '/api/v1',
  withCredentials: true,
  headers: { 'Content-Type': 'application/json' },
});
const Context = createContext(null);
let token = '',
  pending;
function accept(data) {
  token = data?.accessToken || '';
  window.dispatchEvent(new CustomEvent('session', { detail: data || null }));
  return data;
}
function refresh() {
  if (!pending)
    pending = api
      .post('/auth/refresh', {})
      .then((r) => accept(r.data))
      .catch((e) => {
        accept(null);
        throw e;
      })
      .finally(() => {
        pending = null;
      });
  return pending;
}
api.interceptors.request.use((c) => {
  if (token) c.headers.Authorization = 'Bearer ' + token;
  return c;
});
api.interceptors.response.use(
  (r) => r,
  async (e) => {
    const c = e.config;
    if (c && e.response?.status === 401 && !c.retried && !c.url.startsWith('/auth/')) {
      c.retried = true;
      await refresh();
      return api(c);
    }
    throw e;
  },
);
export function Provider({ children }) {
  const [session, setSession] = useState(null),
    [ready, setReady] = useState(false),
    [revision, setRevision] = useState(0),
    [notice, setNotice] = useState('');
  const [dark, setDark] = useState(() => localStorage.getItem('studio-theme') === 'dark');
  useEffect(() => {
    const update = (e) => setSession(e.detail);
    window.addEventListener('session', update);
    refresh()
      .catch(() => {})
      .finally(() => setReady(true));
    return () => window.removeEventListener('session', update);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('studio-theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    if (!session?.accessToken) return;
    if (import.meta.env.VITE_PORTFOLIO === '1') {
      const update = () => {
        if (!document.hidden) setRevision((n) => n + 1);
      };
      const tick = setInterval(update, 30000);
      const renewal = setTimeout(() => refresh().catch(() => {}), 14 * 60000);
      document.addEventListener('visibilitychange', update);
      return () => {
        clearInterval(tick);
        clearTimeout(renewal);
        document.removeEventListener('visibilitychange', update);
      };
    }
    const socket = io({ auth: { token: session.accessToken } });
    let timer;
    const invalidate = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setRevision((n) => n + 1), 180);
    };
    socket.on('changed', invalidate);
    socket.on('connect', invalidate);
    const renew = () => refresh().catch(() => {});
    const renewal = setTimeout(renew, 14 * 60000);
    socket.on('connect_error', (e) => {
      if (e.message === 'Session expired') renew();
    });
    return () => {
      clearTimeout(renewal);
      clearTimeout(timer);
      socket.disconnect();
    };
  }, [session?.accessToken]);
  useEffect(() => {
    if (notice) {
      const t = setTimeout(() => setNotice(''), 4500);
      return () => clearTimeout(t);
    }
  }, [notice]);
  const reload = () => setRevision((n) => n + 1);
  return (
    <Context.Provider
      value={{
        user: session?.user,
        ready,
        accept,
        api,
        revision,
        reload,
        toast: setNotice,
        dark,
        toggle: () => setDark(!dark),
        updateUser: (user) => accept({ ...session, user }),
        logout: async () => {
          await api.post('/auth/logout', {});
          accept(null);
        },
      }}
    >
      {children}
      {notice && (
        <div className="toast" role="status">
          {notice}
          <button aria-label="Dismiss message" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      )}
    </Context.Provider>
  );
}
export const useStudio = () => useContext(Context);
export function useData(url) {
  const { revision } = useStudio(),
    [record, set] = useState({ url: null, data: null, error: '' });
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    api
      .get(url, { signal: controller.signal })
      .then((r) => set({ url, data: r.data, error: '' }))
      .catch((e) => {
        if (!controller.signal.aborted) set({ url, data: null, error: message(e) });
      });
    return () => controller.abort();
  }, [url, revision]);
  return record.url === url ? record : { data: null, error: '' };
}
export const message = (e) => e.response?.data?.error || e.message || 'Please try again.';
export const rupees = (n) =>
  new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 2,
    minimumFractionDigits: 0,
  }).format((n || 0) / 100);
export const time = (s) =>
  new Date(s).toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
  });
export const when = (s) =>
  new Date(s).toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
export const dayKey = (date = new Date()) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(date));
