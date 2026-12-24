import React from 'react';
import { APP_NAME, APP_SUBTITLE, APP_TAGLINE } from '../constants';

interface RestMenuLogoProps {
  size?: number;
  className?: string;
}

export const RestMenuLogo: React.FC<RestMenuLogoProps> = ({ size = 40, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 128 128"
    fill="none"
    role="img"
    aria-label={`${APP_NAME} logo`}
    className={`shrink-0 ${className}`}
  >
    <rect width="128" height="128" rx="28" fill="#0e1a13" />
    <rect
      x="4"
      y="4"
      width="120"
      height="120"
      rx="24"
      stroke="#84cc16"
      strokeOpacity="0.38"
      strokeWidth="3"
    />
    <circle cx="64" cy="30" r="6" fill="#84cc16" />
    <circle cx="64" cy="30" r="10.5" stroke="#84cc16" strokeOpacity="0.38" strokeWidth="2.5" />
    <path
      d="M26 78C26 57.013 43.013 40 64 40C84.987 40 102 57.013 102 78"
      stroke="#ffffff"
      strokeWidth="6.5"
      strokeLinecap="round"
    />
    <path
      d="M41 72C41 59.85 51.297 50 64 50C70.9 50 77.09 52.91 81.3 57.5"
      stroke="#84cc16"
      strokeWidth="4.5"
      strokeLinecap="round"
    />
    <rect x="20" y="83" width="88" height="9" rx="4.5" fill="#84cc16" />
    <rect x="40" y="99" width="22" height="5" rx="2.5" fill="#ffffff" fillOpacity="0.9" />
    <rect x="68" y="99" width="20" height="5" rx="2.5" fill="#84cc16" fillOpacity="0.85" />
  </svg>
);

interface SplashScreenProps {
  message?: string;
  fullScreen?: boolean;
}

export const SplashScreen: React.FC<SplashScreenProps> = ({
  message = 'Preparing your workspace...',
  fullScreen = true,
}) => (
  <div
    className={`relative flex flex-col items-center justify-center overflow-hidden bg-[#0a120e] text-white px-6 py-10 ${
      fullScreen ? 'min-h-[100dvh] w-full' : 'min-h-full w-full'
    }`}
  >
    <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(132,204,22,0.12)_0%,rgba(15,106,46,0.08)_32%,transparent_68%)]" />
    <div className="relative z-10 flex flex-col items-center text-center max-w-md w-full">
      <div className="relative mb-6 flex items-center justify-center">
        <div className="absolute -inset-3 rounded-[2rem] bg-[#84cc16]/15 blur-xl animate-pulse" />
        <RestMenuLogo
          size={88}
          className="relative rounded-3xl shadow-2xl ring-1 ring-white/10"
        />
      </div>

      <h1 className="text-4xl sm:text-5xl font-extrabold tracking-tight text-white leading-none">
        {APP_NAME}
      </h1>
      <p className="mt-3 text-xs sm:text-sm font-semibold uppercase tracking-[0.18em] text-[#84cc16]">
        {APP_SUBTITLE}
      </p>
      <p className="mt-2.5 text-sm font-medium text-slate-300">
        {APP_TAGLINE}
      </p>

      <div className="mt-8 w-52 flex flex-col items-center gap-3">
        <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
          <div className="h-full w-2/5 rounded-full bg-[#84cc16] animate-pulse" />
        </div>
        <div className="flex items-center gap-2 text-xs font-medium text-slate-400">
          <i className="fas fa-circle-notch fa-spin text-[#84cc16]"></i>
          <span>{message}</span>
        </div>
      </div>
    </div>
  </div>
);
