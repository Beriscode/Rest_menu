import React, { useMemo, useState } from 'react';
import { Order } from '../types';
import { useTranslation } from '../hooks/useTranslation';

interface SalesReportsPanelProps {
  orders: Order[];
  restaurantName?: string;
  onExportCsv?: () => void;
  onOpenSubTab?: (tab: 'CATEGORY' | 'PRODUCT' | 'LEDGER') => void;
}

type DateFilterPreset = 'TODAY' | 'YESTERDAY' | 'LAST_7' | 'CUSTOM';

function startOfDay(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
}

function formatShortDate(date: Date): string {
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

function toInputDate(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function escapeCsvCell(value: string | number): string {
  const s = String(value ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number>>) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((r) => r.map(escapeCsvCell).join(',')),
  ];
  const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const SalesReportsPanel: React.FC<SalesReportsPanelProps> = ({
  orders,
  restaurantName = 'Rest_Menu',
  onExportCsv,
  onOpenSubTab,
}) => {
  const { t } = useTranslation();
  const [preset, setPreset] = useState<DateFilterPreset>('LAST_7');
  const [customDate, setCustomDate] = useState<string>(() => toInputDate(new Date()));
  const [weekOffset, setWeekOffset] = useState(0);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    setTimeout(() => setFeedback((cur) => (cur === msg ? null : cur)), 2500);
  };

  const weekDays = useMemo(() => {
    const today = startOfDay(new Date());
    const dayOfWeek = today.getDay(); // 0=Sun
    const diffToMon = (dayOfWeek === 0 ? -6 : 1 - dayOfWeek) + weekOffset * 7;
    const monday = new Date(today);
    monday.setDate(today.getDate() + diffToMon);
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(monday);
      d.setDate(monday.getDate() + i);
      const key = toInputDate(d);
      const label = d.toLocaleDateString(undefined, { weekday: 'short' });
      const dayOrders = orders.filter(
        (o) => o.paymentStatus === 'PAID' && toInputDate(new Date(o.timestamp)) === key
      );
      const total = dayOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0);
      return { key, date: d, label, total, count: dayOrders.length };
    });
  }, [orders, weekOffset]);

  const filteredPaidOrders = useMemo(() => {
    const now = startOfDay(new Date());
    const paid = orders.filter((o) => o.paymentStatus === 'PAID');
    if (selectedDayKey) {
      return paid.filter((o) => toInputDate(new Date(o.timestamp)) === selectedDayKey);
    }
    if (preset === 'TODAY') {
      const todayKey = toInputDate(now);
      return paid.filter((o) => toInputDate(new Date(o.timestamp)) === todayKey);
    }
    if (preset === 'YESTERDAY') {
      const y = new Date(now);
      y.setDate(now.getDate() - 1);
      const yKey = toInputDate(y);
      return paid.filter((o) => toInputDate(new Date(o.timestamp)) === yKey);
    }
    if (preset === 'CUSTOM' && customDate) {
      return paid.filter((o) => toInputDate(new Date(o.timestamp)) === customDate);
    }
    const weekStart = new Date(now);
    weekStart.setDate(now.getDate() - 6);
    return paid.filter((o) => o.timestamp >= weekStart.getTime());
  }, [orders, preset, customDate, selectedDayKey]);

  const totalCollection = useMemo(
    () => Math.round(filteredPaidOrders.reduce((sum, o) => sum + (Number(o.total) || 0), 0) * 100) / 100,
    [filteredPaidOrders]
  );

  const itemSummary = useMemo(() => {
    const map = new Map<string, { name: string; qty: number; total: number }>();
    filteredPaidOrders.forEach((order) => {
      (order.items || []).forEach((it) => {
        const key = it.id || it.name;
        const prev = map.get(key) || { name: it.name, qty: 0, total: 0 };
        prev.qty += Number(it.quantity) || 0;
        prev.total += (Number(it.price) || 0) * (Number(it.quantity) || 0);
        map.set(key, prev);
      });
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [filteredPaidOrders]);

  const paymentBreakdown = useMemo(() => {
    const totals: Record<string, number> = {};
    filteredPaidOrders.forEach((o) => {
      const method = String(o.paymentMethod || 'CASH').toUpperCase();
      totals[method] = (totals[method] || 0) + (Number(o.total) || 0);
    });
    return Object.entries(totals).sort((a, b) => b[1] - a[1]);
  }, [filteredPaidOrders]);

  const activeRangeLabel = useMemo(() => {
    if (selectedDayKey) return selectedDayKey;
    if (preset === 'TODAY') return t('common.today');
    if (preset === 'YESTERDAY') return t('common.yesterday');
    if (preset === 'CUSTOM') return customDate;
    return t('common.last7Days');
  }, [selectedDayKey, preset, customDate, t]);

  const handleShareText = async (title: string, summary: string) => {
    const payload = `${restaurantName} — ${title} (${activeRangeLabel})\n${summary}`;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(payload);
        showFeedback(`${title} copied to clipboard.`);
      } else {
        showFeedback('Summary ready for export.');
      }
    } catch {
      showFeedback('Could not copy automatically. Use Export CSV.');
    }
  };

  const handlePrint = () => {
    try {
      window.print();
    } catch {}
  };

  const handleExportItemCsv = () => {
    downloadCsv(
      `item-wise-report-${activeRangeLabel.replace(/\s+/g, '_')}.csv`,
      ['Item', 'Quantity', 'Revenue (ETB)'],
      itemSummary.map((i) => [i.name, i.qty, i.total.toFixed(2)])
    );
    showFeedback('Item Wise CSV downloaded.');
  };

  const handleExportBillCsv = () => {
    if (onExportCsv) {
      onExportCsv();
      showFeedback('Bill Wise CSV downloaded.');
      return;
    }
    downloadCsv(
      `bill-wise-report-${activeRangeLabel.replace(/\s+/g, '_')}.csv`,
      ['Order ID', 'Date', 'Method', 'Amount (ETB)'],
      filteredPaidOrders.map((o) => [
        o.id,
        new Date(o.timestamp).toISOString(),
        String(o.paymentMethod || 'CASH'),
        (Number(o.total) || 0).toFixed(2),
      ])
    );
    showFeedback('Bill Wise CSV downloaded.');
  };

  const maxDayTotal = Math.max(1, ...weekDays.map((d) => d.total));

  return (
    <div className="space-y-4">
      {feedback && (
        <div className="px-3.5 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 text-xs font-semibold">
          {feedback}
        </div>
      )}

      {/* Quick Filter Chips + Calendar + Refresh */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {(
            [
              { id: 'TODAY', label: t('common.today') },
              { id: 'YESTERDAY', label: t('common.yesterday') },
              { id: 'LAST_7', label: t('common.last7Days') },
            ] as const
          ).map((chip) => {
            const active = !selectedDayKey && preset === chip.id;
            return (
              <button
                key={chip.id}
                type="button"
                onClick={() => {
                  setSelectedDayKey(null);
                  setPreset(chip.id);
                }}
                className={`min-h-[40px] px-4 rounded-full text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-amber-100 border-amber-300 text-amber-900 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                    : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2">
          <label
            className="min-h-[40px] px-3 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
            title="Pick a specific date"
          >
            <i className="fas fa-calendar text-blue-700 dark:text-blue-400 text-xs"></i>
            <input
              type="date"
              value={customDate}
              onChange={(e) => {
                setCustomDate(e.target.value);
                setSelectedDayKey(null);
                setPreset('CUSTOM');
              }}
              className="bg-transparent text-xs tabular-nums focus:outline-none cursor-pointer"
            />
          </label>
          <button
            type="button"
            onClick={() => {
              setSelectedDayKey(null);
              setWeekOffset(0);
              setPreset('LAST_7');
              showFeedback('Reports refreshed.');
            }}
            className="h-10 w-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:text-blue-700 dark:hover:text-blue-400 flex items-center justify-center cursor-pointer"
            aria-label="Refresh reports"
            title="Refresh"
          >
            <i className="fas fa-rotate-right text-xs"></i>
          </button>
        </div>
      </div>

      {/* Weekly Overview Card */}
      <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">{t('reports.weeklyOverview')}</h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
              {formatShortDate(weekDays[0].date)} - {formatShortDate(weekDays[6].date)}
            </p>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setWeekOffset((w) => w - 1)}
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer"
              aria-label="Previous week"
            >
              <i className="fas fa-chevron-left text-[11px]"></i>
            </button>
            <button
              type="button"
              onClick={() => setWeekOffset((w) => Math.min(0, w + 1))}
              disabled={weekOffset >= 0}
              className="w-9 h-9 rounded-full border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center justify-center cursor-pointer disabled:opacity-40"
              aria-label="Next week"
            >
              <i className="fas fa-chevron-right text-[11px]"></i>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
          {weekDays.map((day) => {
            const isSelected = selectedDayKey === day.key;
            const barPct = Math.max(day.total > 0 ? 12 : 4, Math.round((day.total / maxDayTotal) * 100));
            return (
              <button
                key={day.key}
                type="button"
                onClick={() => setSelectedDayKey(isSelected ? null : day.key)}
                className={`rounded-xl py-2 px-1 flex flex-col items-center gap-1.5 border transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-amber-100 border-amber-300 text-amber-900 dark:bg-amber-500/20 dark:border-amber-500/40 dark:text-amber-200'
                    : 'bg-slate-50 dark:bg-slate-800/50 border-transparent hover:border-slate-200 dark:hover:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <div className="h-10 w-full max-w-[18px] bg-slate-200/70 dark:bg-slate-700/60 rounded-full flex items-end overflow-hidden">
                  <div
                    className={`w-full rounded-full ${isSelected ? 'bg-amber-600' : 'bg-blue-700 dark:bg-blue-500'}`}
                    style={{ height: `${barPct}%` }}
                  />
                </div>
                <span className="text-[11px] font-semibold leading-none">{day.label}</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums leading-none">
                  {day.date.getDate()}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Stacked Report Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
        {/* Item Wise Report */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Item Wise Report</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {itemSummary.length} item{itemSummary.length === 1 ? '' : 's'} · {activeRangeLabel}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handlePrint}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.print')}
                aria-label={t('common.print')}
              >
                <i className="fas fa-print text-xs"></i>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleShareText(
                    'Item Wise Report',
                    itemSummary.slice(0, 5).map((i) => `${i.name}: ${i.qty} sold (ETB ${i.total.toFixed(2)})`).join('\n') || 'No sales recorded.'
                  )
                }
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.share')}
                aria-label={t('common.share')}
              >
                <i className="fas fa-share-nodes text-xs"></i>
              </button>
              <button
                type="button"
                onClick={handleExportItemCsv}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.csv')}
                aria-label={t('common.csv')}
              >
                <i className="fas fa-download text-xs"></i>
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 flex-1">
            {itemSummary.length === 0 ? (
              <p className="text-slate-500 py-2">No paid item sales in this range.</p>
            ) : (
              itemSummary.slice(0, 3).map((item) => (
                <div key={item.name} className="flex justify-between gap-2">
                  <span className="truncate">{item.qty}× {item.name}</span>
                  <span className="font-semibold tabular-nums shrink-0">ETB {item.total.toFixed(2)}</span>
                </div>
              ))
            )}
          </div>
          {onOpenSubTab && (
            <button
              type="button"
              onClick={() => onOpenSubTab('PRODUCT')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline self-start cursor-pointer"
            >
              View full breakdown
            </button>
          )}
        </div>

        {/* Bill Wise Report (Collection) */}
        <div className="bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm p-4 flex flex-col gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-sm font-semibold text-slate-900 dark:text-white">Bill Wise Report</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                {filteredPaidOrders.length} paid bill{filteredPaidOrders.length === 1 ? '' : 's'} · Collection
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handlePrint}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.print')}
                aria-label={t('common.print')}
              >
                <i className="fas fa-print text-xs"></i>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleShareText(
                    'Bill Wise Report',
                    `${filteredPaidOrders.length} bills · Total ETB ${totalCollection.toFixed(2)}`
                  )
                }
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.share')}
                aria-label={t('common.share')}
              >
                <i className="fas fa-share-nodes text-xs"></i>
              </button>
              <button
                type="button"
                onClick={handleExportBillCsv}
                className="w-8 h-8 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 hover:text-blue-700 flex items-center justify-center cursor-pointer"
                title={t('common.csv')}
                aria-label={t('common.csv')}
              >
                <i className="fas fa-download text-xs"></i>
              </button>
            </div>
          </div>
          <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1.5 flex-1">
            {paymentBreakdown.length === 0 ? (
              <p className="text-slate-500 py-2">No collections recorded in this range.</p>
            ) : (
              paymentBreakdown.map(([method, amt]) => (
                <div key={method} className="flex justify-between gap-2">
                  <span>{method}</span>
                  <span className="font-semibold tabular-nums">ETB {amt.toFixed(2)}</span>
                </div>
              ))
            )}
          </div>
          {onOpenSubTab && (
            <button
              type="button"
              onClick={() => onOpenSubTab('LEDGER')}
              className="text-xs font-semibold text-blue-700 dark:text-blue-400 hover:underline self-start cursor-pointer"
            >
              Open transaction ledger
            </button>
          )}
        </div>

        {/* Total Collection Card */}
        <div className="bg-blue-700 text-white rounded-2xl shadow-sm p-4 flex flex-col justify-between gap-3">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h4 className="text-xs font-semibold text-blue-100">Total Collection</h4>
              <p className="text-2xl font-bold tabular-nums mt-1 tracking-tight">
                ETB {totalCollection.toFixed(2)}
              </p>
              <p className="text-xs text-blue-100/90 mt-1 tabular-nums">
                {activeRangeLabel} · {filteredPaidOrders.length} settled bill{filteredPaidOrders.length === 1 ? '' : 's'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={handlePrint}
                className="w-8 h-8 rounded-full hover:bg-white/15 text-blue-100 hover:text-white flex items-center justify-center cursor-pointer"
                title={t('common.print')}
                aria-label={t('common.print')}
              >
                <i className="fas fa-print text-xs"></i>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleShareText(
                    'Total Collection',
                    `ETB ${totalCollection.toFixed(2)} across ${filteredPaidOrders.length} bills.`
                  )
                }
                className="w-8 h-8 rounded-full hover:bg-white/15 text-blue-100 hover:text-white flex items-center justify-center cursor-pointer"
                title={t('common.share')}
                aria-label={t('common.share')}
              >
                <i className="fas fa-share-nodes text-xs"></i>
              </button>
              <button
                type="button"
                onClick={handleExportBillCsv}
                className="w-8 h-8 rounded-full hover:bg-white/15 text-blue-100 hover:text-white flex items-center justify-center cursor-pointer"
                title={t('common.csv')}
                aria-label={t('common.csv')}
              >
                <i className="fas fa-download text-xs"></i>
              </button>
            </div>
          </div>
          <div className="pt-2 border-t border-white/15 flex items-center justify-between text-xs text-blue-100">
            <span>Avg. ticket</span>
            <span className="font-bold text-white tabular-nums">
              ETB {filteredPaidOrders.length > 0 ? (totalCollection / filteredPaidOrders.length).toFixed(2) : '0.00'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
