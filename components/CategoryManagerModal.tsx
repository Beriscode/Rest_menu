import React, { useEffect, useState } from 'react';
import { MenuCategory, MenuItem } from '../types';

export interface CategoryFormPayload {
  id?: string;
  name: string;
  description: string;
  sortOrder: number;
  icon: string;
}

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: MenuCategory[];
  menu: MenuItem[];
  onSaveCategory?: (payload: CategoryFormPayload) => Promise<boolean> | boolean | void;
  onDeleteCategory?: (id: string) => Promise<boolean> | boolean | void;
}

const DEFAULT_ICON_OPTIONS = [
  { value: 'fa-utensils', label: 'Utensils' },
  { value: 'fa-bowl-food', label: 'Bowl' },
  { value: 'fa-burger', label: 'Burger' },
  { value: 'fa-pizza-slice', label: 'Pizza' },
  { value: 'fa-mug-hot', label: 'Hot Drink' },
  { value: 'fa-wine-glass', label: 'Drinks' },
  { value: 'fa-ice-cream', label: 'Dessert' },
  { value: 'fa-leaf', label: 'Vegan / Salad' },
  { value: 'fa-fire', label: 'Grill / Specials' },
  { value: 'fa-bread-slice', label: 'Bakery / Sides' },
];

export const CategoryManagerModal: React.FC<CategoryManagerModalProps> = ({
  isOpen,
  onClose,
  categories,
  menu,
  onSaveCategory,
  onDeleteCategory,
}) => {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [sortOrder, setSortOrder] = useState('1');
  const [icon, setIcon] = useState('fa-utensils');
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [reorderingId, setReorderingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<MenuCategory | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const sortedCategories = [...categories].sort(
    (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
  );

  const resetForm = () => {
    setEditingId(null);
    setName('');
    setDescription('');
    const maxOrder = sortedCategories.reduce(
      (max, c) => Math.max(max, Number.isFinite(Number(c.sortOrder)) ? Number(c.sortOrder) : 0),
      0
    );
    setSortOrder(String(maxOrder + 1));
    setIcon('fa-utensils');
    setFormError(null);
  };

  useEffect(() => {
    if (isOpen) {
      resetForm();
      setPendingDelete(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving && !isDeleting) {
        if (pendingDelete) {
          setPendingDelete(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSaving, isDeleting, pendingDelete, onClose]);

  if (!isOpen) return null;

  const startEdit = (cat: MenuCategory) => {
    setEditingId(cat.id);
    setName(cat.name || '');
    setDescription(cat.description || '');
    setSortOrder(String(cat.sortOrder ?? 0));
    setIcon(cat.icon || 'fa-utensils');
    setFormError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveCategory || isSaving) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setFormError('Category name is required.');
      return;
    }

    const parsedOrder = Number(sortOrder);
    if (!Number.isFinite(parsedOrder) || parsedOrder < 0) {
      setFormError('Sort order must be a valid non-negative number.');
      return;
    }

    const duplicate = sortedCategories.some(
      (c) => c.id !== editingId && c.name.trim().toLowerCase() === trimmedName.toLowerCase()
    );
    if (duplicate) {
      setFormError(`A category named "${trimmedName}" already exists.`);
      return;
    }

    setFormError(null);
    setIsSaving(true);
    try {
      const ok = await onSaveCategory({
        id: editingId || undefined,
        name: trimmedName,
        description: description.trim(),
        sortOrder: Math.round(parsedOrder),
        icon: icon.trim() || 'fa-utensils',
      });
      if (ok !== false) {
        resetForm();
      }
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save category.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleMove = async (index: number, direction: -1 | 1) => {
    if (!onSaveCategory || reorderingId || isSaving) return;
    const targetIndex = index + direction;
    if (targetIndex < 0 || targetIndex >= sortedCategories.length) return;
    const current = sortedCategories[index];
    const neighbor = sortedCategories[targetIndex];
    const currentOrder = Number.isFinite(Number(current.sortOrder)) ? Number(current.sortOrder) : index;
    const neighborOrder = Number.isFinite(Number(neighbor.sortOrder)) ? Number(neighbor.sortOrder) : targetIndex;
    const nextCurrentOrder = neighborOrder === currentOrder ? currentOrder + direction : neighborOrder;
    const nextNeighborOrder = neighborOrder === currentOrder ? currentOrder : currentOrder;

    setReorderingId(current.id);
    setFormError(null);
    try {
      await onSaveCategory({
        id: current.id,
        name: current.name,
        description: current.description || '',
        sortOrder: nextCurrentOrder,
        icon: current.icon || 'fa-utensils',
      });
      await onSaveCategory({
        id: neighbor.id,
        name: neighbor.name,
        description: neighbor.description || '',
        sortOrder: nextNeighborOrder,
        icon: neighbor.icon || 'fa-utensils',
      });
    } catch (err: any) {
      setFormError(err?.message || 'Failed to reorder categories.');
    } finally {
      setReorderingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!pendingDelete || !onDeleteCategory || isDeleting) return;
    if (sortedCategories.length <= 1) {
      setFormError('At least one category must remain in the catalogue.');
      setPendingDelete(null);
      return;
    }
    setIsDeleting(true);
    setFormError(null);
    try {
      const ok = await onDeleteCategory(pendingDelete.id);
      if (ok !== false) {
        if (editingId === pendingDelete.id) {
          resetForm();
        }
        setPendingDelete(null);
      }
    } catch (err: any) {
      setFormError(err?.message || 'Failed to delete category.');
    } finally {
      setIsDeleting(false);
    }
  };

  const getLinkedCount = (categoryId: string) =>
    menu.filter((item) => item.categoryId === categoryId).length;

  return (
    <div className="fixed inset-0 z-[650] flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSaving && !isDeleting && !pendingDelete && onClose()}
      />
      <div className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-3xl relative z-10 overflow-hidden border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white flex flex-col max-h-[88vh]">
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50 shrink-0">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight">Manage Categories</h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Create, edit, reorder, or remove menu catalogue categories
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving || isDeleting}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
            aria-label="Close category manager"
          >
            <i className="fas fa-times" />
          </button>
        </header>

        <div className="p-6 overflow-y-auto grid grid-cols-1 lg:grid-cols-5 gap-6">
          {/* Form Column */}
          <form onSubmit={handleSubmit} className="lg:col-span-2 space-y-3.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-brand-700 dark:text-[#84cc16]">
                {editingId ? 'Edit Category' : 'New Category'}
              </h4>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  disabled={isSaving}
                  className="text-[11px] font-bold text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            {formError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                {formError}
              </div>
            )}

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Signature Mains"
                className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Description
              </label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Optional short description"
                className="w-full p-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium focus:outline-none focus:border-brand-600 resize-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Sort Order
                </label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={sortOrder}
                  onChange={(e) => setSortOrder(e.target.value)}
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold tabular-nums focus:outline-none focus:border-brand-600"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Icon
                </label>
                <select
                  value={icon}
                  onChange={(e) => setIcon(e.target.value)}
                  className="w-full h-10 px-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-semibold focus:outline-none focus:border-brand-600"
                >
                  {DEFAULT_ICON_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <button
              type="submit"
              disabled={isSaving || !onSaveCategory}
              className="w-full h-10 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold uppercase tracking-wider cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {isSaving ? (
                <>
                  <i className="fas fa-spinner fa-spin" />
                  Saving...
                </>
              ) : (
                <>
                  <i className={`fas ${editingId ? 'fa-check' : 'fa-plus'}`} />
                  {editingId ? 'Save Changes' : 'Create Category'}
                </>
              )}
            </button>
          </form>

          {/* Existing Categories Column */}
          <div className="lg:col-span-3 space-y-2.5">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Existing Categories ({sortedCategories.length})
              </h4>
            </div>

            <div className="space-y-2 max-h-[50vh] overflow-y-auto pr-1">
              {sortedCategories.map((cat, idx) => {
                const count = getLinkedCount(cat.id);
                const isLastRemaining = sortedCategories.length <= 1;
                return (
                  <div
                    key={cat.id}
                    className={`p-3 rounded-2xl border flex items-center gap-3 transition-colors ${
                      editingId === cat.id
                        ? 'border-brand-600 bg-brand-50/60 dark:bg-brand-950/30'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50'
                    }`}
                  >
                    <div className="w-9 h-9 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center text-brand-700 dark:text-[#84cc16] shrink-0">
                      <i className={`fas ${cat.icon || 'fa-utensils'}`} />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                          {cat.name}
                        </p>
                        <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-md bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 tabular-nums">
                          #{cat.sortOrder ?? idx}
                        </span>
                        <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                          {count} item{count === 1 ? '' : 's'}
                        </span>
                      </div>
                      {cat.description && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {cat.description}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0 || Boolean(reorderingId) || isSaving}
                        onClick={() => handleMove(idx, -1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                        title="Move up"
                      >
                        <i className="fas fa-arrow-up text-[10px]" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === sortedCategories.length - 1 || Boolean(reorderingId) || isSaving}
                        onClick={() => handleMove(idx, 1)}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
                        title="Move down"
                      >
                        <i className="fas fa-arrow-down text-[10px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => startEdit(cat)}
                        disabled={isSaving || isDeleting}
                        className="w-7 h-7 rounded-lg border border-slate-200 dark:border-slate-700 text-brand-700 dark:text-[#84cc16] hover:bg-brand-50 dark:hover:bg-brand-950/50 cursor-pointer disabled:opacity-40"
                        title="Edit category"
                      >
                        <i className="fas fa-pen text-[10px]" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(cat)}
                        disabled={isSaving || isDeleting || isLastRemaining || !onDeleteCategory}
                        className="w-7 h-7 rounded-lg border border-rose-200 dark:border-rose-900/60 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/50 cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
                        title={
                          isLastRemaining
                            ? 'At least one category must remain'
                            : 'Delete category'
                        }
                      >
                        <i className="fas fa-trash text-[10px]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* In-App Delete Confirmation Overlay */}
        {pendingDelete && (
          <div className="absolute inset-0 z-20 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl p-6 max-w-md w-full shadow-2xl space-y-4">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <i className="fas fa-triangle-exclamation" />
                </div>
                <div>
                  <h4 className="text-base font-black text-slate-900 dark:text-white">
                    Delete "{pendingDelete.name}"?
                  </h4>
                  <p className="text-xs font-medium text-slate-600 dark:text-slate-300 mt-1 leading-relaxed">
                    {(() => {
                      const linkedCount = getLinkedCount(pendingDelete.id);
                      if (linkedCount > 0) {
                        return `Warning: ${linkedCount} menu item${linkedCount === 1 ? ' still references' : 's still reference'} this category. Those items will appear as "Uncategorized" until reassigned.`;
                      }
                      return 'No menu items currently reference this category. This action removes the category from the active catalogue.';
                    })()}
                  </p>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={() => setPendingDelete(null)}
                  className="h-9 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold uppercase cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={isDeleting}
                  onClick={handleConfirmDelete}
                  className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-60"
                >
                  {isDeleting ? 'Deleting...' : 'Delete Category'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
