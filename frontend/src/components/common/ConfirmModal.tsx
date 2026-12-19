import React from 'react';
import { AlertTriangle, X } from 'lucide-react';

interface Props {
  isOpen: boolean;
  title: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

export const ConfirmModal: React.FC<Props> = ({
  isOpen,
  title,
  message,
  confirmText = 'Confirm',
  cancelText = 'Cancel',
  onConfirm,
  onCancel,
}) => {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/65 p-4 overflow-hidden">
      <div className="glass-card-3d p-6 rounded-2xl max-w-md w-full max-h-[calc(100vh-2rem)] overflow-y-auto text-white space-y-4 relative my-auto">
        <button
          onClick={onCancel}
          className="absolute top-4 right-4 p-1.5 rounded-xl bg-white/[0.06] text-slate-400 hover:text-white transition"
        >
          <X className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/20 border border-amber-500/40 text-amber-400">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <h3 className="text-base font-extrabold text-white">{title}</h3>
        </div>

        <p className="text-xs text-slate-300 leading-relaxed">{message}</p>

        <div className="flex justify-end gap-3 pt-2 border-t border-white/10">
          <button
            type="button"
            onClick={onCancel}
            className="px-4 py-2 bg-white/[0.06] text-slate-300 font-semibold text-xs rounded-xl border border-white/15 hover:bg-white/10 hover:text-white transition"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="px-5 py-2 bg-gradient-to-r from-rose-500 to-rose-600 text-white font-bold text-xs rounded-xl shadow-[0_8px_20px_rgba(244,63,94,0.3)] transition hover:shadow-[0_0_0_1.5px_rgba(251,113,133,0.9),0_0_16px_-4px_rgba(251,113,133,0.95)]"
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );
};
