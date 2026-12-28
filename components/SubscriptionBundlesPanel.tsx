import React, { useEffect, useMemo, useState } from 'react';
import {
  addDoc,
  collection,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import { db as firestoreDb } from '../lib/firebase';
import { CHAPA_ENABLED } from '../lib/featureFlags';
import {
  BillingCycle,
  EffectiveSubscriptionState,
  MANUAL_PAYMENT_METHODS,
  ManualPaymentMethod,
  REQUESTABLE_PLAN_IDS,
  SUBSCRIPTION_PLANS,
  SubscriptionPlanId,
  SubscriptionRequestDoc,
  checkResourceLimit,
  getPlanPriceEtb,
} from '../config/subscriptionPlans';

interface SubscriptionBundlesPanelProps {
  organizationId: string;
  organizationName?: string;
  currentUserUid?: string;
  currentUserRole?: string;
  effectiveSubscription: EffectiveSubscriptionState;
  activeStaffCount: number;
  branchesCount: number;
  isDemoMode?: boolean;
  onNotify?: (message: string, tone?: 'success' | 'error') => void;
}

const STATUS_BADGE_CLASSES: Record<string, string> = {
  TRIAL: 'bg-blue-100 text-blue-800 dark:bg-blue-950/70 dark:text-blue-300 border-blue-200 dark:border-blue-800',
  ACTIVE: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  GRACE: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  EXPIRED: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800',
  PENDING: 'bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300 border-amber-200 dark:border-amber-800',
  APPROVED: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800',
  REJECTED: 'bg-rose-100 text-rose-800 dark:bg-rose-950/70 dark:text-rose-300 border-rose-200 dark:border-rose-800',
};

function formatDate(ms?: number | null): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

export const SubscriptionBundlesPanel: React.FC<SubscriptionBundlesPanelProps> = ({
  organizationId,
  organizationName,
  currentUserUid,
  currentUserRole,
  effectiveSubscription,
  activeStaffCount,
  branchesCount,
  isDemoMode = false,
  onNotify,
}) => {
  const isOwner = String(currentUserRole || '').toLowerCase() === 'owner';

  const [requestedPlanId, setRequestedPlanId] = useState<Exclude<SubscriptionPlanId, 'trial'>>(
    effectiveSubscription.planId === 'trial'
      ? 'pro_growth'
      : effectiveSubscription.planId
  );
  const [billingCycle, setBillingCycle] = useState<BillingCycle>('monthly');
  const [paymentMethod, setPaymentMethod] = useState<ManualPaymentMethod>('telebirr');
  const [transactionRef, setTransactionRef] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [requests, setRequests] = useState<SubscriptionRequestDoc[]>([]);
  const [requestsError, setRequestsError] = useState<string | null>(null);

  const staffLimit = useMemo(
    () => checkResourceLimit(activeStaffCount, effectiveSubscription.maxStaff),
    [activeStaffCount, effectiveSubscription.maxStaff]
  );

  const branchLimit = useMemo(
    () => checkResourceLimit(branchesCount, effectiveSubscription.maxBranches),
    [branchesCount, effectiveSubscription.maxBranches]
  );

  useEffect(() => {
    if (!isOwner || !organizationId || !firestoreDb || isDemoMode) {
      setRequests([]);
      return;
    }

    const q = query(
      collection(firestoreDb, 'subscriptionRequests'),
      where('organizationId', '==', organizationId),
      limit(25)
    );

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
        setRequestsError(null);
      },
      (err) => {
        setRequestsError(err?.message || 'Unable to load upgrade request history.');
      }
    );

    return () => unsubscribe();
  }, [isOwner, organizationId, isDemoMode]);

  if (!isOwner) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm text-slate-600 dark:text-slate-300">
        Only the Organization Owner can view and manage Subscription &amp; Bundles.
      </div>
    );
  }

  const selectedPlanCfg = SUBSCRIPTION_PLANS[requestedPlanId];
  const selectedPaymentMeta = MANUAL_PAYMENT_METHODS.find((m) => m.id === paymentMethod) || MANUAL_PAYMENT_METHODS[0];
  const selectedAmount = getPlanPriceEtb(requestedPlanId, billingCycle);
  const hasPendingRequest = requests.some((r) => r.status === 'PENDING');

  const handleSubmitRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (isDemoMode) {
      const msg = 'Upgrade request submission is disabled in Demo Simulator Mode.';
      setFeedback({ type: 'error', message: msg });
      onNotify?.(msg, 'error');
      return;
    }

    const cleanRef = transactionRef.trim();
    if (!cleanRef) {
      setFeedback({ type: 'error', message: 'Please enter the payment transaction reference.' });
      return;
    }
    if (cleanRef.length > 120) {
      setFeedback({ type: 'error', message: 'Transaction reference must be 120 characters or fewer.' });
      return;
    }
    if (!firestoreDb || !currentUserUid || !organizationId) {
      setFeedback({ type: 'error', message: 'Missing authenticated organization context. Please sign in again.' });
      return;
    }

    setSubmitting(true);
    try {
      const now = Date.now();
      await addDoc(collection(firestoreDb, 'subscriptionRequests'), {
        organizationId,
        requestedPlanId,
        billingCycle,
        paymentMethod,
        transactionRef: cleanRef,
        status: 'PENDING',
        requestedBy: currentUserUid,
        createdAt: now,
        reviewedBy: null,
        reviewedAt: null,
      });
      setTransactionRef('');
      const msg = `Submitted ${selectedPlanCfg.name} (${billingCycle}) upgrade request for admin verification.`;
      setFeedback({ type: 'success', message: msg });
      onNotify?.(msg, 'success');
    } catch (err: any) {
      const msg = err?.message || 'Unable to submit upgrade request. Verify your owner membership status.';
      setFeedback({ type: 'error', message: msg });
      onNotify?.(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="w-full space-y-5 pb-6">
      {/* Current Plan & Usage Summary */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              {organizationName || organizationId} · Current Bundle
            </p>
            <div className="flex flex-wrap items-center gap-2.5">
              <h3 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">
                {effectiveSubscription.planName}
              </h3>
              <span
                className={`text-[11px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${STATUS_BADGE_CLASSES[effectiveSubscription.status] || STATUS_BADGE_CLASSES.ACTIVE}`}
              >
                {effectiveSubscription.status}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {effectiveSubscription.isTrial && effectiveSubscription.daysRemaining !== null
                ? `${effectiveSubscription.daysRemaining} day${effectiveSubscription.daysRemaining === 1 ? '' : 's'} remaining in your 14-day free trial (ends ${formatDate(effectiveSubscription.trialEndsAt)}).`
                : effectiveSubscription.isGrace && effectiveSubscription.graceDaysRemaining !== null
                  ? `Grace window active: ${effectiveSubscription.graceDaysRemaining} day${effectiveSubscription.graceDaysRemaining === 1 ? '' : 's'} left before workspace becomes read-only.`
                  : effectiveSubscription.isExpired
                    ? 'Plan expired. New orders and staff additions are paused, while historical Sales Reports and this Upgrade Request form remain open.'
                    : effectiveSubscription.currentPeriodEnd
                      ? `Current period ends ${formatDate(effectiveSubscription.currentPeriodEnd)}.`
                      : 'Active workspace subscription.'}
            </p>
          </div>
          {!CHAPA_ENABLED && (
            <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-[11px] font-semibold text-amber-800 dark:text-amber-300">
              <i className="fas fa-circle-info mr-1.5" aria-hidden="true"></i>
              Manual payment verification active (online Chapa checkout disabled)
            </div>
          )}
        </div>

        {/* Usage Bars */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <i className="fas fa-store text-blue-600 dark:text-blue-400" aria-hidden="true"></i>
                Branches Used
              </span>
              <span className="tabular-nums text-slate-900 dark:text-white">
                {branchLimit.current} / {branchLimit.max}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${branchLimit.isAtLimit ? 'bg-amber-500' : 'bg-blue-600'}`}
                style={{ width: `${branchLimit.percentUsed}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {branchLimit.isAtLimit
                ? 'Branch limit reached. Request Pro Multi-Branch or Enterprise to add more branches.'
                : `${branchLimit.remaining} branch slot${branchLimit.remaining === 1 ? '' : 's'} remaining.`}
            </p>
          </div>

          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span className="text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                <i className="fas fa-users text-emerald-600 dark:text-emerald-400" aria-hidden="true"></i>
                Active Staff Used
              </span>
              <span className="tabular-nums text-slate-900 dark:text-white">
                {staffLimit.current} / {staffLimit.max}
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${staffLimit.isAtLimit ? 'bg-amber-500' : 'bg-emerald-600'}`}
                style={{ width: `${staffLimit.percentUsed}%` }}
              />
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {staffLimit.isAtLimit
                ? 'Staff limit reached. Upgrade your bundle to register additional staff.'
                : `${staffLimit.remaining} staff seat${staffLimit.remaining === 1 ? '' : 's'} remaining.`}
            </p>
          </div>
        </div>
      </section>

      {/* Plan Cards */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 px-1">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white">
            Available Bundles
          </h4>
          <div className="inline-flex rounded-xl p-0.5 bg-slate-200/80 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700">
            {(['monthly', 'annual'] as BillingCycle[]).map((cycle) => (
              <button
                key={cycle}
                type="button"
                onClick={() => setBillingCycle(cycle)}
                className={`px-3 py-1 rounded-lg text-xs font-semibold capitalize transition-colors cursor-pointer ${
                  billingCycle === cycle
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cycle === 'annual' ? 'Annual (Save ~17%)' : 'Monthly'}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3.5">
          {REQUESTABLE_PLAN_IDS.map((planId) => {
            const plan = SUBSCRIPTION_PLANS[planId];
            const isCurrent = effectiveSubscription.planId === planId && effectiveSubscription.status === 'ACTIVE';
            const isSelected = requestedPlanId === planId;
            const price = getPlanPriceEtb(planId, billingCycle);
            return (
              <button
                key={planId}
                type="button"
                onClick={() => setRequestedPlanId(planId)}
                className={`text-left p-4 rounded-2xl border transition-all flex flex-col gap-3 cursor-pointer ${
                  isSelected
                    ? 'bg-blue-50/70 dark:bg-blue-950/30 border-blue-600 dark:border-blue-500 ring-1 ring-blue-600/30'
                    : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm font-bold text-slate-900 dark:text-white">{plan.name}</p>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">{plan.tagline}</p>
                  </div>
                  {isCurrent ? (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 shrink-0">
                      Current
                    </span>
                  ) : plan.highlighted ? (
                    <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300 shrink-0">
                      Popular
                    </span>
                  ) : null}
                </div>

                <div>
                  <p className="text-xl font-black text-slate-900 dark:text-white tabular-nums">
                    {plan.isCustom ? 'Custom' : `ETB ${price.toLocaleString()}`}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {plan.isCustom ? 'Starting tier / contact admin' : `per ${billingCycle === 'annual' ? 'year' : 'month'}`}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 text-[11px] font-semibold">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {plan.isCustom ? '99+ branches' : `${plan.maxBranches} branch${plan.maxBranches === 1 ? '' : 'es'}`}
                  </span>
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {plan.isCustom ? '999+ staff' : `${plan.maxStaff} staff`}
                  </span>
                </div>

                <ul className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300 pt-1 border-t border-slate-100 dark:border-slate-800">
                  {plan.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-1.5">
                      <i className="fas fa-check text-emerald-600 dark:text-emerald-400 mt-0.5 text-[10px]" aria-hidden="true"></i>
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
      </section>

      {/* Upgrade Request Form */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="space-y-1">
          <h4 className="text-base font-bold text-slate-900 dark:text-white">
            Submit Upgrade / Renewal Request
          </h4>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Complete payment using Telebirr, Bank Transfer, or Awash Pay, then submit your reference below. A platform administrator will verify and activate your bundle.
          </p>
        </div>

        {hasPendingRequest && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs font-medium text-amber-800 dark:text-amber-300">
            You already have a <strong>PENDING</strong> request awaiting platform admin review.
          </div>
        )}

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

        <form onSubmit={handleSubmitRequest} className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Requested Bundle
            </label>
            <select
              value={requestedPlanId}
              onChange={(e) => setRequestedPlanId(e.target.value as Exclude<SubscriptionPlanId, 'trial'>)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
            >
              {REQUESTABLE_PLAN_IDS.map((pid) => (
                <option key={pid} value={pid}>
                  {SUBSCRIPTION_PLANS[pid].name} ({SUBSCRIPTION_PLANS[pid].isCustom ? 'Custom' : `${SUBSCRIPTION_PLANS[pid].maxBranches} br / ${SUBSCRIPTION_PLANS[pid].maxStaff} staff`})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Billing Cycle
            </label>
            <select
              value={billingCycle}
              onChange={(e) => setBillingCycle(e.target.value as BillingCycle)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
            >
              <option value="monthly">Monthly — ETB {getPlanPriceEtb(requestedPlanId, 'monthly').toLocaleString()}</option>
              <option value="annual">Annual — ETB {getPlanPriceEtb(requestedPlanId, 'annual').toLocaleString()}</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Payment Method
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as ManualPaymentMethod)}
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
            >
              {MANUAL_PAYMENT_METHODS.map((m) => (
                <option key={m.id} value={m.id}>{m.label}</option>
              ))}
            </select>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">{selectedPaymentMeta.instructions}</p>
          </div>

          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Transaction Reference
            </label>
            <input
              type="text"
              required
              maxLength={120}
              value={transactionRef}
              onChange={(e) => setTransactionRef(e.target.value)}
              placeholder="e.g. TLB20261228XYZ"
              className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-sm font-medium text-slate-900 dark:text-white outline-none focus:border-blue-600"
            />
          </div>

          <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2">
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Total due: <strong className="tabular-nums">ETB {selectedAmount.toLocaleString()}</strong> ({billingCycle})
            </p>
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[42px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer"
            >
              {submitting ? 'Submitting...' : 'Submit Upgrade Request'}
            </button>
          </div>
        </form>
      </section>

      {/* Organization Request History */}
      <section className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">
          Your Upgrade Request History
        </h4>
        {requestsError && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{requestsError}</p>
        )}
        {requests.length === 0 ? (
          <p className="text-xs text-slate-500 dark:text-slate-400">
            No upgrade requests submitted yet.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-[11px] uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  <th className="py-2 pr-3">Plan</th>
                  <th className="py-2 pr-3">Cycle</th>
                  <th className="py-2 pr-3">Method</th>
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Submitted</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {requests.map((req) => (
                  <tr key={req.id} className="text-slate-700 dark:text-slate-200">
                    <td className="py-2.5 pr-3 font-semibold whitespace-nowrap">
                      {SUBSCRIPTION_PLANS[req.requestedPlanId]?.name || req.requestedPlanId}
                    </td>
                    <td className="py-2.5 pr-3 capitalize">{req.billingCycle}</td>
                    <td className="py-2.5 pr-3 capitalize">{String(req.paymentMethod || '').replace(/_/g, ' ')}</td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">{req.transactionRef}</td>
                    <td className="py-2.5 pr-3">
                      <span
                        className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full border ${STATUS_BADGE_CLASSES[req.status] || ''}`}
                      >
                        {req.status}
                      </span>
                    </td>
                    <td className="py-2.5 whitespace-nowrap text-slate-500 dark:text-slate-400">
                      {formatDate(req.createdAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
