import React, { useEffect, useMemo, useState } from 'react';
import { Ingredient, Role } from '../types';
import {
  InventoryReceiptDoc,
  InventoryReceiptStatus,
  PurchaseOrderDoc,
} from '../types/firestoreSchema';
import { firestore } from '../services/firestoreService';
import { GoodsReceivingService } from '../services/goodsReceivingService';

interface GoodsReceivingPanelProps {
  organizationId?: string;
  organizationName?: string;
  userId?: string;
  currentUserRole?: Role;
  ingredients: Ingredient[];
  mockMode?: boolean;
}

const MANAGER_ROLES = ['system_admin', 'owner', 'manager'];

const RECEIPT_BADGE_MAP: Record<InventoryReceiptStatus, string> = {
  DRAFT: 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-600',
  RECEIVED: 'bg-sky-50 dark:bg-sky-950/50 text-sky-800 dark:text-sky-200 border-sky-300 dark:border-sky-600/60',
  POSTED: 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200 border-emerald-300 dark:border-emerald-600/60',
  CANCELLED: 'bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200 border-rose-300 dark:border-rose-600/60',
};

interface EditReceiptLineDraft {
  inventoryItemId: string;
  inventoryItemName: string;
  unit: string;
  orderedQuantity: number;
  originalReceivedQuantity: number;
  receivedQuantity: string;
  unitCost: string;
}

function roundQty(value: number): number {
  return Math.round(value * 10000) / 10000;
}

function roundMoney(value: number): number {
  return Math.round(value * 100) / 100;
}

function formatEtb(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `ETB ${safe.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatDate(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatDateTime(ts?: number): string {
  if (!ts || !Number.isFinite(ts)) return '—';
  return new Date(ts).toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function generateReceiptNumber(existing: InventoryReceiptDoc[]): string {
  const year = new Date().getFullYear();
  const prefix = `GRN-${year}-`;
  const maxSeq = existing.reduce((max, rec) => {
    if (!rec.receiptNumber?.startsWith(prefix)) return max;
    const parsed = Number.parseInt(rec.receiptNumber.slice(prefix.length), 10);
    return Number.isFinite(parsed) && parsed > max ? parsed : max;
  }, 0);
  return `${prefix}${String(maxSeq + 1).padStart(4, '0')}`;
}

function escapeCsvCell(value: unknown): string {
  const str = String(value ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const GoodsReceivingPanel: React.FC<GoodsReceivingPanelProps> = ({
  organizationId,
  organizationName,
  userId,
  currentUserRole,
  ingredients,
  mockMode = false,
}) => {
  const canManage = MANAGER_ROLES.includes(currentUserRole || '');

  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrderDoc[]>([]);
  const [receipts, setReceipts] = useState<InventoryReceiptDoc[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Receive Full PO Modal
  const [receivingPo, setReceivingPo] = useState<PurchaseOrderDoc | null>(null);
  const [receiveNumber, setReceiveNumber] = useState('');
  const [receiveNotes, setReceiveNotes] = useState('');
  const [receiveError, setReceiveError] = useState<string | null>(null);
  const [isReceiving, setIsReceiving] = useState(false);

  // Edit Posted Receipt Modal
  const [editingReceipt, setEditingReceipt] = useState<InventoryReceiptDoc | null>(null);
  const [editLines, setEditLines] = useState<EditReceiptLineDraft[]>([]);
  const [editNotes, setEditNotes] = useState('');
  const [editError, setEditError] = useState<string | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // Print / Inspect Receipt Modal
  const [printReceipt, setPrintReceipt] = useState<InventoryReceiptDoc | null>(null);

  const ingredientById = useMemo(
    () => new Map(ingredients.map((ing) => [ing.id, ing])),
    [ingredients]
  );

  const poById = useMemo(
    () => new Map(purchaseOrders.map((po) => [po.id, po])),
    [purchaseOrders]
  );

  useEffect(() => {
    if (mockMode || !organizationId) {
      setPurchaseOrders([]);
      setReceipts([]);
      setLoading(false);
      setLoadError(null);
      return;
    }

    setLoading(true);
    setLoadError(null);

    const unsubOrders = firestore.purchaseOrders.subscribe(
      organizationId,
      (docs) => {
        setPurchaseOrders(docs);
      },
      (err) => {
        console.error('Failed to subscribe to purchase orders in Goods Receiving:', err);
        setLoadError(err?.message || 'Unable to load purchase orders.');
      }
    );

    const unsubReceipts = firestore.inventoryReceipts.subscribe(
      organizationId,
      (docs) => {
        const sorted = [...docs].sort(
          (a, b) => (b.receivedAt || b.createdAt || 0) - (a.receivedAt || a.createdAt || 0)
        );
        setReceipts(sorted);
        setLoading(false);
        setLoadError(null);
      },
      (err) => {
        console.error('Failed to subscribe to inventory receipts:', err);
        setLoadError(err?.message || 'Unable to load goods receipts from Firestore.');
        setLoading(false);
      }
    );

    return () => {
      unsubOrders();
      unsubReceipts();
    };
  }, [organizationId, mockMode]);

  useEffect(() => {
    if (!receivingPo && !editingReceipt && !printReceipt) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (receivingPo && !isReceiving) setReceivingPo(null);
        else if (editingReceipt && !isSavingEdit) setEditingReceipt(null);
        else if (printReceipt) setPrintReceipt(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [receivingPo, editingReceipt, printReceipt, isReceiving, isSavingEdit]);

  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(null), 4500);
    return () => window.clearTimeout(timer);
  }, [feedback]);

  const approvedPos = useMemo(
    () =>
      purchaseOrders
        .filter((po) => po.status === 'APPROVED')
        .sort((a, b) => (b.orderDate || b.createdAt || 0) - (a.orderDate || a.createdAt || 0)),
    [purchaseOrders]
  );

  const filteredReceipts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return receipts;
    return receipts.filter((rec) => {
      const poNumber = poById.get(rec.purchaseOrderId)?.poNumber || '';
      const haystack = [
        rec.receiptNumber,
        poNumber,
        rec.supplierName,
        rec.notes,
        ...(rec.lineItems || []).map((li) => li.inventoryItemName),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [receipts, searchQuery, poById]);

  const stats = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const todayMs = startOfToday.getTime();

    const totalValue = roundMoney(
      receipts.reduce(
        (sum, rec) => sum + (Number.isFinite(rec.totalReceivedCost) ? rec.totalReceivedCost : 0),
        0
      )
    );
    const todayCount = receipts.filter((rec) => (rec.receivedAt || rec.createdAt || 0) >= todayMs).length;
    return {
      awaitingCount: approvedPos.length,
      totalReceipts: receipts.length,
      totalValue,
      todayCount,
    };
  }, [approvedPos, receipts]);

  const openReceiveModal = (po: PurchaseOrderDoc) => {
    if (!canManage) return;
    setReceivingPo(po);
    setReceiveNumber(generateReceiptNumber(receipts));
    setReceiveNotes('');
    setReceiveError(null);
  };

  const handleConfirmReceiveFullPo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!receivingPo || !canManage || isReceiving) return;

    const trimmedNumber = receiveNumber.trim().toUpperCase();
    if (!trimmedNumber) {
      setReceiveError('Receipt number is required.');
      return;
    }

    if (!receivingPo.lineItems || receivingPo.lineItems.length === 0) {
      setReceiveError('This purchase order has no line items to receive.');
      return;
    }

    setIsReceiving(true);
    setReceiveError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        const now = Date.now();
        const receiptLines = receivingPo.lineItems.map((li) => {
          const ing = ingredientById.get(li.inventoryItemId);
          const prev = ing ? ing.stock : 0;
          return {
            inventoryItemId: li.inventoryItemId,
            inventoryItemName: li.inventoryItemName,
            unit: li.unit,
            orderedQuantity: li.quantity,
            receivedQuantity: li.quantity,
            unitCost: li.unitCost,
            lineCost: roundMoney(li.quantity * li.unitCost),
            previousStock: prev,
            newStock: ing ? roundQty(prev + li.quantity) : 0,
            varianceQuantity: 0,
          };
        });
        const totalCost = roundMoney(receiptLines.reduce((sum, li) => sum + li.lineCost, 0));
        const mockReceipt: InventoryReceiptDoc = {
          id: `mock_grn_${now}`,
          organizationId: organizationId || 'mock',
          receiptNumber: trimmedNumber,
          purchaseOrderId: receivingPo.id,
          supplierId: receivingPo.supplierId,
          supplierName: receivingPo.supplierName,
          status: 'POSTED',
          receivedAt: now,
          receivedBy: actorId,
          postedAt: now,
          postedBy: actorId,
          totalReceivedCost: totalCost,
          ...(receiveNotes.trim() ? { notes: receiveNotes.trim() } : {}),
          lineItems: receiptLines,
          createdAt: now,
          createdBy: actorId,
          updatedAt: now,
          updatedBy: actorId,
        };
        setReceipts((prev) => [mockReceipt, ...prev]);
        setPurchaseOrders((prev) =>
          prev.map((po) => (po.id === receivingPo.id ? { ...po, status: 'RECEIVED' } : po))
        );
        setFeedback({ type: 'success', message: `Received ${trimmedNumber} (mock session).` });
        setReceivingPo(null);
        return;
      }

      if (!organizationId) {
        setReceiveError('No active organization selected.');
        return;
      }

      await GoodsReceivingService.receiveGoods({
        organizationId,
        purchaseOrderId: receivingPo.id,
        userId: actorId,
        receiptNumber: trimmedNumber,
        notes: receiveNotes.trim() || undefined,
        lineItems: receivingPo.lineItems.map((li) => ({
          inventoryItemId: li.inventoryItemId,
          receivedQuantity: li.quantity,
        })),
      });

      setFeedback({
        type: 'success',
        message: `Receipt ${trimmedNumber} posted and stock updated for ${receivingPo.poNumber}.`,
      });
      setReceivingPo(null);
    } catch (err: any) {
      console.error('Failed to receive PO:', err);
      setReceiveError(err?.message || 'Failed to post goods receipt. Check permissions and try again.');
    } finally {
      setIsReceiving(false);
    }
  };

  const openEditReceiptModal = (rec: InventoryReceiptDoc) => {
    if (!canManage) return;
    setEditingReceipt(rec);
    setEditNotes(rec.notes || '');
    setEditLines(
      (rec.lineItems || []).map((li) => ({
        inventoryItemId: li.inventoryItemId,
        inventoryItemName: li.inventoryItemName,
        unit: li.unit,
        orderedQuantity: li.orderedQuantity,
        originalReceivedQuantity: li.receivedQuantity,
        receivedQuantity: String(li.receivedQuantity),
        unitCost: String(li.unitCost),
      }))
    );
    setEditError(null);
  };

  const updateEditLine = (itemId: string, field: 'receivedQuantity' | 'unitCost', value: string) => {
    setEditLines((prev) =>
      prev.map((li) => (li.inventoryItemId === itemId ? { ...li, [field]: value } : li))
    );
  };

  const handleSaveReceiptEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingReceipt || !canManage || isSavingEdit) return;

    const normalized: Array<{ inventoryItemId: string; receivedQuantity: number; unitCost: number }> = [];
    for (let i = 0; i < editLines.length; i += 1) {
      const li = editLines[i];
      const qty = Number(li.receivedQuantity);
      const cost = Number(li.unitCost);
      if (!Number.isFinite(qty) || qty < 0) {
        setEditError(`${li.inventoryItemName}: Received quantity must be 0 or greater.`);
        return;
      }
      if (!Number.isFinite(cost) || cost < 0) {
        setEditError(`${li.inventoryItemName}: Unit cost must be 0 or greater.`);
        return;
      }
      normalized.push({
        inventoryItemId: li.inventoryItemId,
        receivedQuantity: roundQty(qty),
        unitCost: roundMoney(cost),
      });
    }

    setIsSavingEdit(true);
    setEditError(null);

    try {
      const actorId = userId || 'system';
      if (mockMode) {
        const lookup = new Map(normalized.map((li) => [li.inventoryItemId, li]));
        setReceipts((prev) =>
          prev.map((rec) => {
            if (rec.id !== editingReceipt.id) return rec;
            let totalCost = 0;
            const updatedLines = (rec.lineItems || []).map((oldLi) => {
              const next = lookup.get(oldLi.inventoryItemId);
              const qty = next ? next.receivedQuantity : oldLi.receivedQuantity;
              const cost = next ? next.unitCost : oldLi.unitCost;
              const lineCost = roundMoney(qty * cost);
              totalCost = roundMoney(totalCost + lineCost);
              return {
                ...oldLi,
                receivedQuantity: qty,
                unitCost: cost,
                lineCost,
                varianceQuantity: roundQty(qty - oldLi.orderedQuantity),
              };
            });
            return {
              ...rec,
              notes: editNotes.trim(),
              lineItems: updatedLines,
              totalReceivedCost: totalCost,
              updatedAt: Date.now(),
              updatedBy: actorId,
            };
          })
        );
        setFeedback({ type: 'success', message: `Updated ${editingReceipt.receiptNumber} (mock session).` });
        setEditingReceipt(null);
        return;
      }

      if (!organizationId) {
        setEditError('No active organization selected.');
        return;
      }

      await GoodsReceivingService.updatePostedReceipt({
        organizationId,
        receiptId: editingReceipt.id,
        userId: actorId,
        notes: editNotes.trim(),
        lineItems: normalized,
      });

      setFeedback({
        type: 'success',
        message: `Receipt ${editingReceipt.receiptNumber} updated and inventory stock deltas synced.`,
      });
      setEditingReceipt(null);
    } catch (err: any) {
      console.error('Failed to update posted receipt:', err);
      setEditError(err?.message || 'Failed to update receipt. Check stock balances and permissions.');
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleExportCsv = () => {
    if (filteredReceipts.length === 0) return;
    const headers = [
      'Receipt Number',
      'PO Number',
      'Supplier',
      'Status',
      'Received Date',
      'Item',
      'Unit',
      'Ordered Qty',
      'Received Qty',
      'Variance',
      'Unit Cost (ETB)',
      'Line Cost (ETB)',
      'Previous Stock',
      'New Stock',
      'Receipt Total (ETB)',
      'Notes',
    ];
    const rows: string[] = [headers.map(escapeCsvCell).join(',')];

    for (const rec of filteredReceipts) {
      const poNum = poById.get(rec.purchaseOrderId)?.poNumber || rec.purchaseOrderId;
      const lines = rec.lineItems || [];
      if (lines.length === 0) {
        rows.push(
          [
            rec.receiptNumber,
            poNum,
            rec.supplierName,
            rec.status,
            formatDate(rec.receivedAt),
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            rec.totalReceivedCost,
            rec.notes || '',
          ]
            .map(escapeCsvCell)
            .join(',')
        );
      } else {
        for (const li of lines) {
          rows.push(
            [
              rec.receiptNumber,
              poNum,
              rec.supplierName,
              rec.status,
              formatDate(rec.receivedAt),
              li.inventoryItemName,
              li.unit,
              li.orderedQuantity,
              li.receivedQuantity,
              li.varianceQuantity,
              li.unitCost,
              li.lineCost,
              li.previousStock,
              li.newStock,
              rec.totalReceivedCost,
              rec.notes || '',
            ]
              .map(escapeCsvCell)
              .join(',')
          );
        }
      }
    }

    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    link.href = url;
    link.setAttribute('download', `goods-receipts-${dateStamp}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    setFeedback({ type: 'success', message: `Exported ${filteredReceipts.length} receipt(s) to CSV.` });
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-top-4 duration-300">
      <div className="bg-white dark:bg-slate-900 p-6 md:p-8 rounded-[3rem] shadow-premium border border-slate-100 dark:border-slate-800 space-y-6 print:hidden">
        {/* Header */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-2xl font-black text-slate-900 dark:text-white tracking-tighter uppercase mb-1 flex items-center gap-3">
              <i className="fas fa-truck-loading text-brand-500"></i>
              Goods Receiving Engine
            </h3>
            <p className="text-[10px] uppercase font-bold tracking-widest text-slate-400">
              Receive Approved Purchase Orders &amp; Auto-Update Inventory Stock
              {mockMode ? ' · Mock Mode (Local Session Only)' : ''}
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            {!canManage && (
              <span className="px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-widest bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700">
                <i className="fas fa-eye mr-1.5"></i>Read-Only
              </span>
            )}
            <button
              type="button"
              disabled={filteredReceipts.length === 0}
              onClick={handleExportCsv}
              className="px-4 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 flex items-center gap-2"
            >
              <i className="fas fa-file-csv text-emerald-600 dark:text-emerald-400"></i>
              Export CSV
            </button>
          </div>
        </div>

        {/* Feedback */}
        {feedback && (
          <div
            className={`px-4 py-3 rounded-2xl border text-xs font-bold flex items-center justify-between gap-3 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200'
            }`}
          >
            <span>
              <i className={`fas ${feedback.type === 'success' ? 'fa-check-circle' : 'fa-circle-exclamation'} mr-2`}></i>
              {feedback.message}
            </span>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="opacity-70 hover:opacity-100"
              aria-label="Dismiss notification"
            >
              <i className="fas fa-times"></i>
            </button>
          </div>
        )}

        {loadError && (
          <div className="px-4 py-3 rounded-2xl border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
            <i className="fas fa-triangle-exclamation mr-2"></i>
            {loadError}
          </div>
        )}

        {/* KPI strip */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Awaiting Receipt</p>
            <p className="text-2xl font-black text-amber-600 dark:text-amber-400 mt-1">{stats.awaitingCount}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total Receipts</p>
            <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{stats.totalReceipts}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Received Today</p>
            <p className="text-2xl font-black text-brand-600 dark:text-brand-400 mt-1">{stats.todayCount}</p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800">
            <p className="text-[9px] font-black uppercase tracking-widest text-slate-400">Total Received Value</p>
            <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-1">
              {formatEtb(stats.totalValue)}
            </p>
          </div>
        </div>

        {/* Pending Approved POs */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <h4 className="text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center gap-2">
            <i className="fas fa-boxes-packing text-amber-500"></i>
            Approved Purchase Orders Awaiting Receipt ({approvedPos.length})
          </h4>

          {loading ? (
            <div className="py-8 text-center text-slate-400">
              <i className="fas fa-spinner fa-spin text-xl mb-2"></i>
              <p className="text-[10px] font-black uppercase tracking-widest">Loading deliveries...</p>
            </div>
          ) : approvedPos.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl">
              <i className="fas fa-boxes-packing text-4xl mb-3 text-slate-300 dark:text-slate-700"></i>
              <p className="text-xs font-black uppercase tracking-[0.2em] text-slate-600 dark:text-slate-300">
                No Pending Deliveries
              </p>
              <p className="mt-1 text-xs text-slate-400 max-w-sm">
                Approve a purchase order in the Purchase Orders tab to receive it into stock here.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {approvedPos.map((po) => (
                <div
                  key={po.id}
                  className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <div className="font-black text-base text-slate-900 dark:text-white">{po.poNumber}</div>
                      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mt-0.5">
                        {po.supplierName}
                      </div>
                      <div className="text-[11px] text-slate-400 mt-1">
                        Ordered: {formatDate(po.orderDate)} · ETA: {formatDate(po.expectedDeliveryDate)}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-black text-slate-900 dark:text-white">
                        {formatEtb(po.totalAmount)}
                      </div>
                      <div className="text-[10px] font-bold text-slate-400 uppercase tracking-wider mt-0.5">
                        {(po.lineItems || []).length} line{(po.lineItems || []).length === 1 ? '' : 's'}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(po.lineItems || []).slice(0, 4).map((li, idx) => (
                      <span
                        key={`${li.inventoryItemId}_${idx}`}
                        className="px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[10px] font-bold text-slate-600 dark:text-slate-300"
                      >
                        {li.inventoryItemName}: {li.quantity} {li.unit}
                      </span>
                    ))}
                    {(po.lineItems || []).length > 4 && (
                      <span className="px-2.5 py-1 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-[10px] font-bold text-slate-500">
                        +{(po.lineItems || []).length - 4} more
                      </span>
                    )}
                  </div>

                  {canManage && (
                    <div className="flex justify-end">
                      <button
                        type="button"
                        onClick={() => openReceiveModal(po)}
                        className="px-5 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 flex items-center gap-2"
                      >
                        <i className="fas fa-check-double"></i>
                        Receive Full Order
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Receipt History */}
        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <h4 className="text-xs font-black uppercase tracking-widest text-slate-500 dark:text-slate-400 flex items-center gap-2">
              <i className="fas fa-clock-rotate-left text-emerald-500"></i>
              Posted Receipts History ({filteredReceipts.length})
            </h4>
            <div className="relative flex-1 max-w-sm">
              <i className="fas fa-search absolute left-4 top-1/2 -translate-y-1/2 text-slate-400 text-xs"></i>
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search GRN #, PO #, supplier, or item..."
                className="w-full pl-10 pr-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-brand-500/40"
              />
            </div>
          </div>

          {!loading && filteredReceipts.length === 0 ? (
            <div className="py-12 text-center border border-dashed border-slate-200 dark:border-slate-800 rounded-3xl text-slate-400">
              <p className="text-xs font-black uppercase tracking-widest">
                {receipts.length === 0 ? 'No Goods Receipts Recorded Yet' : 'No Matching Receipts'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 dark:border-slate-800 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <th className="py-3 px-4">GRN #</th>
                    <th className="py-3 px-4">PO #</th>
                    <th className="py-3 px-4">Supplier</th>
                    <th className="py-3 px-4">Received</th>
                    <th className="py-3 px-4">Lines</th>
                    <th className="py-3 px-4">Total</th>
                    <th className="py-3 px-4">Status</th>
                    <th className="py-3 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {filteredReceipts.map((rec) => {
                    const poNumber = poById.get(rec.purchaseOrderId)?.poNumber || rec.purchaseOrderId.slice(0, 8);
                    return (
                      <tr key={rec.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors">
                        <td className="py-4 px-4 font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {rec.receiptNumber}
                        </td>
                        <td className="py-4 px-4 font-semibold text-slate-600 dark:text-slate-300 whitespace-nowrap">
                          {poNumber}
                        </td>
                        <td className="py-4 px-4 text-slate-700 dark:text-slate-300">{rec.supplierName}</td>
                        <td className="py-4 px-4 text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {formatDate(rec.receivedAt)}
                        </td>
                        <td className="py-4 px-4 text-slate-600 dark:text-slate-300">
                          {(rec.lineItems || []).length}
                        </td>
                        <td className="py-4 px-4 font-black text-slate-900 dark:text-white whitespace-nowrap">
                          {formatEtb(rec.totalReceivedCost)}
                        </td>
                        <td className="py-4 px-4">
                          <span
                            className={`inline-flex items-center px-2.5 py-1 rounded-xl border text-[10px] font-black uppercase tracking-widest ${
                              RECEIPT_BADGE_MAP[rec.status] || RECEIPT_BADGE_MAP.POSTED
                            }`}
                          >
                            {rec.status}
                          </span>
                        </td>
                        <td className="py-4 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setPrintReceipt(rec)}
                              className="px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 text-[10px] font-black uppercase tracking-wider hover:bg-slate-100 dark:hover:bg-slate-800"
                              title="View or print receipt"
                            >
                              <i className="fas fa-print mr-1"></i>Print
                            </button>
                            {canManage && (
                              <button
                                type="button"
                                onClick={() => openEditReceiptModal(rec)}
                                className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                                title="Edit posted receipt"
                              >
                                <i className="fas fa-pen text-[11px]"></i>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Receive Full PO Modal */}
      {receivingPo && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isReceiving) setReceivingPo(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-2xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  Receive {receivingPo.poNumber} in Full
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  {receivingPo.supplierName} · Updates ingredient stock immediately
                </p>
              </div>
              <button
                type="button"
                disabled={isReceiving}
                onClick={() => setReceivingPo(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleConfirmReceiveFullPo} className="p-6 space-y-5">
              {receiveError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  <i className="fas fa-circle-exclamation mr-2"></i>
                  {receiveError}
                </div>
              )}

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Receipt Number (GRN) *
                </label>
                <input
                  type="text"
                  required
                  value={receiveNumber}
                  onChange={(e) => setReceiveNumber(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <div className="border border-slate-100 dark:border-slate-800 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] font-black uppercase tracking-widest text-slate-400">
                    <tr>
                      <th className="py-2.5 px-4">Item</th>
                      <th className="py-2.5 px-4 text-right">Qty</th>
                      <th className="py-2.5 px-4 text-right">Stock Update</th>
                      <th className="py-2.5 px-4 text-right">Cost</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {(receivingPo.lineItems || []).map((li, idx) => {
                      const ing = ingredientById.get(li.inventoryItemId);
                      const isTracked = Boolean(ing) && !li.inventoryItemId.startsWith('custom_');
                      const prev = ing ? ing.stock : 0;
                      const next = roundQty(prev + li.quantity);
                      return (
                        <tr key={`${li.inventoryItemId}_${idx}`}>
                          <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white">
                            {li.inventoryItemName}
                            {!isTracked && (
                              <span className="block text-[10px] font-bold text-slate-400">
                                Custom item (no stock link)
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-300">
                            {li.quantity} {li.unit}
                          </td>
                          <td className="py-3 px-4 text-right">
                            {isTracked ? (
                              <span className="font-bold text-emerald-700 dark:text-emerald-300">
                                {prev} → {next} {li.unit}
                              </span>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white">
                            {formatEtb(li.totalCost)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-950 border-t border-slate-100 dark:border-slate-800">
                    <tr>
                      <td colSpan={3} className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-500">
                        Total Receipt Value
                      </td>
                      <td className="py-3 px-4 text-right font-black text-slate-900 dark:text-white">
                        {formatEtb(receivingPo.totalAmount)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Delivery Notes
                </label>
                <textarea
                  rows={2}
                  value={receiveNotes}
                  onChange={(e) => setReceiveNotes(e.target.value)}
                  placeholder="Condition of delivery, driver name, invoice reference..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isReceiving}
                  onClick={() => setReceivingPo(null)}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isReceiving}
                  className="px-6 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
                >
                  {isReceiving && <i className="fas fa-spinner fa-spin"></i>}
                  Post Receipt &amp; Update Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Posted Receipt Modal */}
      {editingReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:hidden"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSavingEdit) setEditingReceipt(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl">
            <div className="flex items-center justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800">
              <div>
                <h4 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
                  Edit Posted Receipt {editingReceipt.receiptNumber}
                </h4>
                <p className="text-[10px] font-bold uppercase tracking-widest text-slate-400 mt-0.5">
                  Quantity changes adjust inventory stock by the exact delta with an audit log entry
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingEdit}
                onClick={() => setEditingReceipt(null)}
                className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                aria-label="Close modal"
              >
                <i className="fas fa-times"></i>
              </button>
            </div>

            <form onSubmit={handleSaveReceiptEdit} className="p-6 space-y-5">
              {editError && (
                <div className="px-4 py-3 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-bold">
                  <i className="fas fa-circle-exclamation mr-2"></i>
                  {editError}
                </div>
              )}

              <div className="space-y-2.5">
                {editLines.map((li) => {
                  const qty = Number(li.receivedQuantity);
                  const cost = Number(li.unitCost);
                  const delta = Number.isFinite(qty) ? roundQty(qty - li.originalReceivedQuantity) : 0;
                  const lineTotal =
                    Number.isFinite(qty) && Number.isFinite(cost) && qty >= 0 && cost >= 0
                      ? roundMoney(qty * cost)
                      : 0;
                  return (
                    <div
                      key={li.inventoryItemId}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
                    >
                      <div className="md:col-span-4">
                        <div className="font-bold text-xs text-slate-900 dark:text-white">
                          {li.inventoryItemName}
                        </div>
                        <div className="text-[10px] text-slate-400">
                          Ordered: {li.orderedQuantity} {li.unit} · Prev Received: {li.originalReceivedQuantity}{' '}
                          {li.unit}
                        </div>
                      </div>
                      <div className="md:col-span-3">
                        <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Received Qty ({li.unit})
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="any"
                          value={li.receivedQuantity}
                          onChange={(e) => updateEditLine(li.inventoryItemId, 'receivedQuantity', e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-2">
                        <label className="block text-[9px] font-black uppercase tracking-wider text-slate-400 mb-1">
                          Unit Cost
                        </label>
                        <input
                          type="number"
                          min={0}
                          step="0.01"
                          value={li.unitCost}
                          onChange={(e) => updateEditLine(li.inventoryItemId, 'unitCost', e.target.value)}
                          className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white"
                        />
                      </div>
                      <div className="md:col-span-3 text-right pb-1">
                        <div className="text-xs font-black text-slate-900 dark:text-white">
                          {formatEtb(lineTotal)}
                        </div>
                        {delta !== 0 && (
                          <div
                            className={`text-[10px] font-bold ${
                              delta > 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            Stock delta: {delta > 0 ? `+${delta}` : delta} {li.unit}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div>
                <label className="block text-[10px] font-black uppercase tracking-widest text-slate-500 mb-1.5">
                  Notes
                </label>
                <textarea
                  rows={2}
                  value={editNotes}
                  onChange={(e) => setEditNotes(e.target.value)}
                  placeholder="Reason for adjustment or updated delivery note..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-500/40"
                />
              </div>

              <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  disabled={isSavingEdit}
                  onClick={() => setEditingReceipt(null)}
                  className="px-5 py-2.5 rounded-2xl border border-slate-200 dark:border-slate-700 text-[10px] font-black uppercase tracking-widest text-slate-600 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingEdit}
                  className="px-6 py-2.5 rounded-2xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
                >
                  {isSavingEdit && <i className="fas fa-spinner fa-spin"></i>}
                  Save Changes &amp; Sync Stock
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Receipt Modal */}
      {printReceipt && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm print:static print:inset-auto print:bg-white print:p-0 print:block print:backdrop-blur-none"
          onClick={(e) => {
            if (e.target === e.currentTarget) setPrintReceipt(null);
          }}
        >
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-[2rem] w-full max-w-3xl max-h-[90vh] overflow-y-auto shadow-2xl print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:shadow-none print:border-0 print:bg-white print:text-black">
            <div className="flex items-start justify-between px-6 py-5 border-b border-slate-100 dark:border-slate-800 print:border-slate-300">
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-brand-600 dark:text-brand-400 print:text-slate-500">
                  {organizationName || 'Rest_Menu'} · Goods Received Note
                </p>
                <h4 className="text-2xl font-black uppercase tracking-tight text-slate-900 dark:text-white print:text-black mt-0.5">
                  {printReceipt.receiptNumber}
                </h4>
              </div>
              <div className="flex items-center gap-2 print:hidden">
                <button
                  type="button"
                  onClick={handlePrint}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-brand-500 text-white dark:text-slate-950 text-[10px] font-black uppercase tracking-widest flex items-center gap-2"
                >
                  <i className="fas fa-print"></i>Print
                </button>
                <button
                  type="button"
                  onClick={() => setPrintReceipt(null)}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white"
                  aria-label="Close modal"
                >
                  <i className="fas fa-times"></i>
                </button>
              </div>
            </div>

            <div className="p-6 space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs">
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Supplier
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {printReceipt.supplierName}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Purchase Order
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {poById.get(printReceipt.purchaseOrderId)?.poNumber || printReceipt.purchaseOrderId}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Received At
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white print:text-black">
                    {formatDateTime(printReceipt.receivedAt)}
                  </span>
                </div>
                <div>
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">
                    Status
                  </span>
                  <span className="font-bold text-emerald-700 dark:text-emerald-300 print:text-black">
                    {printReceipt.status}
                  </span>
                </div>
              </div>

              <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden print:border-slate-300 print:rounded-none">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] font-black uppercase tracking-widest text-slate-400 print:bg-slate-100 print:text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4">Item</th>
                      <th className="py-2.5 px-4 text-right">Ordered</th>
                      <th className="py-2.5 px-4 text-right">Received</th>
                      <th className="py-2.5 px-4 text-right">Stock</th>
                      <th className="py-2.5 px-4 text-right">Unit Cost</th>
                      <th className="py-2.5 px-4 text-right">Line Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800 print:divide-slate-200">
                    {(printReceipt.lineItems || []).map((li, idx) => (
                      <tr key={`${li.inventoryItemId}_${idx}`}>
                        <td className="py-3 px-4 font-semibold text-slate-900 dark:text-white print:text-black">
                          {li.inventoryItemName}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-300 print:text-black">
                          {li.orderedQuantity} {li.unit}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white print:text-black">
                          {li.receivedQuantity} {li.unit}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-500 dark:text-slate-400 print:text-black">
                          {li.inventoryItemId.startsWith('custom_')
                            ? '—'
                            : `${li.previousStock} → ${li.newStock}`}
                        </td>
                        <td className="py-3 px-4 text-right text-slate-600 dark:text-slate-300 print:text-black">
                          {formatEtb(li.unitCost)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 dark:text-white print:text-black">
                          {formatEtb(li.lineCost)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot className="bg-slate-50 dark:bg-slate-950 border-t border-slate-200 dark:border-slate-800 print:bg-slate-100 print:border-slate-300">
                    <tr>
                      <td colSpan={5} className="py-3 px-4 text-right text-[10px] font-black uppercase tracking-widest text-slate-500 print:text-slate-700">
                        Total Received Cost
                      </td>
                      <td className="py-3 px-4 text-right font-black text-slate-900 dark:text-white print:text-black">
                        {formatEtb(printReceipt.totalReceivedCost)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>

              {printReceipt.notes && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 print:bg-white print:border-slate-300 print:text-black">
                  <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block mb-1">
                    Notes
                  </span>
                  {printReceipt.notes}
                </div>
              )}

              <div className="grid grid-cols-2 gap-8 pt-8 text-[10px] font-black uppercase tracking-widest text-slate-400">
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2">Received By</div>
                <div className="border-t border-slate-300 dark:border-slate-700 pt-2">Verified By (Manager)</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
