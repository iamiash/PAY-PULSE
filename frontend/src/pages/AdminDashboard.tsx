import React, { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Users,
  UserCheck,
  UserMinus,
  UserX,
  ShieldAlert,
  UserPlus,
  CreditCard,
  AlertTriangle,
  RefreshCw,
  TrendingUp,
  Activity,
} from 'lucide-react';
import { adminApi } from '../api/adminApi';
import { AdminMetricCard } from '../components/admin/AdminMetricCard';
import { AdminDashboardMetrics, AdminDashboardCharts, AdminUserListItem } from '../types';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';

const countStatus = (users: AdminUserListItem[], status: string) =>
  users.filter((u) => String(u.account_status || '').toUpperCase() === status).length;

export const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const [metrics, setMetrics] = useState<AdminDashboardMetrics | null>(null);
  const [charts, setCharts] = useState<AdminDashboardCharts | null>(null);
  const [users, setUsers] = useState<AdminUserListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [userGrowthTimeframe, setUserGrowthTimeframe] = useState<'daily' | 'weekly' | 'monthly'>('monthly');

  const dynamicMetrics = useMemo<AdminDashboardMetrics | null>(() => {
    if (!metrics) return null;

    const totalUsers = users.length || metrics.total_users || 0;
    const activeUsers = countStatus(users, 'ACTIVE');
    const suspendedUsers = countStatus(users, 'SUSPENDED');
    const bannedUsers = countStatus(users, 'BANNED');
    const pendingUsers = users.filter((u) => ['PENDING', 'PENDING_VERIFICATION'].includes(String(u.account_status || '').toUpperCase())).length;
    const inactiveUsers = users.filter((u) => {
      const status = String(u.account_status || '').toUpperCase();
      return ['INACTIVE', 'DEACTIVATED'].includes(status);
    }).length;

    return {
      ...metrics,
      total_users: totalUsers,
      active_users: users.length ? activeUsers : metrics.active_users,
      inactive_users: users.length ? inactiveUsers : metrics.inactive_users,
      suspended_users: users.length ? suspendedUsers : metrics.suspended_users,
      banned_users: users.length ? bannedUsers : metrics.banned_users,
      new_users: users.length ? pendingUsers : metrics.new_users,
    };
  }, [metrics, users]);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const [resMetrics, resCharts, resUsers] = await Promise.all([
        adminApi.getMetrics(),
        adminApi.getCharts(),
        adminApi.getUsers({ page: 1 }),
      ]);

      setMetrics(resMetrics.data);
      setCharts(resCharts.data);
      setUsers(resUsers.data || []);
    } catch (err) {
      console.error('Failed to fetch admin dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboardData();
  }, []);
  useRealtimeRefresh(fetchDashboardData, /admin|security|subscription|user|broadcast/i);

  const growthPoints = charts?.user_growth?.[userGrowthTimeframe] || [];
  const maxGrowthValue = Math.max(...growthPoints.map((p) => Number(p.value || 0)), 1);

  return (
    <div className="py-5 px-4 max-w-7xl mx-auto space-y-5 page-transition w-full">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl md:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#FECB6E] to-[#38BDF8]">
            Platform Command Center
          </h1>
          <p className="text-xs font-bold text-[#B8B8AC] mt-1">
            Dynamic user-account counts, Advanced Subscription Management Intelligence, and security supervision
          </p>
        </div>
        <button
          onClick={fetchDashboardData}
          className="px-4 py-2 rounded-xl bg-[#2A2D3E] border border-[#FECB6E]/40 text-[#FECB6E] text-xs font-bold flex items-center gap-2 hover:bg-[#32364a] transition self-start md:self-auto shadow-md cursor-pointer"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh Metrics
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div onClick={() => navigate('/admin/users?status=ALL')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Total Users" value={dynamicMetrics?.total_users ?? '—'} subtext="All non-deleted accounts" icon={Users} badgeText="ALL" colorScheme="gold" />
        </div>
        <div onClick={() => navigate('/admin/users?status=ACTIVE')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Active Users" value={dynamicMetrics?.active_users ?? '—'} subtext="Account status is ACTIVE" icon={UserCheck} badgeText="ACTIVE" colorScheme="emerald" />
        </div>
        <div onClick={() => navigate('/admin/users?status=INACTIVE')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Inactive Users" value={dynamicMetrics?.inactive_users ?? '—'} subtext="Inactive or deactivated" icon={UserMinus} badgeText="IDLE" colorScheme="cyan" />
        </div>
        <div onClick={() => navigate('/admin/users?status=SUSPENDED')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Suspended Users" value={dynamicMetrics?.suspended_users ?? '—'} subtext="Temporary restriction" icon={AlertTriangle} badgeText="RESTRICTED" colorScheme="amber" />
        </div>
        <div onClick={() => navigate('/admin/users?status=BANNED')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Banned Users" value={dynamicMetrics?.banned_users ?? '—'} subtext="Permanently blocked" icon={UserX} badgeText="BLOCKED" colorScheme="rose" />
        </div>
        <div onClick={() => navigate('/admin/users?status=PENDING')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Pending Users" value={dynamicMetrics?.new_users ?? '—'} subtext="Awaiting verification/pending" icon={UserPlus} badgeText="PENDING" colorScheme="indigo" />
        </div>
        <div onClick={() => navigate('/admin/subscriptions?status=Active')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Active Subscriptions" value={dynamicMetrics?.active_subscriptions ?? '—'} subtext="Tracked platform subscriptions" icon={CreditCard} badgeText="MONITORED" colorScheme="emerald" />
        </div>
        <div onClick={() => navigate('/admin/security')} className="cursor-pointer transition-transform hover:scale-[1.02]">
          <AdminMetricCard title="Security Alerts" value={dynamicMetrics?.security_alerts ?? '—'} subtext="Unresolved security events" icon={ShieldAlert} badgeText="SECURITY" colorScheme="rose" />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-4 shadow-xl">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border-b border-[#CBA378]/20 pb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-5 h-5 text-[#FECB6E]" />
              <h3 className="text-sm font-black text-white">User Growth Trajectory</h3>
            </div>
            <div className="flex bg-[#141620] p-1 rounded-xl border border-[#CBA378]/20 gap-1">
              {(['daily', 'weekly', 'monthly'] as const).map((t) => (
                <button key={t} onClick={() => setUserGrowthTimeframe(t)} className={`px-3 py-1 rounded-lg text-[10px] font-extrabold uppercase transition cursor-pointer ${userGrowthTimeframe === t ? 'bg-[#FECB6E] text-[#171E25] shadow' : 'text-[#B8B8AC] hover:text-white'}`}>
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="h-48 flex items-end justify-between gap-2 pt-6 px-2">
            {growthPoints.length === 0 ? (
              <div className="w-full text-center text-xs font-bold text-slate-400">No growth chart data available yet.</div>
            ) : growthPoints.map((pt, i) => {
              const heightPct = Math.max(6, Math.round((Number(pt.value || 0) / maxGrowthValue) * 100));
              return (
                <div key={`${pt.label}-${i}`} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group">
                  <span className="text-[10px] font-bold text-[#FECB6E] opacity-0 group-hover:opacity-100 transition">{pt.value}</span>
                  <div style={{ height: `${heightPct}%` }} className="w-full max-w-[28px] bg-gradient-to-t from-[#E0A32E] to-[#38BDF8] rounded-t-lg transition-all group-hover:brightness-125 shadow-md" />
                  <span className="text-[10px] font-bold text-slate-400">{pt.label}</span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-4 shadow-xl">
          <div className="flex items-center gap-2 border-b border-[#CBA378]/20 pb-3">
            <Activity className="w-5 h-5 text-emerald-400" />
            <h3 className="text-sm font-black text-white">Account Activity Snapshot</h3>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="p-3 rounded-2xl bg-[#141620] border border-emerald-500/30"><span className="text-[9px] font-extrabold text-slate-400 uppercase block">DAU</span><p className="text-lg font-black text-emerald-400 mt-0.5">{charts?.active_users_trend?.dau ?? 0}</p></div>
            <div className="p-3 rounded-2xl bg-[#141620] border border-cyan-500/30"><span className="text-[9px] font-extrabold text-slate-400 uppercase block">WAU</span><p className="text-lg font-black text-cyan-400 mt-0.5">{charts?.active_users_trend?.wau ?? 0}</p></div>
            <div className="p-3 rounded-2xl bg-[#141620] border border-[#FECB6E]/30"><span className="text-[9px] font-extrabold text-slate-400 uppercase block">MAU</span><p className="text-lg font-black text-[#FECB6E] mt-0.5">{charts?.active_users_trend?.mau ?? 0}</p></div>
          </div>

          <div className="rounded-2xl border border-white/10 bg-[#141620]/70 p-4 text-xs text-slate-300">
            Dashboard cards above use the live admin users endpoint for account-status totals, so ACTIVE means only users whose account_status is ACTIVE, not every account that recently logged in.
          </div>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-4 shadow-xl">
          <div className="flex items-center gap-2 border-b border-[#CBA378]/20 pb-3"><Users className="w-5 h-5 text-indigo-400" /><h3 className="text-sm font-black text-white">Account Status Distribution</h3></div>
          <div className="space-y-3">
            {['ACTIVE', 'INACTIVE', 'SUSPENDED', 'BANNED', 'PENDING_VERIFICATION'].map((status) => {
              const count = status === 'INACTIVE' ? (dynamicMetrics?.inactive_users || 0) : users.filter((u) => String(u.account_status || '').toUpperCase() === status).length;
              const total = dynamicMetrics?.total_users || 1;
              const pct = Math.round((count / total) * 100);
              return (
                <div key={status} className="space-y-1">
                  <div className="flex justify-between text-xs font-bold"><span className="text-slate-300">{status.replace('_', ' ')}</span><span className="text-white font-mono">{count} ({pct}%)</span></div>
                  <div className="w-full bg-[#141620] h-2.5 rounded-full overflow-hidden p-0.5 border border-slate-700/50"><div style={{ width: `${pct}%` }} className="h-full rounded-full transition-all duration-500 shadow bg-gradient-to-r from-[#FECB6E] to-[#38BDF8]" /></div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-4 shadow-xl">
          <div className="flex items-center gap-2 border-b border-[#CBA378]/20 pb-3"><CreditCard className="w-5 h-5 text-[#FECB6E]" /><h3 className="text-sm font-black text-white">Subscription Volume & Revenue Growth</h3></div>
          <div className="space-y-2">
            {(charts?.subscription_growth || []).length === 0 ? <p className="text-xs text-slate-400">No subscription growth data available yet.</p> : charts?.subscription_growth?.map((sub, i) => (
              <div key={i} className="flex items-center justify-between p-2.5 rounded-2xl bg-[#141620] border border-[#CBA378]/10 text-xs">
                <div><span className="font-extrabold text-white block">{sub.period}</span><span className="text-[10px] text-slate-400">{sub.subscriptions} active plans</span></div>
                <div className="text-right"><span className="font-mono font-black text-[#FECB6E] text-sm block">৳{Number(sub.revenue || 0).toLocaleString()}</span><span className="text-[9px] text-emerald-400 font-bold">MRR Trajectory</span></div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;