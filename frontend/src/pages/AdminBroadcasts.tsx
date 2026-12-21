import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Megaphone, Send, Clock, Trash2, Users, Eye, Loader2, X, Pin, Info, CheckCircle, AlertTriangle, AlertCircle } from 'lucide-react';
import { adminApi } from '../api/adminApi';
import type { BroadcastCreate, BroadcastOut } from '../api/types';
import { ConfirmModal } from '../components/common/ConfirmModal';
import { Skeleton } from '../components/common/Skeleton';
import { useToast } from '../context/ToastContext';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';
import { BROADCAST_AUDIENCES, BROADCAST_SEVERITIES } from '../constants/backend';
import { getApiErrorMessage } from '../utils/apiError';
import type { LucideIcon } from 'lucide-react';

const severityStyle: Record<string, { label: string; classes: string; icon: LucideIcon }> = {
  info: { label: 'Info', classes: 'bg-teal-500/15 text-teal-300', icon: Info },
  success: { label: 'Success', classes: 'bg-emerald-500/15 text-emerald-300', icon: CheckCircle },
  warning: { label: 'Warning', classes: 'bg-amber-500/15 text-amber-300', icon: AlertTriangle },
  danger: { label: 'Critical', classes: 'bg-red-500/15 text-red-300', icon: AlertCircle },
};

const emptyForm = {
  title: '',
  message: '',
  audience: 'all',
  severity: 'info',
  action_url: '',
  send_email: false,
  is_pinned: false,
  scheduled_for: '',
};

export const AdminBroadcasts: React.FC = () => {
  const { showToast } = useToast();
  const [list, setList] = useState<BroadcastOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ ...emptyForm });
  const [audienceCount, setAudienceCount] = useState<number | null>(null);
  const [sending, setSending] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [withdrawTarget, setWithdrawTarget] = useState<BroadcastOut | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getBroadcasts();
      setList(Array.isArray(res.data) ? res.data : []);
    } catch {
      showToast('Could not load broadcasts.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);
  useRealtimeRefresh(load, /broadcast|notification/i);

  // Live recipient estimate while composing.
  useEffect(() => {
    let alive = true;
    adminApi.audienceCount(form.audience)
      .then((res) => {
        const data = res.data;
        const count = typeof data === 'object' && data !== null && 'count' in data ? Number(data.count) : 0;
        if (alive) setAudienceCount(count);
      })
      .catch(() => alive && setAudienceCount(null));
    return () => { alive = false; };
  }, [form.audience]);

  const valid = form.title.trim().length >= 3 && form.message.trim().length >= 10;

  const submit = async () => {
    setSending(true);
    try {
      const body: BroadcastCreate = {
        title: form.title.trim(),
        message: form.message.trim(),
        audience: form.audience,
        severity: form.severity,
        action_url: form.action_url.trim() || null,
        send_email: form.send_email,
        is_pinned: form.is_pinned,
        scheduled_for: form.scheduled_for ? new Date(form.scheduled_for).toISOString() : null,
      };
      await adminApi.createBroadcast(body);
      showToast(form.scheduled_for ? 'Broadcast scheduled.' : 'Broadcast sent.');
      setForm({ ...emptyForm });
      await load();
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err) || 'Could not send broadcast.', 'error');
    } finally {
      setSending(false);
      setConfirmSend(false);
    }
  };

  const withdraw = async () => {
    if (!withdrawTarget) return;
    try {
      await adminApi.deleteBroadcast(withdrawTarget.id);
      showToast('Broadcast withdrawn — recipients no longer see it.');
      await load();
    } catch {
      showToast('Could not withdraw broadcast.', 'error');
    } finally {
      setWithdrawTarget(null);
    }
  };

  const scheduled = useMemo(() => list.filter((b) => b.scheduled_for && !b.sent_at), [list]);
  const history = useMemo(() => list.filter((b) => !b.scheduled_for || b.sent_at), [list]);

  return (
    <div className="py-6 px-4 max-w-6xl mx-auto space-y-6 page-transition w-full">
      <div>
        <h1 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#69DDC9] to-[#3EB5A9]">
          Broadcasts
        </h1>
        <p className="text-xs font-bold text-[#69DDC9] mt-0.5">
          Reach every member directly — in-app bell plus optional e-mail
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        {/* Composer */}
        <div className="glass-card-3d rounded-3xl p-5 border border-white/10 text-white self-start">
          <h2 className="text-sm font-bold flex items-center gap-2"><Megaphone className="w-4 h-4 text-[#69DDC9]" /> New broadcast</h2>
          <div className="space-y-3.5 mt-4">
            <div>
              <label className="text-xs text-slate-400">Title</label>
              <input
                value={form.title}
                onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
                placeholder="Scheduled maintenance this Sunday"
                className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Message</label>
              <textarea
                value={form.message}
                onChange={(e) => setForm((f) => ({ ...f, message: e.target.value }))}
                rows={4}
                placeholder="Details your members should know…"
                className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none resize-y"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-400">Audience</label>
                <select
                  value={form.audience}
                  onChange={(e) => setForm((f) => ({ ...f, audience: e.target.value }))}
                  className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none"
                >
                  {BROADCAST_AUDIENCES.map((a) => <option key={a} value={a} className="bg-[#171E25]">{a[0].toUpperCase() + a.slice(1)}</option>)}
                </select>
                {audienceCount !== null && (
                  <p className="mt-1 text-[11px] text-[#B8B8AC] flex items-center gap-1"><Users className="w-3 h-3" /> {audienceCount} recipient{audienceCount === 1 ? '' : 's'}</p>
                )}
              </div>
              <div>
                <label className="text-xs text-slate-400">Severity</label>
                <select
                  value={form.severity}
                  onChange={(e) => setForm((f) => ({ ...f, severity: e.target.value }))}
                  className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none"
                >
                  {BROADCAST_SEVERITIES.map((s) => <option key={s} value={s} className="bg-[#171E25]">{severityStyle[s]?.label || s}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="text-xs text-slate-400">Action link (optional)</label>
              <input
                value={form.action_url}
                onChange={(e) => setForm((f) => ({ ...f, action_url: e.target.value }))}
                placeholder="/reports or https://status.paypulse.app"
                className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none"
              />
            </div>
            <div>
              <label className="text-xs text-slate-400">Schedule for later (optional)</label>
              <input
                type="datetime-local"
                value={form.scheduled_for}
                onChange={(e) => setForm((f) => ({ ...f, scheduled_for: e.target.value }))}
                className="mt-1 w-full rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 px-3 py-2.5 text-sm text-white focus:border-[#69DDC9]/70 outline-none [color-scheme:dark]"
              />
              <p className="mt-1 text-[11px] text-[#B8B8AC] flex items-center gap-1"><Clock className="w-3 h-3" /> Leave empty to send immediately.</p>
            </div>
            <div className="flex items-center gap-5 pt-1">
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={form.send_email} onChange={(e) => setForm((f) => ({ ...f, send_email: e.target.checked }))} className="accent-[#69DDC9]" />
                Also send e-mail
              </label>
              <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                <input type="checkbox" checked={form.is_pinned} onChange={(e) => setForm((f) => ({ ...f, is_pinned: e.target.checked }))} className="accent-[#69DDC9]" />
                <Pin className="w-3 h-3" /> Pin
              </label>
            </div>
            <button
              onClick={() => valid && setConfirmSend(true)}
              disabled={!valid || sending}
              className="w-full px-4 py-3 rounded-xl bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] text-[#171E25] text-sm font-black flex items-center justify-center gap-2 hover:opacity-90 transition disabled:opacity-50"
            >
              {sending ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              {form.scheduled_for ? 'Schedule broadcast' : `Send now${audienceCount !== null ? ` to ${audienceCount} user${audienceCount === 1 ? '' : 's'}` : ''}`}
            </button>
          </div>
        </div>

        {/* History */}
        <div className="space-y-4">
          {scheduled.length > 0 && (
            <div className="glass-card-3d rounded-3xl p-5 border border-[#69DDC9]/30 text-white">
              <h2 className="text-sm font-bold flex items-center gap-2"><Clock className="w-4 h-4 text-[#69DDC9]" /> Scheduled ({scheduled.length})</h2>
              <div className="space-y-2.5 mt-3">
                {scheduled.map((b) => (
                  <div key={b.id} className="flex items-start justify-between gap-3 rounded-2xl bg-white/[0.03] border border-white/5 px-4 py-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold truncate">{b.title}</p>
                      <p className="text-[11px] text-[#B8B8AC] mt-0.5">Sends {new Date(b.scheduled_for!).toLocaleString()} · audience: {b.audience}</p>
                    </div>
                    <button onClick={() => setWithdrawTarget(b)} className="p-1.5 rounded-lg text-[#B8B8AC] hover:text-red-400 transition" title="Cancel scheduled broadcast">
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="glass-card-3d rounded-3xl p-5 border border-white/10 text-white">
            <h2 className="text-sm font-bold">Sent ({history.length})</h2>
            {loading ? (
              <div className="space-y-3 mt-4">{[...Array(3)].map((_, i) => <Skeleton key={i} className="h-20" />)}</div>
            ) : history.length === 0 ? (
              <p className="text-xs text-[#B8B8AC] mt-4">No broadcasts sent yet.</p>
            ) : (
              <div className="space-y-2.5 mt-4">
                {history.map((b) => {
                  const sev = severityStyle[b.severity] || severityStyle.info;
                  const SevIcon = sev.icon;
                  const readPct = b.recipient_count ? Math.round(((b.read_count || 0) / b.recipient_count) * 100) : 0;
                  return (
                    <div key={b.id} className="rounded-2xl bg-white/[0.03] border border-white/5 px-4 py-3.5">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold ${sev.classes}`}><SevIcon className="w-3 h-3" />{sev.label}</span>
                            {b.is_pinned && <Pin className="w-3 h-3 text-[#69DDC9]" />}
                            <span className="text-[10px] text-[#B8B8AC]">{b.audience}</span>
                          </div>
                          <p className="text-sm font-semibold mt-1.5 truncate">{b.title}</p>
                          <p className="text-xs text-slate-400 mt-0.5 line-clamp-2">{b.message}</p>
                        </div>
                        <button onClick={() => setWithdrawTarget(b)} className="p-1.5 rounded-lg text-[#B8B8AC] hover:text-red-400 transition shrink-0" title="Withdraw broadcast">
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2.5 text-[11px] text-[#B8B8AC]">
                        <span className="flex items-center gap-1"><Users className="w-3 h-3" /> {b.recipient_count ?? 0} reached</span>
                        <span className="flex items-center gap-1"><Eye className="w-3 h-3" /> {b.read_count ?? 0} read ({readPct}%)</span>
                        <span>{b.sent_at ? `Sent ${new Date(b.sent_at).toLocaleString()}` : `Created ${new Date(b.created_at).toLocaleString()}`}</span>
                        {b.created_by_name && <span>by {b.created_by_name}</span>}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      <ConfirmModal
        isOpen={confirmSend}
        title={form.scheduled_for ? 'Schedule broadcast' : 'Send broadcast'}
        message={form.scheduled_for
          ? `Schedule "${form.title.trim()}" for ${new Date(form.scheduled_for).toLocaleString()}?`
          : `Send "${form.title.trim()}" to ${audienceCount ?? ''} ${form.audience} user(s)? This creates an in-app notification${form.send_email ? ' and an e-mail' : ''} for every recipient.`}
        confirmText={form.scheduled_for ? 'Schedule' : 'Send now'}
        onConfirm={submit}
        onCancel={() => setConfirmSend(false)}
      />
      <ConfirmModal
        isOpen={!!withdrawTarget}
        title="Withdraw broadcast"
        message={`Withdraw "${withdrawTarget?.title}"? It will be removed from every recipient's notification list.`}
        confirmText="Withdraw"
        onConfirm={withdraw}
        onCancel={() => setWithdrawTarget(null)}
      />
    </div>
  );
};

export default AdminBroadcasts;