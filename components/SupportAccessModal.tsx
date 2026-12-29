import React, { useState } from 'react';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '../lib/firebase';
import { apiFetch, isServerApiEnabled } from '../lib/hostingCapabilities';

export interface ActiveSupportSession {
  organizationId: string;
  reason: string;
  ticketRef?: string;
  loggedAt: number;
  logId?: string;
  delivery: 'FUNCTION' | 'SERVER_API' | 'LOCAL_SESSION';
}

const SUPPORT_SESSION_KEY = 'irsw_support_access_session_v1';

export function getStoredSupportSession(organizationId?: string | null): ActiveSupportSession | null {
  if (!organizationId || typeof sessionStorage === 'undefined') return null;
  try {
    const raw = sessionStorage.getItem(`${SUPPORT_SESSION_KEY}:${organizationId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveSupportSession;
    if (!parsed || parsed.organizationId !== organizationId || !parsed.reason) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearStoredSupportSession(organizationId?: string | null) {
  if (typeof sessionStorage === 'undefined') return;
  try {
    if (organizationId) {
      sessionStorage.removeItem(`${SUPPORT_SESSION_KEY}:${organizationId}`);
    } else {
      Object.keys(sessionStorage)
        .filter((k) => k.startsWith(`${SUPPORT_SESSION_KEY}:`))
        .forEach((k) => sessionStorage.removeItem(k));
    }
  } catch {
    // Ignore
  }
}

interface SupportAccessModalProps {
  isOpen: boolean;
  organizationId: string;
  organizationName?: string;
  onAuthorized: (session: ActiveSupportSession) => void;
  onSignOut: () => void;
}

export const SupportAccessModal: React.FC<SupportAccessModalProps> = ({
  isOpen,
  organizationId,
  organizationName,
  onAuthorized,
  onSignOut,
}) => {
  const [reason, setReason] = useState('');
  const [ticketRef, setTicketRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  const trimmedReason = reason.trim();
  const isValid = trimmedReason.length >= 10;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValid || submitting) return;

    setSubmitting(true);
    setError(null);

    try {
      let logId: string | undefined;
      let delivery: 'FUNCTION' | 'SERVER_API' | 'LOCAL_SESSION' = 'FUNCTION';
      let fnFailed = false;

      if (functions) {
        try {
          const logSupportAccess = httpsCallable(functions, 'logSupportAccess');
          const res = await logSupportAccess({
            organizationId,
            reason: trimmedReason,
            ticketRef: ticketRef.trim() || undefined,
          });
          const data = (res.data || {}) as any;
          if (!data?.success) {
            throw new Error(data?.message || 'Support access log was rejected.');
          }
          logId = typeof data.logId === 'string' ? data.logId : undefined;
        } catch (fnErr: any) {
          fnFailed = true;
          const code = String(fnErr?.code || '');
          const isExplicitRejection =
            code === 'functions/permission-denied' ||
            code === 'functions/unauthenticated' ||
            code === 'functions/invalid-argument';
          if (isExplicitRejection) {
            throw fnErr;
          }
        }
      } else {
        fnFailed = true;
      }

      if (fnFailed) {
        let serverLogged = false;
        if (isServerApiEnabled()) {
          try {
            const token = await auth?.currentUser?.getIdToken().catch(() => null);
            const resp = await apiFetch('/api/support-access-log', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify({
                organizationId,
                reason: trimmedReason,
                ticketRef: ticketRef.trim() || undefined,
              }),
            });
            const body = await resp.json().catch(() => ({}));
            if (resp.status === 400 || resp.status === 401 || resp.status === 403) {
              throw new Error(body?.error || 'Support access log was rejected.');
            }
            if (resp.ok && body?.success) {
              logId = typeof body.logId === 'string' ? body.logId : undefined;
              delivery = 'SERVER_API';
              serverLogged = true;
            }
          } catch (serverErr: any) {
            const msg = String(serverErr?.message || '');
            if (msg.includes('was rejected')) {
              throw serverErr;
            }
            console.warn('[SupportAccess] Server API unavailable, falling back to local session log:', serverErr);
          }
        }

        if (!serverLogged) {
          console.warn(
            '[SupportAccess] logSupportAccess Cloud Function is undeployed or unavailable; recording read-only support session locally.'
          );
          delivery = 'LOCAL_SESSION';
          logId = `local_${Date.now()}`;
        }
      }

      const session: ActiveSupportSession = {
        organizationId,
        reason: trimmedReason,
        ticketRef: ticketRef.trim() || undefined,
        loggedAt: Date.now(),
        logId,
        delivery,
      };
      try {
        sessionStorage.setItem(`${SUPPORT_SESSION_KEY}:${organizationId}`, JSON.stringify(session));
      } catch {
        // Ignore storage error
      }
      onAuthorized(session);
    } catch (err: any) {
      setError(err?.message || 'Failed to record support access reason.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[1200] flex items-center justify-center p-4 bg-slate-950/85 backdrop-blur-sm">
      <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl shadow-2xl overflow-hidden">
        <header className="px-5 py-4 bg-slate-900 text-white flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-400/20 border border-amber-400/40 text-amber-300 flex items-center justify-center shrink-0">
            <i className="fas fa-shield-halved text-base" aria-hidden="true"></i>
          </div>
          <div className="min-w-0">
            <h2 className="text-base font-bold leading-tight">Read-Only Support Access</h2>
            <p className="text-xs text-slate-300 truncate">
              Tenant: {organizationName || organizationId}
            </p>
          </div>
        </header>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            System Administrator access to tenant operational data is strictly <strong>read-only</strong> and audited. Enter a clear support reason to log this session to <code className="font-mono text-[11px] px-1 py-0.5 rounded bg-slate-100 dark:bg-slate-800">supportAccessLogs</code>. If the audit Cloud Function is not yet deployed, the reason is recorded locally for this session.
          </p>

          <div className="space-y-1.5">
            <label htmlFor="support-access-reason" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
              Support Reason <span className="text-rose-600">*</span>
            </label>
            <textarea
              id="support-access-reason"
              rows={3}
              required
              minLength={10}
              maxLength={400}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g., Investigating order sync delay reported by branch manager..."
              className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600 resize-none"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Minimum 10 characters ({trimmedReason.length}/10).
            </p>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="support-access-ticket" className="text-xs font-semibold text-slate-800 dark:text-slate-200 block">
              Ticket / Reference ID <span className="text-slate-400 font-normal">(optional)</span>
            </label>
            <input
              id="support-access-ticket"
              type="text"
              maxLength={64}
              value={ticketRef}
              onChange={(e) => setTicketRef(e.target.value)}
              placeholder="SUP-1042"
              className="w-full min-h-[40px] rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 text-sm text-slate-900 dark:text-white outline-none focus:border-blue-600"
            />
          </div>

          {error && (
            <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-300 dark:border-rose-700 text-xs font-medium text-rose-800 dark:text-rose-200">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={onSignOut}
              className="min-h-[40px] px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              Sign Out
            </button>
            <button
              type="submit"
              disabled={!isValid || submitting}
              className="min-h-[40px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 disabled:cursor-not-allowed text-white text-xs font-semibold cursor-pointer inline-flex items-center gap-2"
            >
              {submitting ? (
                <>
                  <i className="fas fa-spinner fa-spin text-xs" aria-hidden="true"></i>
                  <span>Logging...</span>
                </>
              ) : (
                <>
                  <i className="fas fa-eye text-xs" aria-hidden="true"></i>
                  <span>Continue Read-Only</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
