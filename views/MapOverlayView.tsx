import React, { useState, useRef, useEffect } from 'react';
import { Table, Order, TableStatus } from '../types';

interface MapOverlayViewProps {
  tables: Table[];
  orders: Order[];
  onUpdateTable: (table: Table) => Promise<boolean> | boolean | void;
  canManageFloor?: boolean;
}

export const MapOverlayView: React.FC<MapOverlayViewProps> = ({ tables, orders, onUpdateTable, canManageFloor = true }) => {
  const [localTables, setLocalTables] = useState<Table[]>(tables);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLocalTables(tables);
  }, [tables]);

  const handlePointerDown = (id: string, e: React.PointerEvent) => {
    if (!canManageFloor) return;
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDraggingId(id);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!draggingId || !containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;

    const x = Math.max(0, Math.min(100, ((e.clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((e.clientY - rect.top) / rect.height) * 100));

    setLocalTables(prev =>
      prev.map(t => t.id === draggingId ? { ...t, x, y } : t)
    );
  };

  const handlePointerUp = async (e: React.PointerEvent) => {
    if (!draggingId) return;
    const table = localTables.find(t => t.id === draggingId);
    setDraggingId(null);
    if ((e.target as Element).hasPointerCapture?.(e.pointerId)) {
      (e.target as Element).releasePointerCapture(e.pointerId);
    }

    if (table) {
      setErrorMsg(null);
      try {
        const result = await onUpdateTable(table);
        if (result === false) {
          setLocalTables(tables);
          setErrorMsg('Failed to synchronize table coordinates. Changes reverted.');
        }
      } catch (err: any) {
        console.error('Sync Error (Map Overlay):', err);
        setLocalTables(tables);
        setErrorMsg('Failed to synchronize table coordinates: ' + (err?.message || 'Unknown error'));
      }
    }
  };

  const getTableStatusColor = (status: TableStatus) => {
    switch (status) {
      case TableStatus.AVAILABLE: return 'bg-emerald-50 dark:bg-emerald-950 border-emerald-600 text-emerald-900 dark:text-emerald-100';
      case TableStatus.OCCUPIED: return 'bg-brand-50 dark:bg-brand-950 border-brand-600 text-brand-900 dark:text-[#bef264]';
      case TableStatus.RESERVED: return 'bg-amber-50 dark:bg-amber-950 border-amber-600 text-amber-900 dark:text-amber-100';
      case TableStatus.PENDING_CLEANING: return 'bg-red-50 dark:bg-red-950 border-red-600 text-red-900 dark:text-red-100';
      default: return 'bg-slate-100 dark:bg-slate-800 border-slate-500 text-slate-900 dark:text-slate-100';
    }
  };

  return (
    <div className="h-full min-h-0 w-full relative overflow-hidden flex flex-col gap-3">
      <div className="shrink-0 flex flex-wrap justify-between items-center gap-2 bg-surface p-3 rounded-xl border border-border">
        <div className="min-w-0">
          <h2 className="text-base font-semibold tracking-tight text-[#0e1a13] dark:text-[#f0f5f1] leading-tight truncate">Floor Map Layout</h2>
          <p className="text-xs text-muted-foreground mt-0.5 truncate">
            {canManageFloor ? 'Drag tables to reposition dining stations' : 'Read-only floor layout view'}
          </p>
        </div>
        {errorMsg && (
          <div className="bg-red-50 dark:bg-red-950 border border-red-400 dark:border-red-600 text-red-900 dark:text-red-100 px-3 py-1.5 rounded-lg text-xs font-medium">
            <i className="fas fa-exclamation-triangle mr-1.5"></i> {errorMsg}
          </div>
        )}
      </div>

      <div
        ref={containerRef}
        className="flex-1 min-h-0 w-full bg-surface border border-border border-dashed rounded-xl relative overflow-hidden"
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        {localTables.map(table => {
          const activeOrders = orders.filter(
            o => (o.tableId === table.id || o.tableId === table.number) && o.status !== 'PAID' && o.status !== 'CANCELLED'
          );

          return (
            <div
              key={table.id}
              onPointerDown={(e) => handlePointerDown(table.id, e)}
              className={`absolute w-16 h-16 sm:w-20 sm:h-20 rounded-xl border-2 shadow-sm flex flex-col items-center justify-center transition-shadow select-none
                         ${canManageFloor ? 'cursor-grab active:cursor-grabbing' : 'cursor-default'}
                         ${getTableStatusColor(table.status)}
                         ${draggingId === table.id ? 'shadow-lg scale-105 z-50 opacity-95' : 'hover:shadow-md'}`}
              style={{
                left: `${table.x}%`,
                top: `${table.y}%`,
                transform: 'translate(-50%, -50%)'
              }}
            >
              <span className="font-semibold text-base sm:text-lg tabular-nums leading-none">{table.number}</span>
              <span className="text-[11px] font-medium mt-0.5 tabular-nums">Cap: {table.capacity}</span>
              {activeOrders.length > 0 && (
                <div className="absolute -top-1.5 -right-1.5 bg-brand-600 dark:bg-[#84cc16] text-white dark:text-[#0a140d] min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full text-[11px] font-semibold shadow-sm tabular-nums">
                  {activeOrders.length}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
