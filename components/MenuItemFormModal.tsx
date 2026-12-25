import React, { useEffect, useState } from 'react';
import { MenuCategory, MenuItem, MenuItemStatus } from '../types';

export interface MenuItemFormPayload {
  id?: string;
  name: string;
  description: string;
  categoryId: string;
  price: number;
  image: string;
  available: boolean;
  visible_to_guest: boolean;
}

interface MenuItemFormModalProps {
  isOpen: boolean;
  mode: 'create' | 'edit' | 'duplicate';
  initialItem?: MenuItem | null;
  categories: MenuCategory[];
  onClose: () => void;
  onSubmit: (payload: MenuItemFormPayload) => Promise<boolean> | boolean | void;
}

function isValidOptionalImageUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('data:image/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const MenuItemFormModal: React.FC<MenuItemFormModalProps> = ({
  isOpen,
  mode,
  initialItem,
  categories,
  onClose,
  onSubmit,
}) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [price, setPrice] = useState('0');
  const [image, setImage] = useState('');
  const [available, setAvailable] = useState(true);
  const [visibleToGuest, setVisibleToGuest] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (mode === 'edit' && initialItem) {
      setName(initialItem.name || '');
      setDescription(initialItem.description || '');
      setCategoryId(initialItem.categoryId || categories[0]?.id || '');
      setPrice(String(initialItem.price ?? 0));
      setImage(initialItem.image || '');
      setAvailable(initialItem.status === MenuItemStatus.AVAILABLE);
      setVisibleToGuest(Boolean(initialItem.visible_to_guest));
    } else if (mode === 'duplicate' && initialItem) {
      setName(`${initialItem.name || 'Menu Item'} (Copy)`);
      setDescription(initialItem.description || '');
      setCategoryId(initialItem.categoryId || categories[0]?.id || '');
      setPrice(String(initialItem.price ?? 0));
      setImage(initialItem.image || '');
      setAvailable(initialItem.status === MenuItemStatus.AVAILABLE);
      setVisibleToGuest(Boolean(initialItem.visible_to_guest));
    } else {
      setName('');
      setDescription('');
      setCategoryId(categories[0]?.id || '');
      setPrice('');
      setImage('');
      setAvailable(true);
      setVisibleToGuest(true);
    }
  }, [isOpen, mode, initialItem, categories]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSaving) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, isSaving, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSaving) return;

    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Item name is required.');
      return;
    }

    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setError('Price must be a valid non-negative number in ETB.');
      return;
    }

    const selectedCategory = categoryId || categories[0]?.id || '';
    if (!selectedCategory) {
      setError('Please create a category before adding a menu item.');
      return;
    }

    if (!isValidOptionalImageUrl(image)) {
      setError('Image URL must start with https://, http://, or be left blank.');
      return;
    }

    setError(null);
    setIsSaving(true);
    try {
      const ok = await onSubmit({
        id: mode === 'edit' ? initialItem?.id : undefined,
        name: trimmedName,
        description: description.trim(),
        categoryId: selectedCategory,
        price: Math.round(parsedPrice * 100) / 100,
        image: image.trim(),
        available,
        visible_to_guest: visibleToGuest,
      });
      if (ok !== false) {
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save menu item.');
    } finally {
      setIsSaving(false);
    }
  };

  const title =
    mode === 'edit'
      ? 'Edit Menu Item'
      : mode === 'duplicate'
      ? 'Duplicate Menu Item'
      : 'Add Menu Item';

  const subtitle =
    mode === 'edit'
      ? 'Update catalogue entry details and ETB pricing'
      : mode === 'duplicate'
      ? 'Create a copy with updated details'
      : 'Manually create a new dish or beverage in the catalogue';

  return (
    <div className="fixed inset-0 z-[650] flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSaving && onClose()}
      />
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-lg relative z-10 overflow-hidden border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
      >
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight">{title}</h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
            aria-label="Close menu item form"
          >
            <i className="fas fa-times" />
          </button>
        </header>

        <div className="p-6 space-y-4 max-h-[70vh] overflow-y-auto">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
              {error}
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
              placeholder="e.g. Special Doro Wat"
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Category *
              </label>
              <select
                required
                value={categoryId}
                onChange={(e) => setCategoryId(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Price (ETB) *
              </label>
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                placeholder="0.00"
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold tabular-nums focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ingredients, preparation notes, or serving size"
              className="w-full p-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-medium focus:outline-none focus:border-brand-600 resize-none"
            />
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Image URL (optional)
            </label>
            <input
              type="text"
              value={image}
              onChange={(e) => setImage(e.target.value)}
              placeholder="https://..."
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="flex flex-wrap gap-6 pt-1">
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={available}
                onChange={(e) => setAvailable(e.target.checked)}
                className="rounded"
              />
              Available for ordering
            </label>
            <label className="flex items-center gap-2 text-xs font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={visibleToGuest}
                onChange={(e) => setVisibleToGuest(e.target.checked)}
                className="rounded"
              />
              Visible to QR guests
            </label>
          </div>
        </div>

        <footer className="px-6 py-4 border-t border-slate-200 dark:border-slate-800 flex justify-end gap-3 bg-slate-50 dark:bg-slate-900/50">
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="h-10 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold uppercase cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSaving}
            className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold uppercase cursor-pointer disabled:opacity-60"
          >
            {isSaving
              ? 'Saving...'
              : mode === 'edit'
              ? 'Save Changes'
              : mode === 'duplicate'
              ? 'Create Copy'
              : 'Create Item'}
          </button>
        </footer>
      </form>
    </div>
  );
};
