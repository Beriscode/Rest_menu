import React, { useEffect, useMemo, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { db as firestoreDb } from '../lib/firebase';
import {
  SUBSCRIPTION_PLANS,
  SubscriptionRequestDoc,
  buildApprovedSubscriptionPayload,
} from '../config/subscriptionPlans';

interface SubscriberApprovalsPanelProps {
  currentUserUid?: string;
  currentUserRole?: string;
  isDemoMode?: boolean;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800',
};

function formatDateTime(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '—';
  }
}

export const SubscriberApprovalsPanel: React.FC<SubscriberApprovalsPanelProps> = ({
  currentUserUid,
  currentUserRole,
  isDemoMode = false,
  onNotify,
}) => {
  const isSystemAdmin = String(currentUserRole || '').toLowerCase() === 'system_admin';
  const [filter, setFilter] = useState<'PENDING' | 'ALL'>('PENDING');
  const [requests, setRequests] = useState<SubscriptionRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionId, setActionId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  useEffect(() => {
    if (!isSystemAdmin || !firestoreDb || isDemoMode) {
      setLoading(false);
      setRequests([]);
      return;
    }

    setLoading(true);
    const q = query(collection(firestoreDb, 'subscriptionRequests'), limit(100));
    const unsubscribe = onSnapshot(
      q,
      (snap) => {
        const docs: SubscriptionRequestDoc[] = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<SubscriptionRequestDoc, 'id'>),
          }))
          .sort((a, b) => Number(b.createdAt || 0) - Number(a.createdAt || 0));
        setRequests(docs);
        setLoading(false);
        setError(null);
      },
      (err) => {
        setLoading(false);
        setError(err?.message || 'Unable to load subscription requests.');
      }
    );

    return () => unsubscribe();
  }, [isSystemAdmin, isDemoMode]);

  const visibleRequests = useMemo(
    () => (filter === 'PENDING' ? requests.filter((r) => r.status === 'PENDING') : requests),
    [requests, filter]
  );

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'PENDING').length,
    [requests]
  );

  if (!isSystemAdmin) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
        Subscriber Approvals is restricted to Platform System Administrators (`system_admin`).
      </div>
    );
  }

  const handleApprove = async (req: SubscriptionRequestDoc) => {
    if (!firestoreDb || !currentUserUid) {
      setFeedback({ type: 'error', message: 'Authenticated admin session required.' });
      return;
    }
    if (isDemoMode) {
      setFeedback({ type: 'error', message: 'Approvals are disabled in Demo Simulator Mode.' });
      return;
    }

    setFeedback(null);
    setActionId(req.id);
    try {
      const now = Date.now();
      const nextSubscription = buildApprovedSubscriptionPayload(
        req.requestedPlanId,
        req.billingCycle,
        now
      );

      // Atomic batched write: approve request AND update ONLY organizations/{orgId}.subscription
      const batch = writeBatch(firestoreDb);
      batch.update(doc(firestoreDb, 'subscriptionRequests', req.id), {
        status: 'APPROVED',
        reviewedBy: currentUserUid,
        reviewedAt: now,
      });
      batch.update(doc(firestoreDb, 'organizations', req.organizationId), {
        subscription: nextSubscription,
      });
      await batch.commit();

      const msg = `Approved ${SUBSCRIPTION_PLANS[req.requestedPlanId]?.name || req.requestedPlanId} for org "${req.organizationId}".`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to approve subscription request.';
      setFeedback({ type: 'error', message: msg });
      onNotify?.(msg, 'error');
    } finally {
      setActionId(null);
    }
  };

  const handleReject = async (req: SubscriptionRequestDoc) => {
    if (!firestoreDb || !currentUserUid) {
      setFeedback({ type: 'error', message: 'Authenticated admin session required.' });
      return;
    }
    if (isDemoMode) {
      setFeedback({ type: 'error', message: 'Rejections are disabled in Demo Simulator Mode.' });
      return;
    }

    setFeedback(null);
    setActionId(req.id);
    try {
      await updateDoc(doc(firestoreDb, 'subscriptionRequests', req.id), {
        status: 'REJECTED',
        reviewedBy: currentUserUid,
        reviewedAt: Date.now(),
      });
      const msg = `Rejected request ${req.transactionRef} for org "${req.organizationId}".`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Failed to reject subscription request.';
      setFeedback({ type: 'error', message: msg });
      onNotify?.(msg, 'error');
    } finally {
      setActionId(null);
    }
  };

  return (
    <div className="w-full space-y-4 pb-6">
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              Subscriber Approvals
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Platform-level manual payment review. Approving updates the request and writes only <code>organizations/{'{orgId}'}.subscription</code>.
            </p>
          </div>
          <div className="inline-flex rounded-xl p-0.5 bg-slate-200/80 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700">
            <button
              type="button"
              onClick={() => setFilter('PENDING')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                filter === 'PENDING'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              Pending ({pendingCount})
            </button>
            <button
              type="button"
              onClick={() => setFilter('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                filter === 'ALL'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              All ({requests.length})
            </button>
          </div>
        </div>

        {feedback && (
          <div
            className={`p-3 rounded-xl border text-xs font-semibold ${
              feedback.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300'
            }`}
          >
            {feedback.message}
          </div>
        )}

        {error && (
          <div className="p-3 rounded-xl border bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-xs font-semibold text-rose-800 dark:text-rose-300">
            {error}
          </div>
        )}

        {isDemoMode ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Exit Demo Simulator Mode to review live subscription requests.
          </p>
        ) : loading ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
            <i className="fas fa-spinner fa-spin mr-2" aria-hidden="true"></i>
            Loading subscription requests...
          </p>
        ) : visibleRequests.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400 py-4">
            {filter === 'PENDING' ? 'No pending subscription requests.' : 'No subscription requests found.'}
          </p>
        ) : (
          <div className="space-y-3">
            {visibleRequests.map((req) => {
              const plan = SUBSCRIPTION_PLANS[req.requestedPlanId];
              const isBusy = actionId === req.id;
              return (
                <div
                  key={req.id}
                  className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-slate-900 dark:text-white">
                        {req.organizationId}
                      </span>
                      <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                        {plan?.name || req.requestedPlanId} · {req.billingCycle}
                      </span>
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${STATUS_BADGE_CLASSES[req.status] || ''}`}
                      >
                        {req.status}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                      <span>
                        <strong>Method:</strong> {String(req.paymentMethod || '').replace(/_/g, ' ')}
                      </span>
                      <span>
                        <strong>Ref:</strong> <code className="font-mono text-[11px]">{req.transactionRef}</code>
                      </span>
                      <span>
                        <strong>Requested By:</strong> <code className="font-mono text-[11px]">{req.requestedBy}</code>
                      </span>
                      <span>
                        <strong>Submitted:</strong> {formatDateTime(req.createdAt)}
                      </span>
                    </div>
                    {req.reviewedAt && (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Reviewed by <code className="font-mono">{req.reviewedBy || '—'}</code> on {formatDateTime(req.reviewedAt)}
                      </p>
                    )}
                  </div>

                  {req.status === 'PENDING' && (
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleApprove(req)}
                        className="min-h-[38px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                      >
                        {isBusy ? 'Processing...' : 'Approve'}
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleReject(req)}
                        className="min-h-[38px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                      >
                        Reject
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
