import React, { useCallback, useEffect, useState } from 'react';
import {
  Plus, Search, Edit3, Trash2, Tag, Layers, RefreshCw, ShieldAlert,
  CheckCircle, X, Cpu, Sparkles, Film, Cloud, Box, ToggleLeft, ToggleRight, Loader2,
} from 'lucide-react';
import { adminApi } from '../api/adminApi';
import type { CategoryOut } from '../api/types';
import { useToast } from '../context/ToastContext';
import { useRealtimeRefresh } from '../hooks/useRealtimeRefresh';

const getCategoryIcon = (icon: string) => {
  const v = String(icon || '').toLowerCase();
  if (v === 'film' || v === 'streaming') return Film;
  if (v === 'cloud') return Cloud;
  if (v === 'cpu' || v === 'ai') return Cpu;
  if (v === 'box' || v === 'saas') return Box;
  if (v === 'sparkles' || v === 'education') return Sparkles;
  return Tag;
};

export const AdminCategories: React.FC = () => {
  const [categories, setCategories] = useState<CategoryOut[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);

  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<Partial<CategoryOut> | null>(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [deletingCategory, setDeletingCategory] = useState<CategoryOut | null>(null);

  const { showToast } = useToast();

  const fetchCategories = useCallback(async () => {
    setLoadError('');
    try {
      const res = await adminApi.getCategories();
      setCategories(Array.isArray(res.data) ? res.data : []);
    } catch {
      setLoadError('Could not load categories from the server.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { fetchCategories(); }, [fetchCategories]);
  useRealtimeRefresh(fetchCategories, /category|subscription/i);

  const handleOpenCreateModal = () => {
    setEditingCategory({ name: '', description: '', color_hex: '#FECB6E', icon: 'Tag', is_active: true });
    setIsEditModalOpen(true);
  };

  const handleOpenEditModal = (cat: CategoryOut) => {
    setEditingCategory({ ...cat });
    setIsEditModalOpen(true);
  };

  // Honest CRUD: the UI only changes when the server confirms, and shows the server's error otherwise.
  const handleSaveCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCategory?.name?.trim()) {
      showToast('Category name is required.', 'error');
      return;
    }
    setSaving(true);
    const payload = {
      name: editingCategory.name.trim(),
      description: editingCategory.description || '',
      color: editingCategory.color_hex || '#FECB6E',
      icon: editingCategory.icon || 'Tag',
    };
    try {
      if (editingCategory.id) {
        await adminApi.updateCategory(editingCategory.id, payload);
        showToast('Category updated successfully!');
      } else {
        await adminApi.createCategory(payload);
        showToast('New category created successfully!');
      }
      setIsEditModalOpen(false);
      setEditingCategory(null);
      await fetchCategories();
    } catch (err: any) {
      showToast(err?.response?.data?.error?.message || 'Failed to save category.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (cat: CategoryOut) => {
    if (cat.is_system && cat.is_active) {
      showToast('System categories can stay deactivated only if nothing depends on them.', 'info');
    }
    setTogglingId(cat.id);
    try {
      await adminApi.updateCategory(cat.id, { is_active: !cat.is_active } as any);
      await fetchCategories();
    } catch (err: any) {
      showToast(err?.response?.data?.error?.message || 'Could not toggle category.', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleDeleteCategory = async () => {
    if (!deletingCategory) return;
    try {
      await adminApi.deleteCategory(deletingCategory.id);
      await fetchCategories();
      showToast(`Category "${deletingCategory.name}" removed.`, 'info');
      setIsDeleteModalOpen(false);
      setDeletingCategory(null);
    } catch (err: any) {
      showToast(err?.response?.data?.error?.message || 'Failed to delete category.', 'error');
    }
  };

  const filtered = categories.filter(
    (c) =>
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      (c.description || '').toLowerCase().includes(searchQuery.toLowerCase()),
  );

  const activeCategories = categories.filter((c) => c.is_active !== false).length;
  const totalMappedSubscriptions = categories.reduce((sum, c) => sum + (c.subscriptions_count || 0), 0);

  return (
    <div className="space-y-6 pb-10 animate-fadeIn p-2 md:p-4">
      {/* HEADER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pt-2">
        <div>
          <h1 className="text-2xl font-black text-transparent bg-clip-text bg-gradient-to-r from-white to-[#FECB6E]">
            Category Taxonomy
          </h1>
          <p className="text-xs text-[#FECB6E] font-bold mt-1 tracking-wide">
            Manage subscription groupings, icons, and visibility
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={fetchCategories}
            className="px-4 py-2 rounded-xl bg-[#2A2D3E] border border-[#FECB6E]/40 text-[#FECB6E] text-xs font-bold flex items-center gap-2 hover:bg-[#32364a] transition shadow-md"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            onClick={handleOpenCreateModal}
            className="px-4 py-2 rounded-xl bg-gradient-to-r from-[#FFD89B] to-[#FECB6E] text-[#141620] text-xs font-black flex items-center gap-2 hover:brightness-110 transition shadow-lg"
          >
            <Plus className="w-4 h-4 stroke-[3]" />
            Add Category
          </button>
        </div>
      </div>

      {/* METRICS ROW — every figure is computed from live server data */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="glass-card-lighter-zenta p-4 rounded-2xl border border-[#CBA378]/30 flex items-center gap-4 shadow-lg">
          <div className="p-3 rounded-xl bg-[#FECB6E]/10 border border-[#FECB6E]/30 text-[#FECB6E]">
            <Layers className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold text-slate-400 uppercase block">Total Categories</span>
            <p className="text-xl font-black text-white mt-0.5">{categories.length}</p>
          </div>
        </div>
        <div className="glass-card-lighter-zenta p-4 rounded-2xl border border-[#CBA378]/30 flex items-center gap-4 shadow-lg">
          <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
            <CheckCircle className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold text-slate-400 uppercase block">Active Categories</span>
            <p className="text-xl font-black text-emerald-400 mt-0.5">{activeCategories}</p>
          </div>
        </div>
        <div className="glass-card-lighter-zenta p-4 rounded-2xl border border-[#CBA378]/30 flex items-center gap-4 shadow-lg">
          <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-500/30 text-cyan-400">
            <Tag className="w-6 h-6" />
          </div>
          <div>
            <span className="text-[10px] font-extrabold text-slate-400 uppercase block">Mapped Subscriptions</span>
            <p className="text-xl font-black text-cyan-400 mt-0.5">{totalMappedSubscriptions.toLocaleString()}</p>
          </div>
        </div>
      </div>

      {/* SEARCH BAR */}
      <div className="glass-card-lighter-zenta p-4 rounded-2xl border border-[#CBA378]/30 flex items-center gap-3 shadow-md">
        <Search className="w-4 h-4 text-[#FECB6E]" />
        <input
          type="text"
          placeholder="Filter categories by name or description..."
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
        />
        {searchQuery && (
          <button onClick={() => setSearchQuery('')} className="text-slate-400 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {loadError && (
        <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs font-bold flex items-center justify-between">
          <span className="flex items-center gap-2"><ShieldAlert className="w-4 h-4" /> {loadError}</span>
          <button onClick={fetchCategories} className="underline hover:text-white">Retry</button>
        </div>
      )}

      {/* CATEGORIES GRID */}
      {loading && categories.length === 0 ? (
        <div className="py-20 text-center text-slate-500"><Loader2 className="w-6 h-6 animate-spin mx-auto" /></div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((cat) => {
            const IconComp = getCategoryIcon(cat.icon);
            const color = cat.color_hex || '#FECB6E';
            const inactive = cat.is_active === false;
            return (
              <div
                key={cat.id}
                className={`glass-card-lighter-zenta p-5 rounded-3xl border border-[#CBA378]/30 flex flex-col justify-between space-y-4 hover:border-[#FECB6E]/60 transition shadow-xl relative group ${inactive ? 'opacity-55' : ''}`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div
                        className="p-2.5 rounded-2xl border shadow-md"
                        style={{ backgroundColor: `${color}20`, borderColor: `${color}50`, color }}
                      >
                        <IconComp className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-base font-black text-white">{cat.name}</h3>
                        <div className="flex items-center gap-1.5">
                          {cat.is_system && (
                            <span className="text-[9px] font-extrabold text-[#FECB6E] bg-[#FECB6E]/10 border border-[#FECB6E]/30 px-2 py-0.5 rounded-full uppercase">
                              System Core
                            </span>
                          )}
                          {inactive && (
                            <span className="text-[9px] font-extrabold text-slate-400 bg-white/5 border border-white/10 px-2 py-0.5 rounded-full uppercase">
                              Hidden
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1 opacity-90 group-hover:opacity-100 transition">
                      <button
                        onClick={() => handleOpenEditModal(cat)}
                        className="p-1.5 rounded-xl bg-[#141620] border border-[#CBA378]/30 text-slate-300 hover:text-[#FECB6E] hover:border-[#FECB6E] transition"
                        title="Edit Category"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                      </button>
                      {!cat.is_system && (
                        <button
                          onClick={() => { setDeletingCategory(cat); setIsDeleteModalOpen(true); }}
                          className="p-1.5 rounded-xl bg-[#141620] border border-rose-500/30 text-slate-300 hover:text-rose-400 hover:border-rose-500 transition"
                          title="Delete Category"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="text-xs text-slate-300 leading-relaxed font-medium line-clamp-2">
                    {cat.description || 'No detailed description provided for this category taxonomy.'}
                  </p>
                </div>

                <div className="pt-3 border-t border-[#CBA378]/20 flex items-center justify-between text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 font-bold uppercase block">Mapped Subscriptions</span>
                    <span className="font-mono font-bold text-white">{cat.subscriptions_count ?? 0}</span>
                  </div>
                  <button
                    onClick={() => handleToggleActive(cat)}
                    disabled={togglingId === cat.id}
                    className={`flex items-center gap-1.5 px-2 py-1 rounded-lg text-[10px] font-bold transition ${
                      cat.is_active !== false ? 'text-emerald-400 bg-emerald-500/10' : 'text-slate-400 bg-white/5'
                    }`}
                    title={cat.is_active !== false ? 'Visible to members — click to hide' : 'Hidden from members — click to show'}
                  >
                    {togglingId === cat.id
                      ? <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      : cat.is_active !== false ? <ToggleRight className="w-4 h-4" /> : <ToggleLeft className="w-4 h-4" />}
                    {cat.is_active !== false ? 'Visible' : 'Hidden'}
                  </button>
                </div>
              </div>
            );
          })}
          {filtered.length === 0 && !loading && (
            <p className="col-span-full py-16 text-center text-xs text-slate-500">No categories match your filter.</p>
          )}
        </div>
      )}

      {/* CREATE / EDIT MODAL */}
      {isEditModalOpen && editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta p-6 rounded-3xl w-full max-w-md border border-[#FECB6E]/40 space-y-4 shadow-2xl">
            <div className="flex justify-between items-center border-b border-[#FECB6E]/20 pb-3">
              <h3 className="text-lg font-black text-white">
                {editingCategory.id ? 'Edit Category' : 'Create New Category'}
              </h3>
              <button
                onClick={() => setIsEditModalOpen(false)}
                className="p-1 rounded-xl text-slate-400 hover:text-white hover:bg-[#2A2D3E] transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSaveCategory} className="space-y-3">
              <div>
                <label className="text-xs font-bold text-[#FECB6E] uppercase block mb-1">Category Name</label>
                <input
                  type="text"
                  required
                  value={editingCategory.name || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, name: e.target.value })}
                  placeholder="e.g. AI Tools, Gaming, Utilities"
                  className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#FECB6E] uppercase block mb-1">Description</label>
                <textarea
                  rows={2}
                  value={editingCategory.description || ''}
                  onChange={(e) => setEditingCategory({ ...editingCategory, description: e.target.value })}
                  placeholder="What belongs in this category?"
                  className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E] resize-none"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-[#FECB6E] uppercase block mb-1">Theme Color</label>
                <div className="flex items-center gap-3">
                  <input
                    type="color"
                    value={editingCategory.color_hex || '#FECB6E'}
                    onChange={(e) => setEditingCategory({ ...editingCategory, color_hex: e.target.value })}
                    className="w-10 h-9 rounded-lg bg-transparent border border-[#CBA378]/30 cursor-pointer"
                  />
                  <input
                    type="text"
                    value={editingCategory.color_hex || '#FECB6E'}
                    onChange={(e) => setEditingCategory({ ...editingCategory, color_hex: e.target.value })}
                    className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-[#FECB6E]"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-[#FECB6E] uppercase block mb-1">Icon Type</label>
                <select
                  value={editingCategory.icon || 'Tag'}
                  onChange={(e) => setEditingCategory({ ...editingCategory, icon: e.target.value })}
                  className="w-full bg-[#141620] border border-[#CBA378]/30 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-[#FECB6E]"
                >
                  <option value="Tag">Default Tag</option>
                  <option value="Film">Streaming / Film</option>
                  <option value="Cloud">Cloud Infrastructure</option>
                  <option value="Cpu">Artificial Intelligence</option>
                  <option value="Box">SaaS / Software</option>
                  <option value="Sparkles">Education / Premium</option>
                </select>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => setIsEditModalOpen(false)}
                  className="flex-1 py-2.5 rounded-xl bg-[#1A1C25] text-slate-300 text-xs font-bold hover:bg-[#2A2D3E] transition border border-[#CBA378]/30"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-[#FFD89B] to-[#FECB6E] text-[#141620] text-xs font-black hover:brightness-110 transition shadow-lg flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  {editingCategory.id ? 'Save Changes' : 'Create Category'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* DELETE CONFIRM */}
      {isDeleteModalOpen && deletingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="glass-card-lighter-zenta p-6 rounded-3xl w-full max-w-sm border border-rose-500/40 space-y-4 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-400 border-b border-rose-500/20 pb-3">
              <ShieldAlert className="w-6 h-6" />
              <h3 className="text-lg font-black">Delete Category</h3>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              You are about to delete <span className="font-bold text-white">"{deletingCategory.name}"</span>.
              {deletingCategory.subscriptions_count
                ? <> It currently maps {deletingCategory.subscriptions_count} subscription(s) — the server will refuse if they must be moved first.</>
                : ' No live subscriptions use it.'}
            </p>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => { setIsDeleteModalOpen(false); setDeletingCategory(null); }}
                className="flex-1 py-2.5 rounded-xl bg-[#1A1C25] text-slate-300 text-xs font-bold hover:bg-[#2A2D3E] transition border border-[#CBA378]/30"
              >
                Keep Category
              </button>
              <button
                onClick={handleDeleteCategory}
                className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-rose-500 to-rose-600 text-white text-xs font-black hover:brightness-110 transition shadow-lg"
              >
                Yes, Delete It
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default AdminCategories;