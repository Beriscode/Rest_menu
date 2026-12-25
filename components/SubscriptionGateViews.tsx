import React, { useState } from 'react';
import { MenuItem, Order } from '../types';
import { MockAiInsightSummary } from '../data/mockTenants';
import { MockAiQaEntry } from '../contexts/MockTenantContext';

export function exportTenantRecordsCsv(
  tenantName: string,
  records: MenuItem[],
  orders: Order[]
) {
  const escapeCsv = (val: unknown) => {
    const str = String(val ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines: string[] = [
    ['Section', 'Tenant', 'ID', 'Name / Customer', 'Status', 'Amount ($)'].map(escapeCsv).join(','),
    ...records.map((r) =>
      ['MenuRecord', tenantName, r.id, r.name, r.status, r.price.toFixed(2)].map(escapeCsv).join(',')
    ),
    ...orders.map((o) =>
      ['Order', tenantName, o.id, o.customerName || 'Guest', o.paymentStatus, o.total.toFixed(2)]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  const slug = tenantName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
  link.href = url;
  link.download = `${slug}_export.csv`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export const UpgradeToProView: React.FC<{
  featureName: string;
  description: string;
  tenantName?: string;
  onUpgradeToPro?: () => void;
  onGoBack?: () => void;
}> = ({ featureName, description, tenantName, onUpgradeToPro, onGoBack }) => (
  <div className="w-full max-w-2xl mx-auto my-8 p-6 sm:p-10 rounded-3xl bg-white dark:bg-[#0e1b14] border border-amber-400/50 dark:border-amber-500/40 shadow-sm text-center space-y-5">
    <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 dark:bg-amber-950/60 border border-amber-300 dark:border-amber-600 text-amber-700 dark:text-amber-300 flex items-center justify-center text-2xl">
      <i className="fas fa-crown"></i>
    </div>
    <div className="space-y-2">
      <p className="text-[11px] font-bold uppercase tracking-widest text-amber-700 dark:text-amber-300">
        Pro Plan Required {tenantName ? `· ${tenantName}` : ''}
      </p>
      <h3 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
        {featureName}
      </h3>
      <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
        {description}
      </p>
    </div>
    <div className="flex flex-wrap justify-center gap-3 pt-2">
      {onUpgradeToPro && (
        <button
          type="button"
          onClick={onUpgradeToPro}
          className="h-10 px-5 rounded-xl bg-brand-600 hover:bg-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#a3e635] text-white dark:text-[#0a140d] text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
        >
          <i className="fas fa-arrow-up mr-2"></i>
          Upgrade to Pro
        </button>
      )}
      {onGoBack && (
        <button
          type="button"
          onClick={onGoBack}
          className="h-10 px-5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold uppercase tracking-wider cursor-pointer transition-colors"
        >
          Return to Summary
        </button>
      )}
    </div>
  </div>
);

export const LimitReachedBanner: React.FC<{
  title: string;
  usageLabel: string;
  message: string;
  onUpgradeToPro?: () => void;
}> = ({ title, usageLabel, message, onUpgradeToPro }) => (
  <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-600/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
    <div className="flex items-start gap-3 min-w-0">
      <i className="fas fa-lock text-amber-600 dark:text-amber-300 mt-0.5 shrink-0"></i>
      <div className="min-w-0">
        <p className="text-xs font-bold uppercase tracking-wider text-amber-900 dark:text-amber-200">
          {title} · <span className="tabular-nums">{usageLabel}</span>
        </p>
        <p className="text-xs text-amber-800 dark:text-amber-100/90 mt-0.5">{message}</p>
      </div>
    </div>
    {onUpgradeToPro && (
      <button
        type="button"
        onClick={onUpgradeToPro}
        className="h-8 px-3.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold uppercase tracking-wider whitespace-nowrap shrink-0 cursor-pointer"
      >
        Upgrade to Pro
      </button>
    )}
  </div>
);

export const MockAiAnalyticsPanel: React.FC<{
  tenantName: string;
  isAllowed: boolean;
  summary: MockAiInsightSummary | null;
  history: MockAiQaEntry[];
  onAsk: (question: string) => void;
  onClear: () => void;
  onUpgradeToPro?: () => void;
}> = ({ tenantName, isAllowed, summary, history, onAsk, onClear, onUpgradeToPro }) => {
  const [question, setQuestion] = useState('');

  if (!isAllowed) {
    return (
      <UpgradeToProView
        featureName="AI-Assisted Analytics (Pro)"
        description="Unlock natural-language Q&A over tenant data, automated trend/anomaly summaries, and smart 7-day demand forecasting."
        tenantName={tenantName}
        onUpgradeToPro={onUpgradeToPro}
      />
    );
  }

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!question.trim()) return;
    onAsk(question);
    setQuestion('');
  };

  return (
    <div className="bg-white dark:bg-[#0e1b14] border border-brand-600/30 dark:border-[#84cc16]/40 rounded-2xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-brand-600/15 dark:bg-[#84cc16]/20 text-brand-700 dark:text-[#bef264] flex items-center justify-center">
            <i className="fas fa-wand-magic-sparkles text-sm"></i>
          </div>
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white leading-tight">
              AI-Assisted Analytics · {tenantName}
            </h4>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Simulated client-side insights strictly scoped to active tenant records
            </p>
          </div>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="text-xs font-semibold text-slate-500 hover:text-rose-600 cursor-pointer"
          >
            Clear Q&A
          </button>
        )}
      </div>

      {summary && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-brand-700 dark:text-[#84cc16]">
              Trend Summary
            </p>
            <p className="font-semibold text-slate-900 dark:text-white">{summary.headline}</p>
            {summary.trends.map((t, i) => (
              <p key={i} className="text-slate-600 dark:text-slate-300">{t}</p>
            ))}
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-300">
              Anomaly Check
            </p>
            {summary.anomalies.map((a, i) => (
              <p key={i} className="text-slate-700 dark:text-slate-200">{a}</p>
            ))}
          </div>
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border space-y-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
              Smart Forecast
            </p>
            <p className="font-semibold text-slate-800 dark:text-slate-100">{summary.forecast}</p>
          </div>
        </div>
      )}

      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-2">
        <input
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder='Ask about this tenant (e.g. "top seller", "low stock", "forecast")...'
          className="flex-1 h-10 px-3.5 rounded-xl border border-slate-300 dark:border-[#334b3f] bg-slate-50 dark:bg-[#13211a] text-xs font-medium text-slate-900 dark:text-white focus:outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
        />
        <button
          type="submit"
          className="h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#a3e635] text-white dark:text-[#0a140d] text-xs font-bold uppercase tracking-wider whitespace-nowrap cursor-pointer"
        >
          Ask AI
        </button>
      </form>

      <div className="flex flex-wrap gap-1.5">
        {['What is our top seller?', 'Show revenue summary', 'Any low stock anomalies?', 'Forecast next 7 days'].map(
          (prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => onAsk(prompt)}
              className="px-2.5 py-1 rounded-lg text-[11px] font-medium bg-slate-100 dark:bg-[#13211a] hover:bg-brand-600/15 text-slate-700 dark:text-slate-200 border border-border cursor-pointer transition-colors"
            >
              {prompt}
            </button>
          )
        )}
      </div>

      {history.length > 0 && (
        <div className="space-y-2 max-h-48 overflow-y-auto pt-1">
          {history.map((entry) => (
            <div
              key={entry.id}
              className="p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs space-y-1"
            >
              <p className="font-bold text-slate-900 dark:text-white">Q: {entry.question}</p>
              <p className="text-slate-700 dark:text-slate-200">{entry.answer}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
