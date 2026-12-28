import React, { useState } from 'react';
import { Button } from './Button';
import { DEFAULT_DEPARTMENTS, DEFAULT_JOB_POSITIONS } from '../shared/personnelConstants';

interface PersonnelSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  customDepartments: string[];
  customPositions: string[];
  branches: string[];
  maxBranches?: number;
  onUpgradePlan?: () => void;
  onSave: (next: {
    customDepartments: string[];
    customPositions: string[];
    branches: string[];
  }) => Promise<void>;
}

type SettingsTab = 'departments' | 'positions' | 'branches';

export const PersonnelSettingsModal: React.FC<PersonnelSettingsModalProps> = ({
  isOpen,
  onClose,
  customDepartments,
  customPositions,
  branches,
  maxBranches,
  onUpgradePlan,
  onSave,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('departments');
  const [departmentsState, setDepartmentsState] = useState<string[]>(customDepartments);
  const [positionsState, setPositionsState] = useState<string[]>(customPositions);
  const [branchesState, setBranchesState] = useState<string[]>(branches);
  const [inputValue, setInputValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  React.useEffect(() => {
    if (isOpen) {
      setDepartmentsState(customDepartments);
      setPositionsState(customPositions);
      setBranchesState(branches);
      setInputValue('');
      setError(null);
    }
  }, [isOpen, customDepartments, customPositions, branches]);

  if (!isOpen) return null;

  const handleAdd = () => {
    const clean = inputValue.trim();
    if (!clean) {
      setError('Please enter a name before adding.');
      return;
    }
    if (clean.length > 80) {
      setError('Name must be 80 characters or fewer.');
      return;
    }
    setError(null);

    if (activeTab === 'departments') {
      const exists = [...DEFAULT_DEPARTMENTS, ...departmentsState].some(
        (d) => d.toLowerCase() === clean.toLowerCase()
      );
      if (exists) {
        setError('This department already exists.');
        return;
      }
      setDepartmentsState((prev) => [...prev, clean]);
    } else if (activeTab === 'positions') {
      const exists = [...DEFAULT_JOB_POSITIONS, ...positionsState].some(
        (p) => p.toLowerCase() === clean.toLowerCase()
      );
      if (exists) {
        setError('This job position already exists.');
        return;
      }
      setPositionsState((prev) => [...prev, clean]);
    } else {
      const exists = branchesState.some((b) => b.toLowerCase() === clean.toLowerCase());
      if (exists) {
        setError('This branch / duty station already exists.');
        return;
      }
      if (typeof maxBranches === 'number' && maxBranches >= 1 && branchesState.length >= maxBranches) {
        setError(`Branch limit reached (${branchesState.length}/${maxBranches}). Upgrade your plan to add more branches.`);
        return;
      }
      setBranchesState((prev) => [...prev, clean]);
    }
    setInputValue('');
  };

  const handleRemove = (tab: SettingsTab, value: string) => {
    if (tab === 'departments') {
      setDepartmentsState((prev) => prev.filter((d) => d !== value));
    } else if (tab === 'positions') {
      setPositionsState((prev) => prev.filter((p) => p !== value));
    } else {
      setBranchesState((prev) => prev.filter((b) => b !== value));
    }
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    setError(null);
    try {
      await onSave({
        customDepartments: departmentsState,
        customPositions: positionsState,
        branches: branchesState,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to save personnel configuration.');
    } finally {
      setIsSaving(false);
    }
  };

  const tabs: { id: SettingsTab; label: string; icon: string }[] = [
    { id: 'departments', label: 'Departments', icon: 'fa-sitemap' },
    { id: 'positions', label: 'Job Positions', icon: 'fa-briefcase' },
    { id: 'branches', label: 'Duty Stations / Branches', icon: 'fa-store' },
  ];

  const activeCustomList =
    activeTab === 'departments'
      ? departmentsState
      : activeTab === 'positions'
        ? positionsState
        : branchesState;

  const activeDefaultList =
    activeTab === 'departments'
      ? DEFAULT_DEPARTMENTS
      : activeTab === 'positions'
        ? DEFAULT_JOB_POSITIONS
        : [];

  return (
    <div className="fixed inset-0 z-[160] flex items-center justify-center bg-slate-950/70 backdrop-blur-sm p-4">
      <div className="w-full max-w-2xl bg-white dark:bg-[#0e1b14] rounded-3xl border border-slate-200 dark:border-[#263830] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
        <div className="px-6 py-5 border-b border-slate-200 dark:border-[#263830] flex items-center justify-between gap-4">
          <div>
            <h3 className="text-lg font-black uppercase tracking-tight text-slate-900 dark:text-white">
              Manage Departments, Positions & Branches
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 mt-0.5">
              Customize dropdown options saved to your organization settings.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-[#13211a] text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-[#1d3127] flex items-center justify-center"
          >
            <i className="fas fa-xmark"></i>
          </button>
        </div>

        <div className="px-6 pt-4 border-b border-slate-200 dark:border-[#263830] flex gap-2 overflow-x-auto">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setActiveTab(tab.id);
                setInputValue('');
                setError(null);
              }}
              className={`px-4 py-2.5 text-xs font-bold uppercase tracking-wider border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
                activeTab === tab.id
                  ? 'border-brand-600 dark:border-[#84cc16] text-brand-700 dark:text-[#a3e635]'
                  : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
              }`}
            >
              <i className={`fas ${tab.icon}`}></i>
              <span>{tab.label}</span>
            </button>
          ))}
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {error && (
            <div className="bg-rose-50 dark:bg-rose-950/60 border border-rose-300 dark:border-rose-500/50 text-rose-800 dark:text-rose-100 px-4 py-2.5 rounded-xl text-xs font-bold flex items-center gap-2">
              <i className="fas fa-circle-exclamation"></i>
              <span>{error}</span>
            </div>
          )}

          <div className="flex gap-2">
            <input
              type="text"
              value={inputValue}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAdd();
                }
              }}
              placeholder={
                activeTab === 'departments'
                  ? 'Enter custom department name'
                  : activeTab === 'positions'
                    ? 'Enter custom job position'
                    : 'Enter branch or duty station name'
              }
              className="flex-1 bg-slate-50 dark:bg-[#13211a] border border-slate-300 dark:border-[#334b3f] rounded-xl px-3.5 py-2.5 text-sm font-semibold text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
            />
            <Button type="button" onClick={handleAdd} className="px-4 rounded-xl text-xs font-bold uppercase tracking-wider">
              <i className="fas fa-plus mr-1.5"></i> Add
            </Button>
          </div>

          <div className="space-y-2">
            <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {activeTab === 'branches'
                ? `Configured Branches / Duty Stations (${activeCustomList.length}${typeof maxBranches === 'number' ? ` / ${maxBranches}` : ''})`
                : `Custom Entries (${activeCustomList.length})`}
            </h4>
            {activeTab === 'branches' && typeof maxBranches === 'number' && branchesState.length >= maxBranches && (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 dark:text-amber-200">
                <span className="font-semibold">
                  Branch limit reached ({branchesState.length}/{maxBranches}).
                </span>
                {onUpgradePlan && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onUpgradePlan();
                    }}
                    className="px-3 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Upgrade Plan
                  </button>
                )}
              </div>
            )}
            {activeCustomList.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-[#13211a] border border-dashed border-slate-300 dark:border-[#334b3f] rounded-xl px-4 py-3">
                No custom {activeTab} added yet.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {activeCustomList.map((item) => (
                  <span
                    key={item}
                    className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/50 border border-brand-200 dark:border-brand-800 text-xs font-semibold text-brand-800 dark:text-brand-200"
                  >
                    <span>{item}</span>
                    <button
                      type="button"
                      onClick={() => handleRemove(activeTab, item)}
                      aria-label={`Remove ${item}`}
                      className="text-brand-600 dark:text-brand-400 hover:text-rose-600 dark:hover:text-rose-400"
                    >
                      <i className="fas fa-xmark"></i>
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          {activeDefaultList.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Standard Built-In Options ({activeDefaultList.length})
              </h4>
              <div className="flex flex-wrap gap-1.5">
                {activeDefaultList.map((item) => (
                  <span
                    key={item}
                    className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
                  >
                    {item}
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="px-6 py-4 border-t border-slate-200 dark:border-[#263830] flex items-center justify-end gap-3 bg-slate-50/60 dark:bg-[#0a140f]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2.5 rounded-xl border border-slate-300 dark:border-[#334b3f] text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#13211a]"
          >
            Cancel
          </button>
          <Button type="button" isLoading={isSaving} onClick={handleSaveAll} className="px-5 py-2.5 rounded-xl text-xs font-bold uppercase tracking-wider">
            Save Configuration
          </Button>
        </div>
      </div>
    </div>
  );
};
