import { useCallback, useEffect, useState } from 'react';
import client from '../api/client';
import { getApiErrorMessage } from '../api/errors';
import {
  ShieldCheck,
  Server,
  Mail,
  Database,
  HardDrive,
  Clock,
  AlertTriangle,
  RefreshCw,
  Wifi,
  Activity,
} from 'lucide-react';

interface JobInfo {
  id: string;
  description: string;
  next_run: string | null;
  last_run: string | null;
}

interface SystemHealth {
  status: string;
  version: string;
  environment: string;
  uptime_seconds: number;
  database: {
    kind: string;
    latency_ms: number;
    size_bytes: number | null;
    tables: Record<string, number>;
  };
  scheduler: {
    running: boolean;
    enabled: boolean;
    timezone: string;
    jobs: JobInfo[];
  };
  websocket: {
    connected_users: number;
    connections: number;
    admin_connections: number;
    events_delivered: number;
  };
  email: {
    configured: boolean;
    mode: string;
    enabled: boolean;
  };
  storage: {
    upload_dir: string;
    free_gb: number;
    total_gb: number;
  };
  errors_last_hour: number;
  checked_at: string;
}

interface OutboxItem {
  to: string;
  subject: string;
  at: string;
  failed: boolean;
  file: string;
}

const fmtUptime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d > 0) return `${d}d ${h}h ${m}m`;
  if (h > 0) return `${h}h ${m}m ${sec}s`;
  if (m > 0) return `${m}m ${sec}s`;
  return `${sec}s`;
};

const fmtStamp = (value: string): string => {
  if (!value) return 'n/a';
  // compact outbox stamps look like 20260212T075921938Z
  if (/^\d{8}T\d{6}/.test(value)) {
    return `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)} ${value.slice(9, 11)}:${value.slice(11, 13)}:${value.slice(13, 15)}`;
  }
  try {
    const d = new Date(value);
    return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
  } catch {
    return value;
  }
};

const fmtSize = (bytes: number | null): string => {
  if (bytes === null || bytes === undefined) return 'n/a';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
};

const card = 'rounded-2xl bg-[#15171F] border border-[#4FC1B7]/20 p-5';
const statValue = 'text-2xl font-black text-[#F1F5F9] tracking-tight';
const label = 'text-[10px] uppercase tracking-[0.14em] font-bold text-[#8A8F9E]';


function unwrapApiEnvelopes(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(unwrapApiEnvelopes);
  }

  if (value !== null && typeof value === 'object') {
    const object = value as Record<string, unknown>;
    if ('result' in object && ('ok' in object || 'at' in object)) {
      return unwrapApiEnvelopes(object.result);
    }
    return Object.fromEntries(
      Object.entries(object).map(([key, child]) => [key, unwrapApiEnvelopes(child)])
    );
  }

  return value;
}

export const AdminSystemHealth = () => {
  const [health, setHealth] = useState<SystemHealth | null>(null);
  const [outbox, setOutbox] = useState<OutboxItem[]>([]);
  const [viewer, setViewer] = useState<{ name: string; html: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [healthResponse, outboxResponse] = await Promise.all([
        client.get('/admin/health'),
        client.get('/admin/system/outbox', { params: { limit: 30 } }),
      ]);

      const healthPayload = unwrapApiEnvelopes(healthResponse.data);
      const outboxPayload = unwrapApiEnvelopes(outboxResponse.data) as { items?: OutboxItem[] };

      setHealth(healthPayload as SystemHealth);
      setOutbox(outboxPayload.items ?? []);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const refresh = () => {
    setRefreshing(true);
    void load();
  };

  const openItem = async (name: string) => {
    try {
      const res = await client.get(`/admin/system/outbox/${encodeURIComponent(name)}`);
      const payload = unwrapApiEnvelopes(res.data) as { name: string; html: string };
      setViewer({ name: payload.name, html: payload.html });
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  };

  if (loading && !health) {
    return (
      <div className="min-h-screen bg-[#0E121E] flex items-center justify-center">
        <p className="text-sm font-bold text-[#B8B8AC]">Loading system health...</p>
      </div>
    );
  }

  const db = health?.database;
  const sch = health?.scheduler;
  const ws = health?.websocket;
  const em = health?.email;
  const st = health?.storage;
  const ok = health?.status === 'ok';
  const usedPct =
    st && st.total_gb > 0 ? Math.min(100, Math.max(0, ((st.total_gb - st.free_gb) / st.total_gb) * 100)) : 0;

  return (
    <div className="min-h-screen bg-[#0E121E] pb-16">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-8">
        {/* header */}
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div className="flex items-center gap-3">
            <div className="h-11 w-11 rounded-xl bg-gradient-to-b from-[#69DDC9] to-[#2FA79B] flex items-center justify-center shadow-[0_4px_14px_rgba(105,221,201,0.3)]">
              <ShieldCheck className="h-5 w-5 text-[#FFFFFF]" />
            </div>
            <div>
              <h1 className="text-2xl font-black text-[#F1F5F9] tracking-tight">System Health</h1>
              <p className="text-xs font-semibold text-[#8A8F9E]">
                {health ? `${health.environment} - v${health.version} - checked ${fmtStamp(health.checked_at)}` : 'Operational view of the platform'}
              </p>
            </div>
          </div>
          <button
            onClick={refresh}
            disabled={refreshing}
            className="btn-3d-jupiter-sm px-4 py-2 rounded-xl text-xs flex items-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>

        {error && (
          <div className="mb-6 rounded-xl border border-[#7FE7D9]/40 bg-[#2A1A18] px-4 py-3 text-sm font-bold text-[#7FE7D9]">
            {error}
          </div>
        )}

        {/* status strip */}
        {health && (
          <div
            className={`mb-6 rounded-2xl border px-5 py-4 flex flex-wrap items-center gap-3 ${
              ok ? 'border-[#69DDC9]/35 bg-[#1A1710]' : 'border-[#7FE7D9]/45 bg-[#2A1A18]'
            }`}
          >
            {ok ? (
              <ShieldCheck className="h-5 w-5 text-[#69DDC9] shrink-0" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-[#7FE7D9] shrink-0" />
            )}
            <span className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">
              {ok ? 'All systems operational' : `Status: ${health.status}`}
            </span>
            <span className="text-xs font-bold text-[#B8B8AC]">
              Uptime {fmtUptime(health.uptime_seconds)}
            </span>
            <span className="text-xs font-bold text-[#B8B8AC]">
              {health.errors_last_hour} failure{health.errors_last_hour === 1 ? '' : 's'} in the last hour
            </span>
          </div>
        )}

        {/* e-mail delivery banner */}
        {em && (
          <div
            className={`mb-6 rounded-2xl border px-5 py-4 ${
              em.configured ? 'border-[#69DDC9]/30 bg-[#15171F]' : 'border-[#69DDC9]/50 bg-[#1F1A10]'
            }`}
          >
            <div className="flex items-start gap-3">
              <Mail className={`h-5 w-5 mt-0.5 shrink-0 ${em.configured ? 'text-[#69DDC9]' : 'text-[#8AEADB]'}`} />
              <div className="min-w-0">
                <p className="text-sm font-black text-[#F1F5F9]">
                  {em.configured ? `E-mail delivery: live SMTP (${em.mode})` : 'E-mail delivery: outbox mode (SMTP not configured)'}
                  {!em.enabled && ' - sending is disabled in settings'}
                </p>
                {!em.configured && (
                  <p className="text-xs font-semibold text-[#B8B8AC] mt-1">
                    E-mails are captured to disk instead of being sent. Add SMTP_HOST / SMTP_USERNAME / SMTP_PASSWORD to
                    backend/.env and run docker compose up -d to deliver to real inboxes. Captured e-mails appear in the
                    outbox below.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* stat cards */}
        {health && db && ws && (
          <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-6 gap-4 mb-6">
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>Status</span>
                <ShieldCheck className="h-4 w-4 text-[#69DDC9]" />
              </div>
              <p className={statValue}>{health.status}</p>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>Uptime</span>
                <Clock className="h-4 w-4 text-[#4FC1B7]" />
              </div>
              <p className={statValue}>{fmtUptime(health.uptime_seconds)}</p>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>DB latency</span>
                <Server className="h-4 w-4 text-[#4FC1B7]" />
              </div>
              <p className={statValue}>{db.latency_ms} ms</p>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>Failures 1h</span>
                <AlertTriangle className={`h-4 w-4 ${health.errors_last_hour > 0 ? 'text-[#7FE7D9]' : 'text-[#4FC1B7]'}`} />
              </div>
              <p className={`${statValue} ${health.errors_last_hour > 0 ? 'text-[#7FE7D9]' : ''}`}>
                {health.errors_last_hour}
              </p>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>Users online</span>
                <Wifi className="h-4 w-4 text-[#4FC1B7]" />
              </div>
              <p className={statValue}>{ws.connected_users}</p>
            </div>
            <div className={card}>
              <div className="flex items-center justify-between mb-2">
                <span className={label}>Events sent</span>
                <Activity className="h-4 w-4 text-[#4FC1B7]" />
              </div>
              <p className={statValue}>{ws.events_delivered}</p>
            </div>
          </div>
        )}

        {/* database + storage */}
        {health && db && st && (
          <div className="grid lg:grid-cols-2 gap-4 mb-6">
            <div className={card}>
              <div className="flex items-center gap-2 mb-4">
                <Database className="h-4 w-4 text-[#69DDC9]" />
                <h2 className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">Database</h2>
              </div>
              <div className="flex flex-wrap gap-3 mb-4 text-xs font-bold">
                <span className="px-3 py-1 rounded-lg bg-[#0E121E] border border-[#4FC1B7]/20 text-[#B8B8AC]">
                  {db.kind}
                </span>
                <span className="px-3 py-1 rounded-lg bg-[#0E121E] border border-[#4FC1B7]/20 text-[#B8B8AC]">
                  {db.latency_ms} ms
                </span>
                <span className="px-3 py-1 rounded-lg bg-[#0E121E] border border-[#4FC1B7]/20 text-[#B8B8AC]">
                  {fmtSize(db.size_bytes)}
                </span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {Object.entries(db.tables).map(([name, count]) => (
                  <div
                    key={name}
                    className="flex items-center justify-between rounded-lg bg-[#0E121E] border border-[#4FC1B7]/15 px-3 py-2"
                  >
                    <span className="text-[11px] font-bold text-[#8A8F9E]">{name}</span>
                    <span className="text-xs font-black text-[#69DDC9]">{count}</span>
                  </div>
                ))}
              </div>
            </div>

            <div className={card}>
              <div className="flex items-center gap-2 mb-4">
                <HardDrive className="h-4 w-4 text-[#69DDC9]" />
                <h2 className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">Storage</h2>
              </div>
              <div className="grid grid-cols-2 gap-3 mb-4">
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Free</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{st.free_gb} GB</p>
                </div>
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Total</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{st.total_gb} GB</p>
                </div>
              </div>
              <div className="h-2.5 rounded-full bg-[#0E121E] border border-[#4FC1B7]/15 overflow-hidden mb-3">
                <div
                  className="h-full bg-gradient-to-r from-[#69DDC9] to-[#2FA79B]"
                  style={{ width: `${usedPct.toFixed(1)}%` }}
                />
              </div>
              <p className="text-[11px] font-bold text-[#8A8F9E] truncate" title={st.upload_dir}>
                Uploads: {st.upload_dir}
              </p>
            </div>
          </div>
        )}

        {/* scheduler + realtime */}
        {health && sch && ws && (
          <div className="grid lg:grid-cols-2 gap-4 mb-6">
            <div className={card}>
              <div className="flex items-center gap-2 mb-4">
                <Clock className="h-4 w-4 text-[#69DDC9]" />
                <h2 className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">Scheduler</h2>
                <span
                  className={`ml-auto text-[10px] font-black uppercase tracking-wider px-2.5 py-1 rounded-lg border ${
                    sch.running
                      ? 'border-[#69DDC9]/50 text-[#69DDC9] bg-[#1F1A10]'
                      : 'border-[#8A8F9E]/40 text-[#8A8F9E] bg-[#0E121E]'
                  }`}
                >
                  {sch.running ? 'running' : 'stopped'}
                </span>
              </div>
              <p className="text-xs font-bold text-[#8A8F9E] mb-3">
                {sch.enabled ? 'Enabled' : 'Disabled'} - timezone {sch.timezone}
              </p>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {sch.jobs.map((job) => (
                  <div key={job.id} className="rounded-lg bg-[#0E121E] border border-[#4FC1B7]/15 px-3 py-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-black text-[#69DDC9]">{job.id}</span>
                      <span className="text-[10px] font-bold text-[#8A8F9E]">
                        last: {job.last_run ? fmtStamp(job.last_run) : 'never'}
                      </span>
                    </div>
                    <p className="text-[11px] font-semibold text-[#B8B8AC] mt-0.5">{job.description}</p>
                    <p className="text-[10px] font-bold text-[#8A8F9E] mt-0.5">
                      next: {job.next_run ? fmtStamp(job.next_run) : 'n/a'}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            <div className={card}>
              <div className="flex items-center gap-2 mb-4">
                <Wifi className="h-4 w-4 text-[#69DDC9]" />
                <h2 className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">Realtime channel</h2>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Users online</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{ws.connected_users}</p>
                </div>
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Connections</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{ws.connections}</p>
                </div>
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Admin sockets</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{ws.admin_connections}</p>
                </div>
                <div className="rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 p-3">
                  <p className={label}>Events delivered</p>
                  <p className="text-xl font-black text-[#F1F5F9]">{ws.events_delivered}</p>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* outbox */}
        <div className={card}>
          <div className="flex items-center gap-2 mb-1">
            <Mail className="h-4 w-4 text-[#69DDC9]" />
            <h2 className="text-sm font-black text-[#F1F5F9] uppercase tracking-wider">E-mail Outbox</h2>
            <span className="text-[10px] font-black text-[#FFFFFF] bg-[#69DDC9] px-2 py-0.5 rounded-lg">
              {outbox.length}
            </span>
          </div>
          <p className="text-xs font-semibold text-[#8A8F9E] mb-4">
            E-mails captured on disk (outbox mode) or kept as a delivery fallback.
          </p>

          {outbox.length === 0 ? (
            <p className="text-sm font-bold text-[#B8B8AC] py-6 text-center">
              No e-mails captured yet - they will appear here after registration or password resets.
            </p>
          ) : (
            <div className="space-y-2">
              {outbox.map((item) => (
                <div
                  key={item.file}
                  className="flex flex-wrap items-center gap-3 rounded-xl bg-[#0E121E] border border-[#4FC1B7]/15 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-black text-[#F1F5F9] truncate">{item.subject || '(no subject)'}</p>
                    <p className="text-[11px] font-bold text-[#8A8F9E] truncate">
                      to {item.to} - {fmtStamp(item.at)}
                    </p>
                  </div>
                  {item.failed && (
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#7FE7D9] border border-[#7FE7D9]/40 px-2 py-1 rounded-lg">
                      failed
                    </span>
                  )}
                  <button
                    onClick={() => void openItem(item.file)}
                    className="px-4 py-1.5 rounded-xl text-xs font-black border border-[#69DDC9] text-[#69DDC9] hover:bg-[#69DDC9]/10 transition"
                  >
                    View
                  </button>
                </div>
              ))}
            </div>
          )}

          {viewer && (
            <div className="mt-5 rounded-xl border border-[#4FC1B7]/25 overflow-hidden">
              <div className="flex items-center justify-between px-4 py-2.5 bg-[#0E121E] border-b border-[#4FC1B7]/20">
                <p className="text-xs font-black text-[#F1F5F9] truncate">{viewer.name}</p>
                <button
                  onClick={() => setViewer(null)}
                  className="text-[11px] font-black text-[#8A8F9E] hover:text-[#69DDC9] transition"
                >
                  Close
                </button>
              </div>
              <iframe
                title={`Outbox preview: ${viewer.name}`}
                srcDoc={viewer.html}
                sandbox=""
                className="w-full h-[460px] bg-white"
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminSystemHealth;
