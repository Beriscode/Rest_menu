import React, { useState, useMemo } from 'react';
import { AuditLog, ActionOutcome, Role } from '../types';

interface StaffActivityLogProps {
  auditLogs: AuditLog[];
  staffMembers?: Array<{ name: string; role?: string; email?: string; staffCode?: string }>;
  initialSelectedStaff?: string;
  className?: string;
}

const getRoleColorBadge = (role?: Role | string) => {
  const normalized = (role || '').toLowerCase();
  if (normalized === 'system_admin') {
    return 'bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-500/20';
  }
  if (normalized.includes('manager')) {
    return 'bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20';
  }
  if (normalized.includes('chef') || normalized.includes('cook')) {
    return 'bg-orange-500/10 text-orange-600 dark:text-orange-400 border-orange-500/20';
  }
  if (normalized.includes('waiter') || normalized.includes('busser') || normalized.includes('runner')) {
    return 'bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-500/20';
  }
  if (normalized.includes('cashier') || normalized.includes('barista') || normalized.includes('bartender')) {
    return 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20';
  }
  return 'bg-slate-500/10 text-slate-600 dark:text-slate-400 border-slate-500/20';
};

const getActionCategoryBadge = (action: string) => {
  const upper = action.toUpperCase();
  if (upper.includes('ORDER') || upper.includes('TICKET') || upper.includes('SALE')) {
    return { label: 'Order / Sale', color: 'bg-indigo-50 text-indigo-600 dark:bg-indigo-950/50 dark:text-indigo-400 border-indigo-200 dark:border-indigo-800' };
  }
  if (upper.includes('INVENTORY') || upper.includes('STOCK') || upper.includes('INGREDIENT') || upper.includes('PO_')) {
    return { label: 'Inventory', color: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/50 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800' };
  }
  if (upper.includes('MENU') || upper.includes('RECIPE') || upper.includes('ITEM')) {
    return { label: 'Catalogue', color: 'bg-amber-50 text-amber-600 dark:bg-amber-950/50 dark:text-amber-400 border-amber-200 dark:border-amber-800' };
  }
  if (upper.includes('STAFF') || upper.includes('USER') || upper.includes('ROLE') || upper.includes('PERMISSION')) {
    return { label: 'Personnel', color: 'bg-purple-50 text-purple-600 dark:bg-purple-950/50 dark:text-purple-400 border-purple-200 dark:border-purple-800' };
  }
  if (upper.includes('REFUND') || upper.includes('VOID') || upper.includes('DISCOUNT') || upper.includes('ALERT')) {
    return { label: 'Critical Ops', color: 'bg-rose-50 text-rose-600 dark:bg-rose-950/50 dark:text-rose-400 border-rose-200 dark:border-rose-800' };
  }
  return { label: 'System Action', color: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-slate-700' };
};

const formatTimeAgo = (timestamp: number) => {
  const seconds = Math.floor((Date.now() - timestamp) / 1000);
  if (seconds < 60) return `${Math.max(1, seconds)}s ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
};

export const StaffActivityLog: React.FC<StaffActivityLogProps> = ({
  auditLogs,
  staffMembers = [],
  initialSelectedStaff = 'ALL',
  className = ''
}) => {
  const [selectedStaff, setSelectedStaff] = useState<string>(initialSelectedStaff);
  const [selectedAction, setSelectedAction] = useState<string>('ALL');
  const [selectedOutcome, setSelectedOutcome] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [startDate, setStartDate] = useState<string>('');
  const [endDate, setEndDate] = useState<string>('');
  const [currentPage, setCurrentPage] = useState<number>(1);
  const itemsPerPage = 10;

  // Extract unique operators/staff list from logs
  const uniqueOperators = useMemo(() => {
    const operatorsSet = new Set<string>();
    auditLogs.forEach(log => {
      if (log.userIdentifier) {
        operatorsSet.add(log.userIdentifier);
      }
    });
    // Combine with provided staffMembers list
    staffMembers.forEach(m => {
      if (m.name) operatorsSet.add(m.name);
      if (m.email) operatorsSet.add(m.email);
    });
    return Array.from(operatorsSet).sort();
  }, [auditLogs, staffMembers]);

  // Extract unique action types
  const uniqueActions = useMemo(() => {
    const set = new Set<string>();
    auditLogs.forEach(l => {
      if (l.action) set.add(l.action);
    });
    return Array.from(set).sort();
  }, [auditLogs]);

  // Filter logs based on criteria
  const filteredLogs = useMemo(() => {
    let result = [...auditLogs];

    if (selectedStaff !== 'ALL') {
      const target = selectedStaff.toLowerCase();
      result = result.filter(log => 
        log.userIdentifier.toLowerCase() === target ||
        log.userIdentifier.toLowerCase().includes(target)
      );
    }

    if (selectedAction !== 'ALL') {
      result = result.filter(log => log.action === selectedAction);
    }

    if (selectedOutcome !== 'ALL') {
      result = result.filter(log => log.outcome === selectedOutcome);
    }

    if (startDate) {
      const startMs = new Date(startDate).getTime();
      result = result.filter(log => log.timestamp >= startMs);
    }

    if (endDate) {
      // end of day
      const endMs = new Date(endDate).getTime() + 86400000;
      result = result.filter(log => log.timestamp <= endMs);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      result = result.filter(log => 
        log.userIdentifier.toLowerCase().includes(q) ||
        log.action.toLowerCase().includes(q) ||
        log.targetEntityType.toLowerCase().includes(q) ||
        log.targetEntityId.toLowerCase().includes(q) ||
        (log.notes && log.notes.toLowerCase().includes(q))
      );
    }

    // Sort descending by timestamp
    return result.sort((a, b) => b.timestamp - a.timestamp);
  }, [auditLogs, selectedStaff, selectedAction, selectedOutcome, startDate, endDate, searchQuery]);

  // Pagination calculations
  const totalPages = Math.ceil(filteredLogs.length / itemsPerPage) || 1;
  const paginatedLogs = useMemo(() => {
    const start = (currentPage - 1) * itemsPerPage;
    return filteredLogs.slice(start, start + itemsPerPage);
  }, [filteredLogs, currentPage]);

  // Reset page when filters change
  const handleFilterChange = () => {
    setCurrentPage(1);
  };

  // Activity Overview Statistics
  const activityStats = useMemo(() => {
    const total = filteredLogs.length;
    let successes = 0;
    let warnings = 0;
    let failures = 0;

    const staffActionCounts: Record<string, number> = {};

    filteredLogs.forEach(l => {
      if (l.outcome === ActionOutcome.SUCCESS) successes++;
      else if (l.outcome === ActionOutcome.WARNING) warnings++;
      else if (l.outcome === ActionOutcome.FAILURE) failures++;

      staffActionCounts[l.userIdentifier] = (staffActionCounts[l.userIdentifier] || 0) + 1;
    });

    let topStaffName = 'N/A';
    let topStaffCount = 0;
    Object.entries(staffActionCounts).forEach(([name, count]) => {
      if (count > topStaffCount) {
        topStaffCount = count;
        topStaffName = name;
      }
    });

    return {
      total,
      successes,
      warnings,
      failures,
      successRate: total > 0 ? (successes / total) * 100 : 100,
      topStaffName,
      topStaffCount
    };
  }, [filteredLogs]);

  // CSV Export Handler
  const exportToCSV = () => {
    const headers = ['Audit ID', 'Timestamp', 'Date', 'Staff Identifier', 'Role', 'Action', 'Target Type', 'Target ID', 'Outcome', 'Notes'];
    const rows = filteredLogs.map(log => [
      log.id,
      new Date(log.timestamp).toISOString(),
      new Date(log.timestamp).toLocaleDateString(),
      `"${log.userIdentifier.replace(/"/g, '""')}"`,
      log.userRole,
      `"${log.action.replace(/"/g, '""')}"`,
      log.targetEntityType,
      `"${log.targetEntityId.replace(/"/g, '""')}"`,
      log.outcome,
      `"${(log.notes || '').replace(/"/g, '""')}"`
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,' + [headers.join(','), ...rows.map(e => e.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `staff_activity_logs_${new Date().toISOString().split('T')[0]}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className={`bg-white dark:bg-slate-900 border border-slate-150 dark:border-slate-800 rounded-[2.5rem] p-6 sm:p-8 shadow-premium ${className}`}>
      
      {/* Header & Quick Actions */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-6 border-b border-slate-100 dark:border-slate-800">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="px-3 py-1 bg-brand-500/10 text-brand-600 dark:text-brand-400 text-[9px] font-black uppercase tracking-widest rounded-full border border-brand-500/20 flex items-center gap-1.5">
              <i className="fas fa-clipboard-user text-[10px]"></i>
              Personnel Auditing
            </span>
            <span className="text-[10px] font-mono text-slate-400 font-bold uppercase tracking-widest">
              Manager Verification Suite
            </span>
          </div>
          <h3 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight italic">
            Staff Activity & Historical Actions Log
          </h3>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            Review historical actions, operational overrides, and system changes made by specific staff members.
          </p>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          <button
            onClick={exportToCSV}
            className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-wider transition-all flex items-center gap-2 cursor-pointer shadow-sm ml-auto md:ml-0"
          >
            <i className="fas fa-file-csv text-emerald-500 text-xs"></i>
            Export CSV
          </button>
        </div>
      </div>

      {/* Analytics KPI Mini Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 my-6">
        <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800">
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Total Actions Filtered</span>
          <p className="text-xl font-black font-mono text-slate-900 dark:text-white mt-0.5">
            {activityStats.total} <span className="text-[10px] text-slate-400 font-normal">records</span>
          </p>
        </div>

        <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800">
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Top Staff Contributor</span>
          <p className="text-sm font-black text-brand-600 dark:text-brand-400 mt-1 truncate">
            {activityStats.topStaffName}
            {activityStats.topStaffCount > 0 && (
              <span className="text-[10px] font-mono text-slate-400 font-bold ml-1.5">({activityStats.topStaffCount} logs)</span>
            )}
          </p>
        </div>

        <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800">
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Action Integrity Rate</span>
          <p className="text-xl font-black font-mono text-emerald-500 mt-0.5">
            {activityStats.successRate.toFixed(1)}%
          </p>
        </div>

        <div className="p-4 bg-slate-50 dark:bg-slate-850 rounded-2xl border border-slate-100 dark:border-slate-800">
          <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 block">Flagged Warnings / Faults</span>
          <p className="text-xl font-black font-mono text-rose-500 mt-0.5">
            {activityStats.failures + activityStats.warnings} <span className="text-[10px] text-slate-400 font-normal">alerts</span>
          </p>
        </div>
      </div>

      {/* Staff Quick Selection Chips */}
      {uniqueOperators.length > 0 && (
        <div className="mb-6">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">
              Quick Filter by Staff Operator
            </span>
            {selectedStaff !== 'ALL' && (
              <button
                onClick={() => { setSelectedStaff('ALL'); handleFilterChange(); }}
                className="text-[9px] font-black uppercase text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
              >
                Clear Staff Selection
              </button>
            )}
          </div>
          <div className="flex items-center gap-2 overflow-x-auto pb-2 custom-scrollbar">
            <button
              onClick={() => { setSelectedStaff('ALL'); handleFilterChange(); }}
              className={`px-3.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shrink-0 cursor-pointer ${
                selectedStaff === 'ALL'
                  ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-900 shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
              }`}
            >
              All Staff ({auditLogs.length})
            </button>
            {uniqueOperators.map(op => {
              const count = auditLogs.filter(l => l.userIdentifier === op).length;
              const isSelected = selectedStaff === op;
              return (
                <button
                  key={op}
                  onClick={() => { setSelectedStaff(op); handleFilterChange(); }}
                  className={`px-3.5 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all shrink-0 flex items-center gap-1.5 cursor-pointer ${
                    isSelected
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200'
                  }`}
                >
                  <i className="fas fa-user-circle text-xs opacity-70"></i>
                  <span>{op}</span>
                  <span className={`text-[9px] font-mono rounded-md px-1.5 py-0.2 ${isSelected ? 'bg-white/20 text-white' : 'bg-slate-200 dark:bg-slate-700 text-slate-500 dark:text-slate-400'}`}>
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Filter Controls Bar */}
      <div className="bg-slate-50/70 dark:bg-slate-950/40 p-4 rounded-2xl border border-slate-100 dark:border-slate-800/80 mb-6 grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
        
        {/* Search Bar */}
        <div className="md:col-span-4 flex flex-col gap-1">
          <label className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">Search Keywords</label>
          <div className="relative">
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => { setSearchQuery(e.target.value); handleFilterChange(); }}
              placeholder="Search staff, action, entity, notes..."
              className="w-full h-10 pl-9 pr-8 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-brand-500 font-medium"
            />
            <i className="fas fa-search absolute left-3 top-3 text-xs text-slate-400"></i>
            {searchQuery && (
              <button
                onClick={() => { setSearchQuery(''); handleFilterChange(); }}
                className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 text-xs"
              >
                <i className="fas fa-times-circle"></i>
              </button>
            )}
          </div>
        </div>

        {/* Action Protocol Selector */}
        <div className="md:col-span-3 flex flex-col gap-1">
          <label className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">Action Protocol</label>
          <select
            value={selectedAction}
            onChange={(e) => { setSelectedAction(e.target.value); handleFilterChange(); }}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-brand-500 font-medium cursor-pointer"
          >
            <option value="ALL">All Actions ({uniqueActions.length})</option>
            {uniqueActions.map(act => (
              <option key={act} value={act}>{act}</option>
            ))}
          </select>
        </div>

        {/* Outcome Selector */}
        <div className="md:col-span-2 flex flex-col gap-1">
          <label className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">Outcome</label>
          <select
            value={selectedOutcome}
            onChange={(e) => { setSelectedOutcome(e.target.value); handleFilterChange(); }}
            className="h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-brand-500 font-medium cursor-pointer"
          >
            <option value="ALL">All Outcomes</option>
            <option value={ActionOutcome.SUCCESS}>SUCCESS</option>
            <option value={ActionOutcome.WARNING}>WARNING</option>
            <option value={ActionOutcome.FAILURE}>FAILURE</option>
          </select>
        </div>

        {/* Date Range Inputs */}
        <div className="md:col-span-3 flex flex-col gap-1">
          <label className="text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-500">Date Range</label>
          <div className="flex gap-2">
            <input
              type="date"
              value={startDate}
              onChange={(e) => { setStartDate(e.target.value); handleFilterChange(); }}
              className="w-1/2 h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-brand-500 font-semibold uppercase"
              placeholder="Start"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => { setEndDate(e.target.value); handleFilterChange(); }}
              className="w-1/2 h-10 px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-[10px] text-slate-700 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-brand-500 font-semibold uppercase"
              placeholder="End"
            />
          </div>
        </div>

      </div>

      {/* Main Staff Activity Log Table */}
      <div className="overflow-x-auto border border-slate-100 dark:border-slate-800 rounded-2xl shadow-sm">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-slate-50/80 dark:bg-slate-800/50 border-b border-slate-100 dark:border-slate-800 text-[9px] font-black uppercase tracking-widest text-slate-400 dark:text-slate-400">
              <th className="py-3.5 px-6">Staff Member</th>
              <th className="py-3.5 px-5">Timestamp</th>
              <th className="py-3.5 px-5">Action Protocol</th>
              <th className="py-3.5 px-5">Category</th>
              <th className="py-3.5 px-5">Target Entity</th>
              <th className="py-3.5 px-4 text-center">Status</th>
              <th className="py-3.5 px-6">Event Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60 font-sans">
            {paginatedLogs.length > 0 ? (
              paginatedLogs.map((log) => {
                const category = getActionCategoryBadge(log.action);
                const roleBadgeClass = getRoleColorBadge(log.userRole);
                const timeAgo = formatTimeAgo(log.timestamp);

                return (
                  <tr key={log.id} className="text-xs hover:bg-slate-50/60 dark:hover:bg-slate-850/50 transition-colors">
                    {/* Staff Member */}
                    <td className="py-4 px-6">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-xl bg-brand-500/10 text-brand-600 dark:text-brand-400 flex items-center justify-center font-black text-xs shrink-0">
                          {log.userIdentifier.charAt(0).toUpperCase()}
                        </div>
                        <div>
                          <div className="font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                            <span>{log.userIdentifier}</span>
                          </div>
                          <span className={`inline-block px-2 py-0.5 rounded-md text-[8px] font-black uppercase tracking-wider border mt-1 ${roleBadgeClass}`}>
                            {log.userRole}
                          </span>
                        </div>
                      </div>
                    </td>

                    {/* Timestamp */}
                    <td className="py-4 px-5 font-mono text-[11px] text-slate-600 dark:text-slate-350">
                      <div className="font-bold">{new Date(log.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}</div>
                      <div className="text-[9px] text-slate-400 font-medium flex items-center gap-1 mt-0.5">
                        <span>{new Date(log.timestamp).toLocaleDateString([], { month: 'short', day: '2-digit', year: 'numeric' })}</span>
                        <span>•</span>
                        <span className="text-brand-600 dark:text-brand-400 font-bold">{timeAgo}</span>
                      </div>
                    </td>

                    {/* Action */}
                    <td className="py-4 px-5">
                      <span className="font-mono text-[10px] font-black uppercase px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200/80 dark:border-slate-700 inline-block">
                        {log.action}
                      </span>
                    </td>

                    {/* Category */}
                    <td className="py-4 px-5">
                      <span className={`px-2.5 py-1 rounded-lg text-[9px] font-black uppercase tracking-wider border ${category.color}`}>
                        {category.label}
                      </span>
                    </td>

                    {/* Target Entity */}
                    <td className="py-4 px-5 font-mono text-[10.5px]">
                      <span className="text-slate-400 text-[9px] font-bold uppercase block">{log.targetEntityType}</span>
                      <span className="text-slate-800 dark:text-slate-200 font-bold tracking-tight">{log.targetEntityId}</span>
                    </td>

                    {/* Outcome Status */}
                    <td className="py-4 px-4 text-center">
                      {log.outcome === ActionOutcome.SUCCESS && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wider bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/20">
                          <i className="fas fa-check-circle text-[9px]"></i>
                          Success
                        </span>
                      )}
                      {log.outcome === ActionOutcome.WARNING && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wider bg-amber-500/10 text-amber-600 dark:text-amber-400 border border-amber-500/20">
                          <i className="fas fa-exclamation-triangle text-[9px]"></i>
                          Warning
                        </span>
                      )}
                      {log.outcome === ActionOutcome.FAILURE && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[9px] font-black uppercase tracking-wider bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 animate-pulse">
                          <i className="fas fa-times-circle text-[9px]"></i>
                          Failure
                        </span>
                      )}
                    </td>

                    {/* Notes */}
                    <td className="py-4 px-6 max-w-xs text-slate-600 dark:text-slate-400 text-xs leading-relaxed font-medium">
                      {log.notes || <span className="text-slate-300 dark:text-slate-600 italic">No notes provided</span>}
                    </td>
                  </tr>
                );
              })
            ) : (
              <tr>
                <td colSpan={7} className="py-12 text-center text-slate-400 dark:text-slate-500 uppercase tracking-widest text-xs font-black">
                  No staff activity logs match the selected filters
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination Footer */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between mt-6 pt-4 border-t border-slate-100 dark:border-slate-800">
          <span className="text-[10px] text-slate-400 uppercase font-black tracking-widest">
            Showing page <strong className="text-slate-900 dark:text-white font-mono">{currentPage}</strong> of <strong className="text-slate-900 dark:text-white font-mono">{totalPages}</strong> ({filteredLogs.length} logs)
          </span>

          <div className="flex items-center gap-2">
            <button
              disabled={currentPage === 1}
              onClick={() => setCurrentPage(prev => Math.max(1, prev - 1))}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-wider hover:bg-slate-200 dark:hover:bg-slate-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Previous
            </button>
            <button
              disabled={currentPage === totalPages}
              onClick={() => setCurrentPage(prev => Math.min(totalPages, prev + 1))}
              className="px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[10px] font-black uppercase tracking-wider hover:bg-slate-200 dark:hover:bg-slate-700 transition-all disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
            >
              Next
            </button>
          </div>
        </div>
      )}

    </div>
  );
};
