import React, { useEffect, useState } from 'react';
import { Table, TableStatus } from '../types';

export interface TableFormPayload {
  id?: string;
  number: string;
  capacity: number;
  zoneId?: string;
  shape: 'CIRCLE' | 'SQUARE' | 'RECTANGLE';
  status: TableStatus;
  x: number;
  y: number;
}

interface TableFormModalProps {
  isOpen: boolean;
  initialTable?: Table | null;
  existingTables: Table[];
  onClose: () => void;
  onSubmit: (payload: TableFormPayload) => Promise<boolean> | boolean | void;
}

export const TableFormModal: React.FC<TableFormModalProps> = ({
  isOpen,
  initialTable,
  existingTables,
  onClose,
  onSubmit,
}) => {
  const [number, setNumber] = useState('');
  const [capacity, setCapacity] = useState('4');
  const [zoneId, setZoneId] = useState('');
  const [shape, setShape] = useState<'CIRCLE' | 'SQUARE' | 'RECTANGLE'>('SQUARE');
  const [status, setStatus] = useState<TableStatus>(TableStatus.AVAILABLE);
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const isEdit = Boolean(initialTable);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (initialTable) {
      setNumber(initialTable.number || '');
      setCapacity(String(initialTable.capacity ?? 4));
      setZoneId(initialTable.zoneId || '');
      setShape(initialTable.shape || 'SQUARE');
      setStatus(initialTable.status || TableStatus.AVAILABLE);
    } else {
      const nextIndex = existingTables.length + 1;
      setNumber(String(nextIndex));
      setCapacity('4');
      setZoneId('');
      setShape('SQUARE');
      setStatus(TableStatus.AVAILABLE);
    }
  }, [isOpen, initialTable, existingTables.length]);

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

    const trimmedNumber = number.trim();
    if (!trimmedNumber) {
      setError('Table number or label is required.');
      return;
    }

    const isDuplicate = existingTables.some(
      (t) =>
        t.id !== initialTable?.id &&
        t.number.trim().toLowerCase() === trimmedNumber.toLowerCase()
    );
    if (isDuplicate) {
      setError(`Table "${trimmedNumber}" already exists in this branch.`);
      return;
    }

    const parsedCapacity = Number(capacity);
    if (!Number.isFinite(parsedCapacity) || !Number.isInteger(parsedCapacity) || parsedCapacity <= 0) {
      setError('Seating capacity must be a positive whole number.');
      return;
    }

    setError(null);
    setIsSaving(true);
    try {
      const defaultPos = existingTables.length;
      const fallbackX = Math.min(90, 15 + (defaultPos % 5) * 18);
      const fallbackY = Math.min(90, 15 + Math.floor(defaultPos / 5) * 20);
      const ok = await onSubmit({
        id: initialTable?.id,
        number: trimmedNumber,
        capacity: parsedCapacity,
        zoneId: zoneId.trim() || undefined,
        shape,
        status,
        x: initialTable ? initialTable.x : fallbackX,
        y: initialTable ? initialTable.y : fallbackY,
      });
      if (ok !== false) {
        onClose();
      }
    } catch (err: any) {
      setError(err?.message || 'Failed to save table.');
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[650] flex items-center justify-center p-4 sm:p-6">
      <div
        className="absolute inset-0 bg-slate-950/80 backdrop-blur-sm"
        onClick={() => !isSaving && onClose()}
      />
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-slate-900 rounded-3xl shadow-2xl w-full max-w-md relative z-10 overflow-hidden border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white"
      >
        <header className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex justify-between items-center bg-slate-50 dark:bg-slate-900/50">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight">
              {isEdit ? `Edit Station ${initialTable?.number}` : 'Add Table'}
            </h3>
            <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {isEdit
                ? 'Update station label, capacity, section, and status'
                : 'Add a new dining table or station to the floor'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer disabled:opacity-50"
            aria-label="Close table form"
          >
            <i className="fas fa-times" />
          </button>
        </header>

        <div className="p-6 space-y-4">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
              {error}
            </div>
          )}

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Number / Label *
              </label>
              <input
                type="text"
                required
                value={number}
                onChange={(e) => setNumber(e.target.value)}
                placeholder="e.g. 12 or P1"
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Capacity *
              </label>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={capacity}
                onChange={(e) => setCapacity(e.target.value)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold tabular-nums focus:outline-none focus:border-brand-600"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              Section / Zone (optional)
            </label>
            <input
              type="text"
              value={zoneId}
              onChange={(e) => setZoneId(e.target.value)}
              placeholder="e.g. Main Hall, Patio, VIP"
              className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Shape
              </label>
              <select
                value={shape}
                onChange={(e) => setShape(e.target.value as 'CIRCLE' | 'SQUARE' | 'RECTANGLE')}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
              >
                <option value="SQUARE">Square</option>
                <option value="CIRCLE">Circle</option>
                <option value="RECTANGLE">Rectangle</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                Status
              </label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as TableStatus)}
                className="w-full h-11 px-3 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-sm font-semibold focus:outline-none focus:border-brand-600"
              >
                <option value={TableStatus.AVAILABLE}>Available</option>
                <option value={TableStatus.OCCUPIED}>Occupied</option>
                <option value={TableStatus.RESERVED}>Reserved</option>
                <option value={TableStatus.PENDING_CLEANING}>Clean Pending</option>
                <option value={TableStatus.MAINTENANCE}>Out of Service</option>
              </select>
            </div>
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
            {isSaving ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Table'}
          </button>
        </footer>
      </form>
    </div>
  );
};
