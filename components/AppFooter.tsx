import React from 'react';

/**
 * Single editable contact email for the application footer and help guide.
 */
export const APP_CONTACT_EMAIL = 'support@rest.app';

export interface AppFooterProps {
  onOpenHelp?: () => void;
  onOpenLocation?: () => void;
  variant?: 'default' | 'dark';
  className?: string;
}

export const AppFooter: React.FC<AppFooterProps> = ({
  onOpenHelp,
  onOpenLocation,
  variant = 'default',
  className = '',
}) => {
  const year = new Date().getFullYear();

  const surfaceClasses =
    variant === 'dark'
      ? 'border-white/10 bg-[#0a120e] text-slate-400'
      : 'border-border bg-white/80 dark:bg-[#0f1b15]/90 text-slate-500 dark:text-slate-400';

  const linkClasses =
    variant === 'dark'
      ? 'hover:text-[#bef264] focus-visible:ring-[#84cc16]'
      : 'hover:text-brand-700 dark:hover:text-[#bef264] focus-visible:ring-brand-600 dark:focus-visible:ring-[#84cc16]';

  const dividerClasses = variant === 'dark' ? 'text-white/20' : 'text-slate-300 dark:text-slate-700';

  return (
    <footer
      aria-label="Application footer"
      className={`relative z-10 mt-auto shrink-0 w-full border-t px-3 sm:px-4 pt-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] text-[11px] leading-tight transition-colors ${surfaceClasses} ${className}`}
    >
      <div className="w-full flex flex-col sm:flex-row items-center justify-between gap-1.5 sm:gap-4 text-center sm:text-left">
        <p className="font-medium whitespace-nowrap">
          &copy; {year} Rest. All rights reserved.
        </p>

        <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-3 gap-y-1.5">
          <a
            href={`mailto:${APP_CONTACT_EMAIL}`}
            className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap rounded-sm focus:outline-none focus-visible:ring-2 transition-colors ${linkClasses}`}
          >
            <i className="fas fa-envelope text-[10px]" aria-hidden="true"></i>
            <span>{APP_CONTACT_EMAIL}</span>
          </a>

          {onOpenLocation && (
            <>
              <span className={dividerClasses} aria-hidden="true">|</span>
              <button
                type="button"
                onClick={onOpenLocation}
                className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap rounded-sm focus:outline-none focus-visible:ring-2 transition-colors cursor-pointer ${linkClasses}`}
              >
                <i className="fas fa-location-dot text-[10px]" aria-hidden="true"></i>
                <span>Find Us</span>
              </button>
            </>
          )}

          {onOpenHelp && (
            <>
              <span className={dividerClasses} aria-hidden="true">|</span>
              <button
                type="button"
                onClick={onOpenHelp}
                className={`inline-flex items-center gap-1.5 font-semibold whitespace-nowrap rounded-sm focus:outline-none focus-visible:ring-2 transition-colors cursor-pointer ${linkClasses}`}
              >
                <i className="fas fa-circle-question text-[10px]" aria-hidden="true"></i>
                <span>Help &amp; Guide</span>
              </button>
            </>
          )}
        </div>
      </div>
    </footer>
  );
};
