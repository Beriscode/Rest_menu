import React, { useState, useEffect } from 'react';
import { Button } from './Button';
import { RESTAURANT_NAME } from '../constants';
import { signInWithGoogle, signInWithEmail, resetPassword, signInAsGuest, sanitizeOrganizationId } from '../services/authService';
import { useAuth } from '../contexts/AuthContext';

const GUEST_AVATARS = [
  { icon: 'fa-cat', color: 'bg-indigo-700', name: 'Neko' },
  { icon: 'fa-dog', color: 'bg-emerald-700', name: 'Shiba' },
  { icon: 'fa-dragon', color: 'bg-rose-700', name: 'Draco' },
  { icon: 'fa-otter', color: 'bg-amber-700', name: 'Lutra' },
  { icon: 'fa-hippo', color: 'bg-violet-700', name: 'Hippo' },
  { icon: 'fa-fish', color: 'bg-sky-700', name: 'Mizu' },
];

export const LoginScreen: React.FC = () => {
  const { enterFallbackGuest } = useAuth();
  const [authPath, setAuthPath] = useState<'CHOICE' | 'guest' | 'STAFF_AUTH'>('CHOICE');
  const [staffMode, setStaffMode] = useState<'SIGN_IN' | 'PENDING' | 'FORGOT_PASSWORD'>('SIGN_IN');

  // Guest state
  const [guestName, setGuestName] = useState('');
  const [selectedAvatar, setSelectedAvatar] = useState(GUEST_AVATARS[0]);

  // Staff state
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [resetSentTo, setResetSentTo] = useState<string | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    setError(null);
    setIsLoading(false);
    if (staffMode !== 'FORGOT_PASSWORD') {
      setEmail('');
    }
    setPassword('');
  }, [authPath, staffMode]);

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      await signInWithEmail(email, password);
      // Auth context will pick up the change
    } catch (err: any) {
      setError(err.message || 'Authentication failed.');
      setIsLoading(false);
    }
  };

  const handlePasswordReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);
    try {
      await resetPassword(email);
      setResetSentTo(email);
    } catch (err: any) {
      setError(err.message || 'Failed to send reset link.');
    } finally {
      setIsLoading(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setIsLoading(true);
    try {
      await signInWithGoogle();
      // Auth context will pick up the change
    } catch (err: any) {
      setError(err.message);
      setIsLoading(false);
    }
  };

  const handleGuestLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsLoading(true);

    try {
      const urlParams = new URLSearchParams(window.location.search);
      const orgId = sanitizeOrganizationId(urlParams.get('org'));
      const cleanName = guestName.trim() || 'Guest Client';

      const result = await signInAsGuest(cleanName, selectedAvatar.icon, selectedAvatar.color, orgId);
      if (result.isFallback) {
        enterFallbackGuest(
          {
            name: cleanName,
            avatar: selectedAvatar.icon,
            color: selectedAvatar.color,
            organizationId: orgId
          },
          result.providerDisabled
            ? 'Live cloud guest ordering requires Anonymous Sign-In to be enabled in Firebase Console. Browsing in local catalog mode.'
            : undefined
        );
      }
    } catch (err: any) {
      setError(err?.message || 'Unable to start guest session. Please try again.');
      setIsLoading(false);
    }
  };

  return (
    <div className="min-h-[100dvh] w-full flex flex-col items-center justify-center p-3 sm:p-4 bg-[#f4f7f4] dark:bg-[#0a120e] overflow-x-hidden relative transition-colors duration-150">
      <div className="w-full max-w-sm bg-surface rounded-xl border border-border shadow-xl overflow-hidden z-10 p-4 sm:p-5 space-y-4">
        {/* Compact Brand Header */}
        <div className="flex items-center gap-3 pb-3 border-b border-border">
          <div className="w-9 h-9 bg-brand-600 dark:bg-[#84cc16] text-white dark:text-[#0a140d] rounded-lg flex items-center justify-center text-sm shrink-0">
            <i className="fas fa-bolt-lightning"></i>
          </div>
          <div className="min-w-0">
            <h1 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight leading-tight truncate">
              {RESTAURANT_NAME}
            </h1>
            <p className="text-xs font-medium text-brand-700 dark:text-[#bef264] leading-tight truncate">
              Sign in to continue
            </p>
          </div>
        </div>

        {authPath === 'CHOICE' && (
          <div className="space-y-4">
            <div>
              <h2 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight">Welcome</h2>
              <p className="text-sm text-muted-foreground mt-0.5">Choose how you would like to enter.</p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              <button
                type="button"
                onClick={() => setAuthPath('guest')}
                className="group w-full min-h-[56px] bg-brand-600 hover:bg-brand-700 text-white border-brand-700 dark:bg-[#84cc16] dark:hover:bg-[#9be034] dark:text-[#0a140d] dark:border-[#65a30d] rounded-lg flex items-center justify-between px-3.5 py-2.5 transition-colors border whitespace-nowrap shrink-0 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 bg-white/15 dark:bg-[#0a140d]/10 rounded-lg flex items-center justify-center text-white dark:text-[#0a140d] text-sm shrink-0">
                    <i className="fas fa-utensils"></i>
                  </div>
                  <div className="text-left min-w-0">
                    <span className="block font-semibold text-sm leading-tight">Dine-In Guest</span>
                    <span className="block text-emerald-50 dark:text-[#14261b] text-xs leading-tight mt-0.5">Browse menu &amp; place an order</span>
                  </div>
                </div>
                <i className="fas fa-arrow-right text-xs text-white dark:text-[#0a140d] shrink-0 group-hover:translate-x-0.5 transition-transform"></i>
              </button>

              <button
                type="button"
                onClick={() => { setAuthPath('STAFF_AUTH'); setStaffMode('SIGN_IN'); }}
                className="group w-full min-h-[56px] bg-slate-100 hover:bg-slate-200 dark:bg-[#16251d] dark:hover:bg-[#1e3228] border border-border rounded-lg flex items-center justify-between px-3.5 py-2.5 transition-colors text-[#0e1a13] dark:text-[#f0f5f1] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-8 h-8 bg-white dark:bg-[#0f1b15] border border-border rounded-lg flex items-center justify-center text-brand-700 dark:text-[#bef264] text-sm shrink-0">
                    <i className="fas fa-id-card-clip"></i>
                  </div>
                  <div className="text-left min-w-0">
                    <span className="block font-semibold text-sm leading-tight">Staff Sign In</span>
                    <span className="block text-xs text-muted-foreground leading-tight mt-0.5">POS, Kitchen &amp; Admin Access</span>
                  </div>
                </div>
                <i className="fas fa-lock text-xs text-muted-foreground shrink-0"></i>
              </button>
            </div>

            <div className="pt-3 text-center border-t border-border">
              <p className="text-xs text-muted-foreground">Need a staff account?</p>
              <p className="text-xs font-medium text-brand-700 dark:text-[#bef264] mt-0.5">
                Contact your restaurant owner or manager
              </p>
            </div>
          </div>
        )}

        {authPath === 'guest' && (
          <form onSubmit={handleGuestLogin} className="space-y-4 animate-in slide-in-from-right-4 duration-300">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAuthPath('CHOICE')}
                className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-[#16251d] inline-flex items-center justify-center text-[#0e1a13] dark:text-[#f0f5f1] hover:bg-slate-200 dark:hover:bg-[#1e3228] transition-colors border border-border shrink-0 cursor-pointer"
              >
                <i className="fas fa-arrow-left text-xs"></i>
              </button>
              <h2 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight">Guest Persona</h2>
            </div>

            {error && (
              <div className="bg-rose-50 dark:bg-rose-950 border border-rose-400 dark:border-rose-700 p-2.5 rounded-lg text-rose-900 dark:text-rose-100 text-xs font-medium text-center">
                <i className="fas fa-circle-exclamation mr-1.5"></i> {error}
              </div>
            )}

            <div className="space-y-1.5">
              <label className="text-sm font-medium text-[#0e1a13] dark:text-[#f0f5f1] block">Alias Identifier</label>
              <input
                required
                autoFocus
                placeholder="e.g. Alex, Table Guest"
                value={guestName}
                onChange={e => setGuestName(e.target.value)}
                className="w-full h-10 px-3 rounded-lg bg-slate-50 dark:bg-[#16251d] border border-border text-[#0e1a13] dark:text-[#f0f5f1] text-sm focus:border-brand-600 dark:focus:border-[#84cc16] outline-none transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm font-medium text-[#0e1a13] dark:text-[#f0f5f1] block">Visual Proxy Identity</label>
              <div className="grid grid-cols-3 gap-2">
                {GUEST_AVATARS.map((av, i) => (
                  <button
                    key={i}
                    type="button"
                    onClick={() => setSelectedAvatar(av)}
                    className={`h-16 rounded-lg flex flex-col items-center justify-center gap-1 transition-colors border cursor-pointer ${
                      selectedAvatar.icon === av.icon
                        ? `${av.color} text-white border-brand-700 dark:border-[#84cc16]`
                        : 'bg-slate-50 dark:bg-[#16251d] text-slate-800 dark:text-slate-100 border-border hover:bg-slate-100 dark:hover:bg-[#1e3228]'
                    }`}
                  >
                    <i className={`fas ${av.icon} text-lg`}></i>
                    <span className="text-[11px] font-medium">{av.name}</span>
                  </button>
                ))}
              </div>
            </div>

            <Button type="submit" isLoading={isLoading} className="w-full h-10 text-sm whitespace-nowrap shrink-0">
              Initialize Session
            </Button>
          </form>
        )}

        {authPath === 'STAFF_AUTH' && staffMode !== 'PENDING' && (
          <div className="space-y-3.5 animate-in slide-in-from-right-4 duration-300">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setAuthPath('CHOICE')}
                className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-[#16251d] inline-flex items-center justify-center text-[#0e1a13] dark:text-[#f0f5f1] hover:bg-slate-200 dark:hover:bg-[#1e3228] transition-colors border border-border shrink-0 cursor-pointer"
              >
                <i className="fas fa-arrow-left text-xs"></i>
              </button>
              <h2 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight">Auth Console</h2>
            </div>

            {error && (
              <div className="bg-rose-50 dark:bg-rose-950 border border-rose-400 dark:border-rose-700 p-2.5 rounded-lg text-rose-900 dark:text-rose-100 text-xs font-medium text-center">
                <i className="fas fa-circle-exclamation mr-1.5"></i> {error}
              </div>
            )}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={isLoading}
              className="w-full h-10 bg-white dark:bg-[#16251d] text-slate-900 dark:text-white rounded-lg inline-flex items-center justify-center gap-2 font-medium text-sm hover:bg-slate-100 dark:hover:bg-[#1e3228] transition-colors border border-border cursor-pointer disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <img src="https://www.gstatic.com/firebasejs/ui/2.0.0/images/auth/google.svg" className="w-4 h-4 shrink-0" alt="Google" />
              Continue with Google
            </button>

            <div className="flex items-center gap-2.5 text-muted-foreground">
              <div className="h-px flex-1 bg-border"></div>
              <span className="text-[11px] font-medium whitespace-nowrap">or use email</span>
              <div className="h-px flex-1 bg-border"></div>
            </div>

            <form onSubmit={handleStaffSubmit} className="space-y-3">
              <div className="space-y-1">
                <label className="text-sm font-medium text-[#0e1a13] dark:text-[#f0f5f1] block">Secure Link (Email)</label>
                <input
                  required
                  type="email"
                  placeholder="crew@example.com"
                  value={email}
                  onChange={e => setEmail(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#16251d] border border-border text-[#0e1a13] dark:text-[#f0f5f1] text-sm outline-none focus:border-brand-600 dark:focus:border-[#84cc16] transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between items-center gap-2">
                  <label className="text-sm font-medium text-[#0e1a13] dark:text-[#f0f5f1]">Passphrase</label>
                  <button
                    type="button"
                    onClick={() => setStaffMode('FORGOT_PASSWORD')}
                    className="text-xs text-brand-700 dark:text-[#bef264] font-medium hover:underline cursor-pointer whitespace-nowrap"
                  >
                    Forgot password?
                  </button>
                </div>
                <input
                  required
                  type="password"
                  placeholder="••••••••"
                  value={password}
                  onChange={e => setPassword(e.target.value)}
                  className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#16251d] border border-border text-[#0e1a13] dark:text-[#f0f5f1] text-sm outline-none focus:border-brand-600 dark:focus:border-[#84cc16] transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400"
                />
              </div>

              <Button type="submit" isLoading={isLoading} className="w-full h-10 text-sm whitespace-nowrap shrink-0">
                Verify Authority
              </Button>
            </form>

            <p className="text-center text-xs text-muted-foreground">
              Staff accounts are provisioned by your Manager or Owner
            </p>
          </div>
        )}

        {staffMode === 'FORGOT_PASSWORD' && (
          <div className="space-y-3.5 animate-in slide-in-from-right-4 duration-300">
            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => { setStaffMode('SIGN_IN'); setResetSentTo(null); setError(null); }}
                className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-[#16251d] inline-flex items-center justify-center text-[#0e1a13] dark:text-[#f0f5f1] hover:bg-slate-200 dark:hover:bg-[#1e3228] transition-colors border border-border shrink-0 cursor-pointer"
              >
                <i className="fas fa-arrow-left text-xs"></i>
              </button>
              <h2 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight">Reset Password</h2>
            </div>

            {error && (
              <div className="bg-rose-50 dark:bg-rose-950 border border-rose-400 dark:border-rose-700 p-2.5 rounded-lg text-rose-900 dark:text-rose-100 text-xs font-medium text-center">
                <i className="fas fa-circle-exclamation mr-1.5"></i> {error}
              </div>
            )}

            {resetSentTo ? (
              <div className="text-center space-y-4 py-3 animate-in zoom-in-95 duration-300">
                <div className="w-12 h-12 bg-emerald-50 dark:bg-emerald-950 text-brand-700 dark:text-[#84cc16] rounded-full flex items-center justify-center text-xl mx-auto border border-emerald-400 dark:border-[#84cc16]/50">
                  <i className="fas fa-envelope-circle-check"></i>
                </div>
                <p className="text-slate-700 dark:text-slate-200 text-sm">
                  We sent a password reset link to <strong className="text-[#0e1a13] dark:text-white">{resetSentTo}</strong>
                </p>
                <Button
                  onClick={() => { setStaffMode('SIGN_IN'); setResetSentTo(null); }}
                  className="w-full h-10 text-sm whitespace-nowrap shrink-0"
                >
                  Sign In
                </Button>
              </div>
            ) : (
              <form onSubmit={handlePasswordReset} className="space-y-3">
                <p className="text-muted-foreground text-sm leading-snug">
                  Enter your email address and we will send a password reset link.
                </p>
                <div className="space-y-1">
                  <label className="text-sm font-medium text-[#0e1a13] dark:text-[#f0f5f1] block">Secure Link (Email)</label>
                  <input
                    required
                    type="email"
                    placeholder="crew@example.com"
                    value={email}
                    onChange={e => setEmail(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-[#16251d] border border-border text-[#0e1a13] dark:text-[#f0f5f1] text-sm outline-none focus:border-brand-600 dark:focus:border-[#84cc16] transition-colors placeholder:text-slate-500 dark:placeholder:text-slate-400"
                  />
                </div>
                <Button type="submit" isLoading={isLoading} className="w-full h-10 text-sm whitespace-nowrap shrink-0">
                  Get Reset Link
                </Button>
              </form>
            )}
          </div>
        )}

        {staffMode === 'PENDING' && (
          <div className="text-center space-y-4 py-4 animate-in zoom-in-95 duration-300">
            <div className="w-14 h-14 bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-200 rounded-xl flex items-center justify-center text-2xl mx-auto border border-amber-400 dark:border-amber-600 animate-pulse">
              <i className="fas fa-hourglass-half"></i>
            </div>
            <div className="space-y-1.5">
              <h3 className="text-base font-semibold text-[#0e1a13] dark:text-[#f0f5f1] tracking-tight">Handshake Pending</h3>
              <p className="text-muted-foreground text-sm leading-snug">
                Your identity payload has been transmitted. A System Controller must verify your claims before activation.
              </p>
            </div>
            <Button
              variant="secondary"
              onClick={() => setAuthPath('CHOICE')}
              className="w-full h-10 text-sm whitespace-nowrap shrink-0"
            >
              Return to Landing
            </Button>
          </div>
        )}
      </div>

      {/* Subtle Footer Identifier */}
      <div className="mt-4 flex items-center justify-center gap-3 text-[11px] text-muted-foreground select-none">
        <span className="font-semibold text-[#0e1a13] dark:text-[#f0f5f1]">IRSW</span>
        <span>·</span>
        <span>Operating Core v5.3</span>
      </div>
    </div>
  );
};
