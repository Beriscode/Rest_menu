import React, { useEffect, useMemo, useState } from 'react';
import { auth } from '../lib/firebase';
import { firestore } from '../services/firestoreService';

interface GuestReservationModalProps {
  isOpen: boolean;
  onClose: () => void;
  organizationId: string;
  organizationName: string;
  userId?: string | null;
  defaultTableId?: string;
  defaultTableNumber?: string;
  mockMode?: boolean;
}

const DEFAULT_DURATION_MINUTES = 90;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function buildDateOptions(): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  for (let i = 0; i < 14; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() + i);
    const value = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
    const label =
      i === 0
        ? `Today, ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
        : i === 1
        ? `Tomorrow, ${d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
        : d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    options.push({ value, label });
  }
  return options;
}

function buildTimeOptions(): Array<{ value: string; label: string }> {
  const options: Array<{ value: string; label: string }> = [];
  const pad = (n: number) => String(n).padStart(2, '0');
  for (let h = 8; h <= 22; h++) {
    for (const m of [0, 30]) {
      if (h === 22 && m > 0) continue;
      const value = `${pad(h)}:${pad(m)}`;
      const hour12 = h % 12 === 0 ? 12 : h % 12;
      const ampm = h >= 12 ? 'PM' : 'AM';
      options.push({ value, label: `${hour12}:${pad(m)} ${ampm}` });
    }
  }
  return options;
}

function getDefaultTime(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  const h = Math.min(22, Math.max(8, d.getHours()));
  const m = d.getMinutes() >= 30 ? 30 : 0;
  return `${pad(h)}:${pad(m)}`;
}

export const GuestReservationModal: React.FC<GuestReservationModalProps> = ({
  isOpen,
  onClose,
  organizationId,
  organizationName,
  userId,
  defaultTableId,
  defaultTableNumber,
  mockMode = false,
}) => {
  const dateOptions = useMemo(() => buildDateOptions(), []);
  const timeOptions = useMemo(() => buildTimeOptions(), []);

  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [partySize, setPartySize] = useState<number>(2);
  const [selectedDate, setSelectedDate] = useState<string>(() => dateOptions[0]?.value || '');
  const [selectedTime, setSelectedTime] = useState<string>(() => getDefaultTime());
  const [specialRequests, setSpecialRequests] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submittedRef, setSubmittedRef] = useState<{
    id: string;
    name: string;
    guests: number;
    time: number;
  } | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    setSubmittedRef(null);
    setSelectedDate(dateOptions[0]?.value || '');
    setSelectedTime(getDefaultTime());
  }, [isOpen, dateOptions]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isSubmitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, isSubmitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedName = guestName.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();
    const trimmedNotes = specialRequests.trim();
    const slotMs = new Date(`${selectedDate}T${selectedTime}:00`).getTime();

    if (!trimmedName) {
      setError('Please enter your name.');
      return;
    }
    if (trimmedName.length > 120) {
      setError('Name must be 120 characters or fewer.');
      return;
    }
    if (!trimmedPhone && !trimmedEmail) {
      setError('Please provide a phone number or email so staff can confirm your booking.');
      return;
    }
    if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      setError('Please enter a valid email address.');
      return;
    }
    if (!Number.isInteger(partySize) || partySize < 1 || partySize > 50) {
      setError('Party size must be between 1 and 50 guests.');
      return;
    }
    if (!Number.isFinite(slotMs) || slotMs < Date.now() + 10 * 60 * 1000) {
      setError('Please choose a date and time at least 15 minutes from now.');
      return;
    }
    if (trimmedNotes.length > 500) {
      setError('Special requests must be 500 characters or fewer.');
      return;
    }

    setIsSubmitting(true);
    setError(null);

    try {
      const uid = auth?.currentUser?.uid || userId || '';

      if (mockMode) {
        setSubmittedRef({
          id: `MOCK-${Date.now().toString().slice(-6)}`,
          name: trimmedName,
          guests: partySize,
          time: slotMs,
        });
        return;
      }

      if (!uid) {
        setError('Guest session is still initializing. Please try again in a moment.');
        return;
      }

      const payload: {
        customerId: string;
        customerName: string;
        customerPhone?: string;
        customerEmail?: string;
        tableId?: string;
        tableNumber?: string;
        partySize: number;
        reservationTime: number;
        durationMinutes: number;
        status: 'PENDING';
        specialRequests?: string;
      } = {
        customerId: uid,
        customerName: trimmedName,
        partySize,
        reservationTime: slotMs,
        durationMinutes: DEFAULT_DURATION_MINUTES,
        status: 'PENDING',
      };

      if (trimmedPhone) payload.customerPhone = trimmedPhone.slice(0, 40);
      if (trimmedEmail) payload.customerEmail = trimmedEmail.slice(0, 160);
      if (defaultTableId) payload.tableId = defaultTableId.slice(0, 64);
      if (defaultTableNumber) payload.tableNumber = defaultTableNumber.slice(0, 32);
      if (trimmedNotes) payload.specialRequests = trimmedNotes;

      const created = await firestore.reservations.create(organizationId, payload, uid);
      setSubmittedRef({
        id: created.id.slice(0, 8).toUpperCase(),
        name: trimmedName,
        guests: partySize,
        time: slotMs,
      });
    } catch (err: any) {
      console.error('Guest reservation request failed:', err);
      setError('Unable to submit your reservation right now. Please try again or contact the restaurant.');
    } finally {
      setIsSubmitting(false);
    }
  };

  const resetAndClose = () => {
    setGuestName('');
    setPhone('');
    setEmail('');
    setPartySize(2);
    setSpecialRequests('');
    setSubmittedRef(null);
    setError(null);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) resetAndClose();
      }}
    >
      <div className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 rounded-3xl w-full max-w-md shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        <div className="flex items-center gap-3 px-5 py-4 border-b border-slate-200/80 dark:border-slate-800 shrink-0">
          <button
            type="button"
            disabled={isSubmitting}
            onClick={resetAndClose}
            className="w-10 h-10 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 cursor-pointer"
            aria-label="Back"
          >
            <i className="fas fa-arrow-left text-sm"></i>
          </button>
          <div className="min-w-0">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white leading-tight truncate">
              Reserve a table
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {organizationName} · Pending confirmation
            </p>
          </div>
        </div>

        {submittedRef ? (
          <div className="p-6 text-center space-y-4 overflow-y-auto">
            <div className="w-14 h-14 mx-auto rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-600 dark:text-rose-300 flex items-center justify-center">
              <i className="fas fa-check text-xl"></i>
            </div>
            <div>
              <h4 className="text-lg font-bold text-slate-900 dark:text-white">Request Received</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Your booking is <span className="font-semibold text-amber-700 dark:text-amber-300">Pending</span>{' '}
                confirmation by {organizationName} staff.
              </p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 text-xs space-y-2 text-left">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-bold text-slate-900 dark:text-white tabular-nums">{submittedRef.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Guest</span>
                <span className="font-semibold text-slate-900 dark:text-white">{submittedRef.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Party size</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">{submittedRef.guests} guests</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Requested time</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {new Date(submittedRef.time).toLocaleString(undefined, {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={resetAndClose}
              className="w-full min-h-[44px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-3 overflow-y-auto">
            {error && (
              <div className="px-3.5 py-2.5 rounded-2xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-medium">
                {error}
              </div>
            )}

            {/* Party size stacked picker row */}
            <div className="min-h-[54px] px-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <i className="fas fa-user-group text-slate-500 dark:text-slate-400 text-sm w-5 text-center"></i>
                <div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-none">Party size</p>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mt-0.5">
                    {partySize} {partySize === 1 ? 'guest' : 'guests'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPartySize((p) => Math.max(1, p - 1))}
                  disabled={partySize <= 1}
                  aria-label="Decrease party size"
                  className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-rose-400 disabled:opacity-40 cursor-pointer"
                >
                  <i className="fas fa-minus text-xs"></i>
                </button>
                <button
                  type="button"
                  onClick={() => setPartySize((p) => Math.min(50, p + 1))}
                  disabled={partySize >= 50}
                  aria-label="Increase party size"
                  className="w-10 h-10 rounded-full bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:border-rose-400 disabled:opacity-40 cursor-pointer"
                >
                  <i className="fas fa-plus text-xs"></i>
                </button>
              </div>
            </div>

            {/* Date dropdown row */}
            <label className="min-h-[54px] px-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center gap-3 cursor-pointer">
              <i className="fas fa-calendar-day text-slate-500 dark:text-slate-400 text-sm w-5 text-center"></i>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-none">Date</span>
                <select
                  value={selectedDate}
                  onChange={(e) => setSelectedDate(e.target.value)}
                  className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white focus:outline-none mt-0.5 cursor-pointer"
                >
                  {dateOptions.map((opt) => (
                    <option key={opt.value} value={opt.value} className="text-slate-900">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </label>

            {/* Time dropdown row */}
            <label className="min-h-[54px] px-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700 flex items-center gap-3 cursor-pointer">
              <i className="fas fa-clock text-slate-500 dark:text-slate-400 text-sm w-5 text-center"></i>
              <div className="flex-1 min-w-0">
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-none">Time</span>
                <select
                  value={selectedTime}
                  onChange={(e) => setSelectedTime(e.target.value)}
                  className="w-full bg-transparent text-sm font-semibold text-slate-900 dark:text-white focus:outline-none mt-0.5 tabular-nums cursor-pointer"
                >
                  {timeOptions.map((opt) => (
                    <option key={opt.value} value={opt.value} className="text-slate-900">
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>
            </label>

            <div className="pt-1 space-y-2.5">
              <input
                type="text"
                required
                maxLength={120}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Full name *"
                className="w-full min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-rose-500"
              />
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <input
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Phone (+251 9...)"
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-rose-500"
                />
                <input
                  type="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full min-h-[44px] px-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-rose-500"
                />
              </div>
              <textarea
                rows={2}
                maxLength={500}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                placeholder="Special requests (optional)"
                className="w-full px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-rose-500 resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full min-h-[48px] mt-2 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold shadow-sm transition-colors disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
            >
              {isSubmitting && <i className="fas fa-spinner fa-spin"></i>}
              Confirm Booking
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
