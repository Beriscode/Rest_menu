import React from 'react';
import { useTranslation } from '../hooks/useTranslation';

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
  const { t } = useTranslation();
  const year = new Date().getFullYear();

  const surfaceClasses =
    variant === 'dark'
      ? 'border-slate-800 bg-slate-950 text-slate-400'
      : 'border-slate-200 dark:border-slate-800 bg-white/90 dark:bg-slate-900/90 text-slate-500 dark:text-slate-400';

  const linkClasses =
    variant === 'dark'
      ? 'hover:text-blue-400 focus-visible:ring-blue-500'
      : 'hover:text-blue-700 dark:hover:text-blue-400 focus-visible:ring-blue-700 dark:focus-visible:ring-blue-400';

  const dividerClasses = variant === 'dark' ? 'text-slate-700' : 'text-slate-300 dark:text-slate-700';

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
                <span>{t('nav.findUs')}</span>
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
                <span>{t('nav.helpGuide')}</span>
              </button>
            </>
          )}
        </div>
      </div>
    </footer>
  );
};
