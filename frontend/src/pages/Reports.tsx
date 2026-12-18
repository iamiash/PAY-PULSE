import React, { useEffect, useMemo, useState } from 'react';
import { reportApi } from '../api/reportApi';
import { subscriptionApi } from '../api/subscriptionApi';
import { userApi } from '../api/userApi';
import { useToast } from '../context/ToastContext';
import { Subscription } from '../types';
import {
  FileText,
  Download,
  Filter,
  Trash2,
  Calendar,
  CreditCard,
  PieChart,
  CheckCircle2,
  ShieldCheck,
  Eye,
  X,
  Loader2,
} from 'lucide-react';
import { getApiErrorMessage } from '../api/errors';

interface ReportHistoryItem {
  id: string;
  title: string;
  period: string;
  generatedDate: string;
  format: string;
  filename: string;
  url?: string;
}

const makeSafeFileName = (reportName: string, period: string) => {
  const date = new Date().toISOString().slice(0, 10);
  const cleanReport = reportName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const cleanPeriod = period.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `paypulse-${cleanReport}-${cleanPeriod}-${date}.pdf`;
};

const extractFilename = (contentDisposition: unknown, fallback: string) => {
  const header = String(contentDisposition || '');
  const match = header.match(/filename\*?=(?:UTF-8'')?["']?([^"';]+)["']?/i);
  return match?.[1] ? decodeURIComponent(match[1]) : fallback;
};

export const Reports: React.FC = () => {
  const { showToast } = useToast();
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([]);
  const [selectedCard, setSelectedCard] = useState<string>('Subscription Summary');
  const [dateRange, setDateRange] = useState<string>('This Month');
  const [selectedSubscription, setSelectedSubscription] = useState<string>('All');
  const [categoryFilter, setCategoryFilter] = useState<string>('All');
  const [statusFilter, setStatusFilter] = useState<string>('All');
  const [paymentSourceFilter, setPaymentSourceFilter] = useState<string>('All');
  const [currencyFilter, setCurrencyFilter] = useState<string>('BDT');
  const [categoryOptions, setCategoryOptions] = useState<{ id: number; name: string }[]>([]);
  const [currencyOptions, setCurrencyOptions] = useState<{ code: string; name: string; symbol?: string }[]>([]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfFilename, setPdfFilename] = useState('paypulse-report.pdf');

  const [reportHistory, setReportHistory] = useState<ReportHistoryItem[]>([]);

  useEffect(() => {
    loadSubscriptions();
    Promise.all([subscriptionApi.categories(), subscriptionApi.currencies(), userApi.preferences()])
      .then(([cats, curs, prefs]) => {
        setCategoryOptions((cats as any[]).filter((c) => c.is_active !== false));
        setCurrencyOptions(curs as any[]);
        const pref = (prefs as any)?.data?.currency;
        if (pref) setCurrencyFilter(pref);
      })
      .catch(() => {});
    return () => {
      if (pdfUrl) window.URL.revokeObjectURL(pdfUrl);
    };
  }, []);

  const reportFilters = useMemo(() => ({
    report_type: selectedCard,
    date_range: dateRange,
    subscription_id: selectedSubscription !== 'All' ? parseInt(selectedSubscription) : undefined,
    category_id: categoryFilter !== 'All' ? Number(categoryFilter) : undefined,
    status: statusFilter !== 'All' ? statusFilter : undefined,
    payment_kind: paymentSourceFilter !== 'All' ? paymentSourceFilter : undefined,
    currency: currencyFilter || undefined,
  }), [selectedCard, dateRange, selectedSubscription, categoryFilter, statusFilter, paymentSourceFilter, currencyFilter]);

  const loadSubscriptions = async () => {
    try {
      const res = await subscriptionApi.list();
      setSubscriptions(res.data || []);
    } catch (err) {
      console.error('Failed to load subscriptions', err);
    }
  };

  const downloadUrl = (url: string, filename: string) => {
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
  };

  const handleGeneratePdf = async (downloadImmediately = false) => {
    try {
      setIsGenerating(true);
      showToast('Generating software generated PDF...', 'info');

      const response = await reportApi.downloadPdf(reportFilters);
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const filename = extractFilename(response.headers?.['content-disposition'], makeSafeFileName(selectedCard, dateRange));

      if (pdfUrl) window.URL.revokeObjectURL(pdfUrl);
      setPdfUrl(url);
      setPdfFilename(filename);

      const item: ReportHistoryItem = {
        id: Date.now().toString(),
        title: selectedCard,
        period: dateRange,
        generatedDate: new Date().toLocaleString(),
        format: 'PDF',
        filename,
        url,
      };
      setReportHistory((prev) => [item, ...prev]);

      if (downloadImmediately) downloadUrl(url, filename);
      showToast(`${filename} generated successfully. No signature required.`, 'success');
    } catch (err) {
      showToast(getApiErrorMessage(err, 'Failed to generate PDF report.'), 'error');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDeleteHistory = (id: string) => {
    setReportHistory((prev) => {
      const item = prev.find((h) => h.id === id);
      if (item?.url) window.URL.revokeObjectURL(item.url);
      return prev.filter((h) => h.id !== id);
    });
    showToast('Report deleted from history archive', 'info');
  };

  return (
    <div className="max-w-7xl mx-auto space-y-6 text-[#EFE6D6] page-transition pb-10">
      <div className="border-b border-[#CBA378]/20 pb-4">
        <h2 className="text-2xl sm:text-3xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white via-[#FECB6E] to-[#38BDF8] tracking-tight">
          Financial Document & PDF Generation Center
        </h2>
        <p className="text-xs font-bold text-[#B8B8AC] mt-0.5">Generate backend PDF reports, preview them in-app, then download with accurate filenames.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { name: 'Subscription Summary', desc: 'Comprehensive active & inactive portfolio breakdown', icon: FileText },
          { name: 'Monthly Spending', desc: 'Detailed expenditure and billing cycle totals', icon: Calendar },
          { name: 'Subscription Details', desc: 'Deep itemized plan parameters and contact info', icon: CreditCard },
          { name: 'Custom Report', desc: 'Fully tailored multi-variable financial export', icon: PieChart },
        ].map((card) => {
          const IconComponent = card.icon;
          const isSelected = selectedCard === card.name;
          return (
            <button key={card.name} type="button" onClick={() => setSelectedCard(card.name)} className={`glass-card-lighter-zenta p-5 rounded-2xl cursor-pointer transition-all duration-200 space-y-2 border text-left ${isSelected ? 'border-[#FECB6E] bg-gradient-to-b from-[#1E2430] to-[#141620] shadow-lg scale-[1.02]' : 'border-[#CBA378]/20 hover:border-[#CBA378]/50'}`}>
              <div className="flex items-center justify-between"><IconComponent className={`w-5 h-5 ${isSelected ? 'text-[#FECB6E]' : 'text-[#B8B8AC]'}`} />{isSelected && <CheckCircle2 className="w-4 h-4 text-emerald-400" />}</div>
              <h3 className="text-sm font-black text-white">{card.name}</h3>
              <p className="text-[10px] text-[#B8B8AC] leading-relaxed">{card.desc}</p>
            </button>
          );
        })}
      </div>

      <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-5 bg-gradient-to-b from-[#2A2D3E] to-[#1A1D27]">
        <div className="flex items-center justify-between border-b border-[#CBA378]/20 pb-4 gap-3">
          <div className="flex items-center gap-2"><Filter className="w-5 h-5 text-[#FECB6E]" /><h3 className="text-base font-black text-white">Report Parameters: {selectedCard}</h3></div>
          <span className="text-[10px] font-bold text-emerald-400 flex items-center gap-1"><ShieldCheck className="w-3.5 h-3.5" /> Software generated — no signature required</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Date Range</label><select value={dateRange} onChange={(e) => setDateRange(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]"><option>This Month</option><option>Last Month</option><option>This Year</option><option>Last Year</option><option>All Time</option></select></div>
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Subscription</label><select value={selectedSubscription} onChange={(e) => setSelectedSubscription(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]"><option value="All">All Subscriptions</option>{subscriptions.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></div>
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Category</label><select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]"><option value="All">All</option>{categoryOptions.map((c) => <option key={c.id} value={String(c.id)}>{c.name}</option>)}</select></div>
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Status</label><select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]"><option>All</option><option>Active</option><option>Trial</option><option>Paused</option><option>Expired</option><option>Cancelled</option></select></div>
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Payment Source</label><select value={paymentSourceFilter} onChange={(e) => setPaymentSourceFilter(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]"><option value="All">All</option><option value="card">Card</option><option value="bank">Bank</option><option value="mobile">Mobile Banking</option></select></div>
          <div><label className="text-[10px] font-black text-[#B8B8AC] uppercase block mb-1.5">Currency</label><select value={currencyFilter} onChange={(e) => setCurrencyFilter(e.target.value)} className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-bold text-white focus:outline-none focus:border-[#FECB6E]">{currencyOptions.length === 0 && <option value={currencyFilter}>{currencyFilter}</option>}{currencyOptions.map((c) => <option key={c.code} value={c.code}>{c.code}{c.symbol ? ` (${c.symbol})` : ''}</option>)}</select></div>
        </div>

        <div className="pt-3 border-t border-[#CBA378]/20 flex flex-col sm:flex-row justify-end gap-3">
          <button onClick={() => handleGeneratePdf(false)} disabled={isGenerating} className="px-5 py-2.5 rounded-xl bg-[#141620] border border-[#CBA378]/30 text-[#FECB6E] text-xs font-black flex items-center justify-center gap-2 disabled:opacity-60"><Eye className="w-4 h-4" /> Preview PDF</button>
          <button onClick={() => handleGeneratePdf(true)} disabled={isGenerating} className="px-6 py-2.5 rounded-xl btn-modern-left-3d text-xs font-black flex items-center justify-center gap-2 shadow-lg disabled:opacity-60">{isGenerating ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4 text-[#38BDF8]" />} {isGenerating ? 'Generating...' : 'Download PDF'}</button>
        </div>
      </div>

      {pdfUrl && (
        <div className="glass-card-lighter-zenta rounded-3xl border border-[#CBA378]/30 overflow-hidden shadow-2xl">
          <div className="p-4 border-b border-[#CBA378]/20 bg-[#141620]/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div><h3 className="text-sm font-black text-white">PDF Preview</h3><p className="text-[10px] text-slate-400 font-mono">{pdfFilename}</p></div>
            <div className="flex gap-2"><button onClick={() => window.open(pdfUrl, '_blank', 'noopener,noreferrer')} className="px-3 py-2 rounded-xl bg-[#222834] text-cyan-200 text-xs font-bold border border-cyan-300/20 inline-flex items-center gap-2"><Eye className="w-3.5 h-3.5" /> Open white page</button><button onClick={() => downloadUrl(pdfUrl, pdfFilename)} className="px-3 py-2 rounded-xl btn-modern-left-3d text-xs font-bold inline-flex items-center gap-2"><Download className="w-3.5 h-3.5" /> Download</button></div>
          </div>
          <iframe src={pdfUrl} title="PAY-PULSE PDF Preview" className="w-full h-[70vh] bg-white" />
        </div>
      )}

      <div className="glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 space-y-4">
        <div className="border-b border-[#CBA378]/20 pb-3"><h3 className="text-base font-black text-white">Report Generation History</h3><p className="text-xs text-[#B8B8AC]">Previously generated PDF documents during this session</p></div>
        <div className="overflow-x-auto rounded-2xl border border-[#CBA378]/20 bg-[#141620]">
          <table className="w-full text-left text-xs text-slate-200">
            <thead className="bg-[#1A1D27] text-[10px] uppercase font-black text-[#FECB6E] border-b border-[#CBA378]/20"><tr><th className="px-5 py-3">Report Name</th><th className="px-5 py-3">Period</th><th className="px-5 py-3">Generated Date</th><th className="px-5 py-3">Filename</th><th className="px-5 py-3 text-right">Actions</th></tr></thead>
            <tbody className="divide-y divide-[#CBA378]/10 font-semibold">
              {reportHistory.length === 0 ? <tr><td colSpan={5} className="px-5 py-8 text-center text-slate-400">No PDFs generated yet.</td></tr> : reportHistory.map((item) => (
                <tr key={item.id} className="hover:bg-[#1A1D27]/80 transition"><td className="px-5 py-3.5 font-bold text-white">{item.title}</td><td className="px-5 py-3.5 text-[#FECB6E] font-mono">{item.period}</td><td className="px-5 py-3.5 text-slate-300">{item.generatedDate}</td><td className="px-5 py-3.5 font-mono text-cyan-200">{item.filename}</td><td className="px-5 py-3.5 text-right space-x-2"><button onClick={() => item.url && setPdfUrl(item.url)} className="px-2.5 py-1 rounded-lg bg-[#1A1D27] hover:bg-[#252A38] text-xs font-bold text-cyan-300 border border-cyan-500/30 transition inline-flex items-center gap-1"><Eye className="w-3 h-3" /> View</button><button onClick={() => item.url && downloadUrl(item.url, item.filename)} className="px-2.5 py-1 rounded-lg bg-[#1A1D27] hover:bg-[#252A38] text-xs font-bold text-[#FECB6E] border border-[#CBA378]/30 transition inline-flex items-center gap-1"><Download className="w-3 h-3" /> Download</button><button onClick={() => handleDeleteHistory(item.id)} className="px-2.5 py-1 rounded-lg bg-[#1A1D27] hover:bg-rose-950/40 text-xs font-bold text-rose-400 border border-rose-500/30 transition inline-flex items-center gap-1"><Trash2 className="w-3 h-3" /> Delete</button></td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default Reports;