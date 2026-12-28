import React, { createContext, useContext, useEffect, useState, useCallback } from 'react';

export type DisplayScale = 100 | 115 | 130;

export const DISPLAY_SCALE_OPTIONS: DisplayScale[] = [100, 115, 130];
export const DISPLAY_SCALE_STORAGE_KEY = 'irsw_ui_scale';

function normalizeScale(raw: unknown): DisplayScale {
  const num = Number(raw);
  if (num === 115) return 115;
  if (num === 130) return 130;
  return 100;
}

function readInitialScale(): DisplayScale {
  try {
    if (typeof window === 'undefined') return 100;
    return normalizeScale(localStorage.getItem(DISPLAY_SCALE_STORAGE_KEY));
  } catch {
    return 100;
  }
}

function applyScaleToDocument(scale: DisplayScale) {
  if (typeof document === 'undefined') return;
  document.documentElement.style.fontSize = scale === 100 ? '' : `${scale}%`;
  document.documentElement.dataset.uiScale = String(scale);
}

interface DisplayScaleContextValue {
  scale: DisplayScale;
  setScale: (next: DisplayScale) => void;
  cycleScale: () => void;
}

const DisplayScaleContext = createContext<DisplayScaleContextValue>({
  scale: 100,
  setScale: () => {},
  cycleScale: () => {},
});

export const DisplayScaleProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [scale, setScaleState] = useState<DisplayScale>(() => readInitialScale());

  useEffect(() => {
    applyScaleToDocument(scale);
    try {
      localStorage.setItem(DISPLAY_SCALE_STORAGE_KEY, String(scale));
    } catch {
      // Ignore storage quota errors
    }
  }, [scale]);

  const setScale = useCallback((next: DisplayScale) => {
    setScaleState(normalizeScale(next));
  }, []);

  const cycleScale = useCallback(() => {
    setScaleState((prev) => {
      const idx = DISPLAY_SCALE_OPTIONS.indexOf(prev);
      return DISPLAY_SCALE_OPTIONS[(idx + 1) % DISPLAY_SCALE_OPTIONS.length];
    });
  }, []);

  return (
    <DisplayScaleContext.Provider value={{ scale, setScale, cycleScale }}>
      {children}
    </DisplayScaleContext.Provider>
  );
};

export function useDisplayScale(): DisplayScaleContextValue {
  return useContext(DisplayScaleContext);
}

export const DisplayScaleControl: React.FC<{
  compact?: boolean;
  className?: string;
}> = ({ compact = false, className = '' }) => {
  const { scale, setScale, cycleScale } = useDisplayScale();

  if (compact) {
    return (
      <button
        type="button"
        onClick={cycleScale}
        aria-label={`Display text size ${scale}%. Tap to switch.`}
        title={`Text size: ${scale}% (tap to cycle 100% / 115% / 130%)`}
        className={`min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 hover:border-blue-600 text-xs font-semibold tabular-nums inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${className}`}
      >
        <i className="fas fa-text-height text-[11px] opacity-80" aria-hidden="true"></i>
        <span>{scale}%</span>
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Display zoom and text size"
      className={`inline-flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 ${className}`}
    >
      {DISPLAY_SCALE_OPTIONS.map((opt) => {
        const active = scale === opt;
        return (
          <button
            key={opt}
            type="button"
            onClick={() => setScale(opt)}
            aria-pressed={active}
            className={`min-h-[32px] px-2.5 rounded-lg text-xs font-semibold tabular-nums transition-colors cursor-pointer whitespace-nowrap ${
              active
                ? 'bg-blue-700 text-white shadow-sm'
                : 'text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700'
            }`}
          >
            {opt}%
          </button>
        );
      })}
    </div>
  );
};
