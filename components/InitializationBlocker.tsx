
import React from 'react';
import { Button } from './Button';
import { logoutUser } from '../utils/auth';
import { APP_NAME, APP_SUBTITLE, APP_TAGLINE } from '../constants';
import { RestMenuLogo } from './RestMenuLogo';

interface InitializationBlockerProps {
  isSuperAdmin: boolean;
}

/**
 * Security Node: Initialization Interceptor
 * Prevents access to operational modules if the core system is not validated.
 */
export const InitializationBlocker: React.FC<InitializationBlockerProps> = ({ isSuperAdmin }) => {
  return (
    <div className="fixed inset-0 z-[3000] bg-[#0a120e] flex items-center justify-center p-6 overflow-hidden">
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,rgba(132,204,22,0.12)_0%,rgba(15,106,46,0.06)_36%,transparent_70%)] pointer-events-none"></div>

      <div className="max-w-lg w-full text-center bg-[#0f1b15]/95 backdrop-blur-xl p-10 sm:p-12 rounded-[2.5rem] border border-[#263830] shadow-2xl relative z-10">
        <div className="flex justify-center mb-6">
          <RestMenuLogo size={76} className="rounded-3xl shadow-2xl ring-1 ring-white/10" />
        </div>

        <p className="text-xl font-extrabold tracking-tight text-white leading-none">{APP_NAME}</p>
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#84cc16] mt-2">{APP_SUBTITLE}</p>

        <h1 className="text-2xl font-black text-white uppercase tracking-tight mt-6 mb-3 leading-tight">
          System Validation Required
        </h1>

        <p className="text-slate-300 font-medium mb-8 leading-relaxed text-sm">
          The {APP_NAME} workspace has not been initialized yet.
          Please contact the System Administrator to complete setup.
        </p>

        <div className="bg-[#0a120e] p-5 rounded-2xl mb-8 border border-[#263830]">
          <p className="text-[10px] font-black text-[#84cc16] uppercase tracking-[0.25em] mb-1.5 leading-none">
            {APP_TAGLINE}
          </p>
          <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-widest leading-relaxed">
            CORE_INIT_PENDING
          </p>
        </div>

        <Button onClick={() => logoutUser()} variant="danger" className="w-full h-12 rounded-xl font-bold uppercase text-xs tracking-widest">
          Sign Out
        </Button>
      </div>
    </div>
  );
};
