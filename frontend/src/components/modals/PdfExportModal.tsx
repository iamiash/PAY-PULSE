import React, { useEffect, useState } from 'react';
import { reportApi } from '../../api/reportApi';
import { subscriptionApi } from '../../api/subscriptionApi';
import { useToast } from '../../context/ToastContext';
import { X, Download, FileText, Loader2 } from 'lucide-react';
import type { CategoryOut } from '../../api/types';

export const PdfExportModal: React.FC<{ isOpen: boolean; onClose: () => void }> = ({ isOpen, onClose }) => {
  const [reportType, setReportType] = useState('summary');
  const [dateRange, setDateRange] = useState('This Month');
  const [categoryId, setCategoryId] = useState<number>(0);
  const [status, setStatus] = useState('All');
  const [categories, setCategories] = useState<CategoryOut[]>([]);
  const [downloading, setDownloading] = useState(false);
  const { showToast } = useToast();

  useEffect(() => {
    if (isOpen) subscriptionApi.categories().then((c) => setCategories(c as CategoryOut[])).catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  const handleDownload = async () => {
    setDownloading(true);
    try {
      showToast('Preparing PDF Report...', 'info');
      const response = await reportApi.downloadPdf({
        report_type: reportType,
        date_range: dateRange,
        category_id: categoryId || undefined,
        status: status !== 'All' ? status : undefined,
      });

      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.setAttribute('download', `PayPulse_Report.pdf`);
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);

      showToast('PDF Report downloaded successfully!', 'success');
      onClose();
    } catch (err) {
      showToast('Failed to generate PDF report', 'error');
    } finally {
      setDownloading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in duration-200">
      <div className="glass-card-lighter-zenta border border-[#CBA378]/40 rounded-3xl p-6 w-full max-w-md relative text-white space-y-4">

        <button
          onClick={onClose}
          className="absolute top-4 right-4 p-1 rounded-lg text-[#B8B8AC] hover:text-white"
        >
          <X className="w-5 h-5"/>
        </button>

        <div className="flex items-center gap-2 border-b border-[#CBA378]/20 pb-3">
          <FileText className="w-5 h-5 text-[#FECB6E]" />
          <h3 className="text-lg font-black text-white">Export Financial PDF</h3>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="text-[10px] font-bold text-[#B8B8AC] uppercase block mb-1">Report Format</label>
            <select
              value={reportType}
              onChange={(e) => setReportType(e.target.value)}
              className="w-full bg-[#10141D] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
            >
              <option value="summary">1. Full Complete Summary PDF</option>
              <option value="transactions">2. Monthly Spending Audit PDF</option>
              <option value="subscriptions">3. Custom Filtered PDF</option>
            </select>
          </div>

          <div>
            <label className="text-[10px] font-bold text-[#B8B8AC] uppercase block mb-1">Date Range</label>
            <select
              value={dateRange}
              onChange={(e) => setDateRange(e.target.value)}
              className="w-full bg-[#10141D] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
            >
              <option value="This Month">This Month</option>
              <option value="Last 3 Months">Last 3 Months</option>
              <option value="This Year">This Year</option>
            </select>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="text-[10px] font-bold text-[#B8B8AC] uppercase block mb-1">Category</label>
              <select
                value={categoryId}
                onChange={(e) => setCategoryId(Number(e.target.value))}
                className="w-full bg-[#10141D] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
              >
                <option value={0}>All</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-[10px] font-bold text-[#B8B8AC] uppercase block mb-1">Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full bg-[#10141D] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
              >
                <option value="All">All</option>
                <option value="Active">Active</option>
                <option value="Trial">Trial</option>
                <option value="Paused">Paused</option>
                <option value="Expired">Expired</option>
                <option value="Cancelled">Cancelled</option>
              </select>
            </div>
          </div>

          <button
            onClick={handleDownload}
            disabled={downloading}
            className="w-full py-3 rounded-xl btn-modern-left-3d text-xs font-black shadow-lg flex items-center justify-center gap-2 mt-4 disabled:opacity-60"
          >
            {downloading ? <Loader2 className="w-4 h-4 animate-spin text-[#38BDF8]" /> : <Download className="w-4 h-4 text-[#38BDF8]" />} Download PDF Report
          </button>
        </div>

      </div>
    </div>
  );
};