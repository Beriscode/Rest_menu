import React, { useEffect, useState } from 'react';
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

function getDefaultSlotValue(): string {
  const d = new Date(Date.now() + 2 * 60 * 60 * 1000);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15, 0, 0);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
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
  const [guestName, setGuestName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [partySize, setPartySize] = useState('2');
  const [dateTimeValue, setDateTimeValue] = useState(() => getDefaultSlotValue());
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
    setDateTimeValue(getDefaultSlotValue());
  }, [isOpen]);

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
    const parsedGuests = Number(partySize);
    const slotMs = new Date(dateTimeValue).getTime();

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
    if (!Number.isInteger(parsedGuests) || parsedGuests < 1 || parsedGuests > 50) {
      setError('Party size must be a whole number between 1 and 50.');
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
          guests: parsedGuests,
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
        partySize: parsedGuests,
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
        guests: parsedGuests,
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
    setPartySize('2');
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
      <div className="bg-white dark:bg-[#0f1b15] border border-border rounded-2xl w-full max-w-md shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-4 border-b border-border">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <i className="fas fa-calendar-plus text-brand-600 dark:text-[#84cc16]"></i>
              Reserve a Table
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {organizationName} · Pending staff confirmation
            </p>
          </div>
          <button
            type="button"
            disabled={isSubmitting}
            onClick={resetAndClose}
            className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-[#16251d] text-slate-500 hover:text-slate-900 dark:hover:text-white"
            aria-label="Close reservation modal"
          >
            <i className="fas fa-times text-xs"></i>
          </button>
        </div>

        {submittedRef ? (
          <div className="p-6 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center">
              <i className="fas fa-clock text-xl"></i>
            </div>
            <div>
              <h4 className="text-base font-bold text-slate-900 dark:text-white">Request Received</h4>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Your reservation is <span className="font-semibold text-amber-700 dark:text-amber-300">PENDING</span>{' '}
                confirmation by {organizationName} staff.
              </p>
            </div>
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs space-y-1 text-left">
              <div className="flex justify-between">
                <span className="text-slate-500">Reference</span>
                <span className="font-bold text-slate-900 dark:text-white">{submittedRef.id}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Guest</span>
                <span className="font-semibold text-slate-900 dark:text-white">{submittedRef.name}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Party Size</span>
                <span className="font-semibold text-slate-900 dark:text-white">{submittedRef.guests} guests</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Requested Time</span>
                <span className="font-semibold text-slate-900 dark:text-white">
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
              className="w-full py-2.5 rounded-xl bg-brand-600 dark:bg-[#84cc16] text-white dark:text-slate-950 text-xs font-bold hover:opacity-90"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="p-5 space-y-3.5">
            {error && (
              <div className="px-3.5 py-2.5 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-200 dark:border-rose-700 text-rose-800 dark:text-rose-200 text-xs font-medium">
                {error}
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                maxLength={120}
                value={guestName}
                onChange={(e) => setGuestName(e.target.value)}
                placeholder="Your name"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Phone
                </label>
                <input
                  type="tel"
                  maxLength={40}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+251 9..."
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Email
                </label>
                <input
                  type="email"
                  maxLength={160}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Guests *
                </label>
                <input
                  type="number"
                  min={1}
                  max={50}
                  step={1}
                  required
                  value={partySize}
                  onChange={(e) => setPartySize(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  Date &amp; Time *
                </label>
                <input
                  type="datetime-local"
                  required
                  value={dateTimeValue}
                  onChange={(e) => setDateTimeValue(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1">
                Special Requests
              </label>
              <textarea
                rows={2}
                maxLength={500}
                value={specialRequests}
                onChange={(e) => setSpecialRequests(e.target.value)}
                placeholder="High chair, window seat, allergies..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-brand-600/40"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={isSubmitting}
                onClick={resetAndClose}
                className="px-4 py-2 rounded-xl border border-border text-xs font-semibold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-xl bg-brand-600 dark:bg-[#84cc16] text-white dark:text-slate-950 text-xs font-bold hover:opacity-90 disabled:opacity-50 flex items-center gap-2"
              >
                {isSubmitting && <i className="fas fa-spinner fa-spin"></i>}
                Request Reservation
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
