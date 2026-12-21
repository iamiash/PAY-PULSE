import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Shield, Bell, Save, CheckCircle, RefreshCcw, Loader2, Globe, CreditCard, Mail, Layout, SlidersHorizontal, Send, RotateCcw } from 'lucide-react';
import { adminApi } from '../api/adminApi';
import type { SystemSettingOut } from '../api/types';
import { useToast } from '../context/ToastContext';
import { getApiErrorMessage } from '../utils/apiError';
import type { LucideIcon } from 'lucide-react';

const GROUP_TABS: { id: string; label: string; icon: LucideIcon }[] = [
  { id: 'general', label: 'General', icon: Globe },
  { id: 'security', label: 'Security', icon: Shield },
  { id: 'billing', label: 'Billing', icon: CreditCard },
  { id: 'email', label: 'E-mail', icon: Mail },
  { id: 'ui', label: 'Interface', icon: Layout },
  { id: 'limits', label: 'Limits', icon: SlidersHorizontal },
];

// Backend returns a list of typed settings — index it once and edit by value type.
export const AdminSystemSettingsPage: React.FC = () => {
  const { showToast } = useToast();
  const [items, setItems] = useState<SystemSettingOut[]>([]);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [activeTab, setActiveTab] = useState('general');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [resettingKey, setResettingKey] = useState<string | null>(null);
  const [testingEmail, setTestingEmail] = useState(false);

  const load = useCallback(async () => {
    try {
      const res = await adminApi.getSettings();
      const list: SystemSettingOut[] = Array.isArray(res.data) ? res.data : [];
      setItems(list);
      setDraft(Object.fromEntries(list.map((s) => [s.key, s.value])));
    } catch {
      showToast('Could not load system settings.', 'error');
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => { load(); }, [load]);

  const byKey = useMemo(() => Object.fromEntries(items.map((s) => [s.key, s])), [items]);
  const groups = useMemo(() => {
    const map = new Map<string, SystemSettingOut[]>();
    for (const s of items) if (s.is_editable !== false) {
      const g = GROUP_TABS.some((t) => t.id === s.group) ? s.group : 'general';
      map.set(g, [...(map.get(g) || []), s]);
    }
    return map;
  }, [items]);

  const changed = useMemo(
    () => items.filter((s) => draft[s.key] !== undefined && draft[s.key] !== s.value),
    [items, draft],
  );

  const setVal = (key: string, value: unknown) => setDraft((d) => ({ ...d, [key]: value }));

  const handleSave = async () => {
    if (!changed.length) return;
    setSaving(true);
    try {
      const values = Object.fromEntries(changed.map((s) => [s.key, draft[s.key]]));
      const res = await adminApi.updateSettings({ values });
      const list: SystemSettingOut[] = Array.isArray(res.data) ? res.data : [];
      setItems(list);
      setDraft(Object.fromEntries(list.map((s) => [s.key, s.value])));
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err) || 'Could not save settings.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async (key: string) => {
    setResettingKey(key);
    try {
      await adminApi.resetSetting(key);
      await load();
      showToast(`${byKey[key]?.label || key} reset to default.`);
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err) || 'Reset failed (super-admin only).', 'error');
    } finally {
      setResettingKey(null);
    }
  };

  const handleTestEmail = async () => {
    setTestingEmail(true);
    try {
      const res = await adminApi.testEmail();
      const responseData = res.data;
      const message = typeof responseData === 'object' && responseData !== null &&
        'message' in responseData && typeof responseData.message === 'string'
        ? responseData.message
        : 'Test e-mail sent.';
      showToast(message);
    } catch (err: unknown) {
      showToast(getApiErrorMessage(err) || 'Test e-mail failed.', 'error');
    } finally {
      setTestingEmail(false);
    }
  };

  const renderField = (s: SystemSettingOut) => {
    const value = draft[s.key] ?? s.value;
    const booleanValue = Boolean(value);
    const inputValue = typeof value === 'string' || typeof value === 'number' ? value : '';
    const isOverridden = s.updated_at != null || ('overridden' in s && s.overridden === true);
    const isDirty = draft[s.key] !== undefined && draft[s.key] !== s.value;

    let control: React.ReactNode;
    if (s.value_type === 'bool' || typeof s.value === 'boolean') {
      control = (
        <button
          onClick={() => setVal(s.key, !value)}
          className={`relative w-12 h-6.5 h-7 rounded-full transition border ${booleanValue ? 'bg-[#69DDC9]/90 border-[#69DDC9]' : 'bg-[#0F1118] border-[#4FC1B7]/30'}`}
          aria-pressed={booleanValue}
        >
          <span className={`absolute top-0.5 w-5.5 w-[22px] h-[22px] rounded-full bg-white shadow transition-all ${booleanValue ? 'left-[calc(100%-26px)]' : 'left-0.5'}`} />
        </button>
      );
    } else if (s.value_type === 'int' || typeof s.value === 'number') {
      control = (
        <input
          type="number"
          value={inputValue}
          onChange={(e) => setVal(s.key, e.target.value === '' ? null : Number(e.target.value))}
          className="w-32 bg-[#0F1118] border border-[#4FC1B7]/30 rounded-xl px-3 py-2 text-xs text-white focus:border-[#69DDC9]/70 outline-none"
        />
      );
    } else if (String(s.value ?? '').length > 60) {
      control = (
        <textarea
          value={inputValue}
          onChange={(e) => setVal(s.key, e.target.value)}
          rows={2}
          className="w-full max-w-lg bg-[#0F1118] border border-[#4FC1B7]/30 rounded-xl px-3 py-2 text-xs text-white focus:border-[#69DDC9]/70 outline-none"
        />
      );
    } else {
      control = (
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setVal(s.key, e.target.value)}
          className="w-full max-w-lg bg-[#0F1118] border border-[#4FC1B7]/30 rounded-xl px-3 py-2 text-xs text-white focus:border-[#69DDC9]/70 outline-none"
        />
      );
    }

    return (
      <div key={s.key} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 rounded-2xl border transition ${isDirty ? 'border-[#69DDC9]/50 bg-[#69DDC9]/5' : 'border-white/5 bg-white/[0.02]'}`}>
        <div className="min-w-0 max-w-xl">
          <div className="flex items-center gap-2">
            <p className="text-xs font-bold text-white">{s.label || s.key}</p>
            {isOverridden && <span className="px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-400 text-[9px] font-bold uppercase tracking-wide">modified</span>}
            {isDirty && <span className="px-1.5 py-0.5 rounded bg-[#69DDC9]/20 text-[#69DDC9] text-[9px] font-bold uppercase tracking-wide">unsaved</span>}
          </div>
          {s.description && <p className="text-[11px] text-[#B8B8AC] mt-0.5">{s.description}</p>}
          <p className="text-[10px] text-[#B8B8AC] mt-0.5 font-mono">{s.key}</p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {control}
          {isOverridden && (
            <button
              onClick={() => handleReset(s.key)}
              disabled={resettingKey === s.key}
              title="Reset to default"
              className="p-2 rounded-xl bg-[#0F1118] border border-[#4FC1B7]/30 text-slate-400 hover:text-[#69DDC9] hover:border-[#69DDC9]/60 transition disabled:opacity-50"
            >
              {resettingKey === s.key ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>
      </div>
    );
  };

  const tabRows = groups.get(activeTab) || [];

  return (
    <div className="py-6 px-4 max-w-5xl mx-auto space-y-6 page-transition w-full">
      {/* Title */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#69DDC9] to-[#3EB5A9]">
            Platform System Settings
          </h1>
          <p className="text-xs font-bold text-[#69DDC9] mt-0.5">
            Live platform configuration — every value is read from and written to the backend
          </p>
        </div>
        <div className="flex items-center gap-2">
          {activeTab === 'email' && (
            <button
              onClick={handleTestEmail}
              disabled={testingEmail}
              className="px-4 py-2.5 rounded-xl bg-[#1A1C25] border border-[#4FC1B7]/40 text-[#69DDC9] text-xs font-black flex items-center gap-2 hover:border-[#69DDC9]/70 transition disabled:opacity-60"
            >
              {testingEmail ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />} Test E-mail
            </button>
          )}
          <button
            onClick={load}
            className="p-2.5 rounded-xl bg-[#1A1C25] border border-[#4FC1B7]/40 text-slate-300 hover:text-[#69DDC9] transition"
            title="Reload"
          >
            <RefreshCcw className="w-4 h-4" />
          </button>
          <button
            onClick={handleSave}
            disabled={saving || !changed.length}
            className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-[#8AEADB] to-[#69DDC9] text-[#171E25] text-xs font-black flex items-center gap-2 hover:opacity-90 transition shadow-lg disabled:opacity-50"
          >
            {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            Save Configuration{changed.length ? ` (${changed.length})` : ''}
          </button>
        </div>
      </div>

      {saved && (
        <div className="p-3 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-xs font-bold flex items-center gap-2">
          <CheckCircle className="w-4 h-4" /> System settings persisted successfully.
        </div>
      )}

      {/* Tabs */}
      <div className="flex items-center gap-2 bg-[#141620] p-1.5 rounded-2xl border border-[#4FC1B7]/20 overflow-x-auto">
        {GROUP_TABS.map((tab) => {
          const Icon = tab.icon;
          const count = (groups.get(tab.id) || []).length;
          const dirty = (groups.get(tab.id) || []).filter((s) => draft[s.key] !== undefined && draft[s.key] !== s.value).length;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition whitespace-nowrap ${
                activeTab === tab.id ? 'bg-[#1E293B] text-[#69DDC9]' : 'text-slate-400 hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" /> {tab.label}
              {count > 0 && <span className="text-[10px] text-[#B8B8AC]">({count})</span>}
              {dirty > 0 && <span className="w-1.5 h-1.5 rounded-full bg-[#69DDC9]" />}
            </button>
          );
        })}
      </div>

      {/* Rows */}
      <div className="glass-card-3d rounded-3xl p-4 md:p-5 border border-white/5 space-y-2.5">
        {loading ? (
          <div className="py-16 text-center text-[#B8B8AC]"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>
        ) : tabRows.length === 0 ? (
          <div className="py-16 text-center text-[#B8B8AC] text-sm">No editable settings in this group.</div>
        ) : (
          tabRows.map(renderField)
        )}
      </div>

      {/* Danger zone — platform-wide maintenance shortcut */}
      <div className="glass-card-3d rounded-3xl p-5 border border-red-500/20">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-bold text-white flex items-center gap-2"><Bell className="w-4 h-4 text-red-400" /> Maintenance mode</p>
            <p className="text-[11px] text-[#B8B8AC] mt-0.5">
              {String(byKey['platform.maintenance_mode']?.value) === 'true' || byKey['platform.maintenance_mode']?.value === true
                ? <span className="text-red-400 font-semibold">ACTIVE — members see the maintenance page.</span>
                : 'Currently off. Toggle from the General tab when needed.'}
            </p>
          </div>
          {byKey['platform.maintenance_mode'] && (
            <button
              onClick={() => {
                const s = byKey['platform.maintenance_mode'];
                setVal(s.key, !(draft[s.key] ?? s.value));
                setActiveTab('general');
              }}
              className="px-4 py-2 rounded-xl bg-red-500/10 border border-red-500/40 text-red-400 text-xs font-bold hover:bg-red-500/20 transition"
            >
              Toggle mode in General tab
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminSystemSettingsPage;