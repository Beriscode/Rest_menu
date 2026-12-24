import React from 'react';
import { APP_NAME, APP_SUBTITLE, APP_TAGLINE } from '../constants';
import { RestMenuLogo } from './RestMenuLogo';

export const InitializationPending = () => (
  <div className="fixed inset-0 bg-[#0a120e] flex items-center justify-center z-[3000] p-6">
    <div className="max-w-md text-center text-white p-8 animate-in fade-in duration-700">
      <div className="flex justify-center mb-6">
        <RestMenuLogo size={80} className="rounded-3xl shadow-2xl ring-1 ring-white/10" />
      </div>
      <p className="text-3xl font-extrabold tracking-tight text-white">{APP_NAME}</p>
      <p className="mt-2 text-xs font-semibold uppercase tracking-[0.18em] text-[#84cc16]">
        {APP_SUBTITLE}
      </p>
      <h1 className="mt-6 text-lg font-bold uppercase tracking-tight text-white">
        System Initialization Pending
      </h1>
      <p className="mt-2 text-slate-300 text-sm font-medium">
        Core system configuration has not been completed.
        Please contact the System Administrator.
      </p>
      <p className="mt-5 text-xs font-medium text-slate-400">{APP_TAGLINE}</p>
    </div>
  </div>
);