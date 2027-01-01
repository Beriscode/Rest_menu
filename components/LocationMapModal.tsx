import React, { useEffect, useMemo, useRef, useState } from 'react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db as firestoreDb } from '../lib/firebase';
import { Role } from '../types';
import { PublicBusinessLocationDoc } from '../types/firestoreSchema';
import { FirestoreCollections } from '../services/repository';

export interface LocationMapModalProps {
  isOpen: boolean;
  onClose: () => void;
  organizationId?: string | null;
  organizationName?: string | null;
  userRole?: Role | string | null;
  userId?: string | null;
  mockMode?: boolean;
  mockLocation?: PublicBusinessLocationDoc | null;
  onSaveMockLocation?: (next: PublicBusinessLocationDoc) => void;
}

const MANAGER_ROLES = new Set(['owner', 'manager', 'system_admin', 'super_admin']);

function isFiniteCoord(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function buildOsmEmbedUrl(lat: number, lng: number): string {
  const deltaLat = 0.004;
  const deltaLng = 0.006;
  const left = Math.max(-180, lng - deltaLng).toFixed(6);
  const bottom = Math.max(-85, lat - deltaLat).toFixed(6);
  const right = Math.min(180, lng + deltaLng).toFixed(6);
  const top = Math.min(85, lat + deltaLat).toFixed(6);
  const bbox = encodeURIComponent(`${left},${bottom},${right},${top}`);
  const marker = encodeURIComponent(`${lat.toFixed(6)},${lng.toFixed(6)}`);
  return `https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${marker}`;
}

function buildGoogleMapsLink(loc: PublicBusinessLocationDoc | null): string | null {
  if (!loc) return null;
  const rawUrl = (loc.googleMapsUrl || '').trim();
  if (rawUrl && /^https:\/\/.+/i.test(rawUrl)) {
    return rawUrl;
  }
  if (isFiniteCoord(loc.latitude, -90, 90) && isFiniteCoord(loc.longitude, -180, 180)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${loc.latitude},${loc.longitude}`)}`;
  }
  const addressQuery = [loc.displayName, loc.address, loc.city, loc.country]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(', ');
  if (addressQuery) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(addressQuery)}`;
  }
  return null;
}

function buildFullAddress(loc: PublicBusinessLocationDoc | null): string {
  if (!loc) return '';
  return [loc.address, loc.city, loc.country]
    .map((p) => (p || '').trim())
    .filter(Boolean)
    .join(', ');
}

export const LocationMapModal: React.FC<LocationMapModalProps> = ({
  isOpen,
  onClose,
  organizationId,
  organizationName,
  userRole,
  userId,
  mockMode = false,
  mockLocation = null,
  onSaveMockLocation,
}) => {
  const canEdit = MANAGER_ROLES.has(String(userRole || '').toLowerCase());
  const safeOrgId = (organizationId || '').trim();

  const [activeTab, setActiveTab] = useState<'VIEW' | 'EDIT'>('VIEW');
  const [locationDoc, setLocationDoc] = useState<PublicBusinessLocationDoc | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Edit form fields
  const [formPublic, setFormPublic] = useState(true);
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formCountry, setFormCountry] = useState('');
  const [formLat, setFormLat] = useState('');
  const [formLng, setFormLng] = useState('');
  const [formGoogleUrl, setFormGoogleUrl] = useState('');
  const [formDirections, setFormDirections] = useState('');
  const [formHours, setFormHours] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isLocating, setIsLocating] = useState(false);
  const savingRef = useRef(false);

  const hydrateForm = (data: PublicBusinessLocationDoc | null) => {
    setFormPublic(data?.locationPublic ?? true);
    setFormDisplayName(data?.displayName || organizationName || '');
    setFormAddress(data?.address || '');
    setFormCity(data?.city || '');
    setFormCountry(data?.country || '');
    setFormLat(
      isFiniteCoord(data?.latitude, -90, 90) ? String(data!.latitude) : ''
    );
    setFormLng(
      isFiniteCoord(data?.longitude, -180, 180) ? String(data!.longitude) : ''
    );
    setFormGoogleUrl(data?.googleMapsUrl || '');
    setFormDirections(data?.directionsNote || '');
    setFormHours(data?.openingHours || '');
    setFormPhone(data?.contactPhone || '');
  };

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen) return;
    setActiveTab('VIEW');
    setFormError(null);
    setSaveSuccess(null);
    setCopied(false);

    if (mockMode) {
      setLoading(false);
      setLoadError(null);
      setLocationDoc(mockLocation || null);
      hydrateForm(mockLocation || null);
      return;
    }

    if (!safeOrgId || !firestoreDb) {
      setLoading(false);
      setLoadError(null);
      setLocationDoc(null);
      hydrateForm(null);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoadError(null);

    const ref = doc(firestoreDb, FirestoreCollections.ORGANIZATIONS, safeOrgId, FirestoreCollections.PUBLIC_PROFILE, 'location');
    getDoc(ref)
      .then((snap) => {
        if (cancelled) return;
        const data = snap.exists() ? (snap.data() as PublicBusinessLocationDoc) : null;
        setLocationDoc(data);
        hydrateForm(data);
        setLoading(false);
      })
      .catch((err: any) => {
        if (cancelled) return;
        // Missing/unpublished doc returns permission-denied for guests under strict rules
        const code = String(err?.code || '');
        if (code === 'permission-denied') {
          setLocationDoc(null);
          hydrateForm(null);
          setLoadError(null);
        } else {
          setLoadError(err?.message || 'Unable to load business location.');
        }
        setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, safeOrgId, mockMode, mockLocation, organizationName]);

  const hasValidCoords =
    isFiniteCoord(locationDoc?.latitude, -90, 90) &&
    isFiniteCoord(locationDoc?.longitude, -180, 180);

  const osmEmbedUrl = useMemo(() => {
    if (!hasValidCoords || !locationDoc) return null;
    return buildOsmEmbedUrl(locationDoc.latitude as number, locationDoc.longitude as number);
  }, [hasValidCoords, locationDoc]);

  const googleMapsHref = useMemo(() => buildGoogleMapsLink(locationDoc), [locationDoc]);
  const fullAddress = useMemo(() => buildFullAddress(locationDoc), [locationDoc]);

  const isVisibleToViewer = Boolean(
    locationDoc && (locationDoc.locationPublic || canEdit || Boolean(userRole && userRole !== 'guest'))
  );

  const handleCopyAddress = async () => {
    const textToCopy = [locationDoc?.displayName, fullAddress].filter(Boolean).join(' — ');
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  const handleUseCurrentLocation = () => {
    setFormError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setFormError('Geolocation is not supported in this browser.');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setFormLat(pos.coords.latitude.toFixed(6));
        setFormLng(pos.coords.longitude.toFixed(6));
        setIsLocating(false);
      },
      (err) => {
        setFormError(err.message || 'Location permission denied. Enter coordinates manually.');
        setIsLocating(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || savingRef.current) return;
    setFormError(null);
    setSaveSuccess(null);

    if (!safeOrgId) {
      setFormError('Organization ID is missing.');
      return;
    }

    const latRaw = formLat.trim();
    const lngRaw = formLng.trim();
    let parsedLat: number | null = null;
    let parsedLng: number | null = null;

    if ((latRaw && !lngRaw) || (!latRaw && lngRaw)) {
      setFormError('Please provide both Latitude and Longitude, or leave both empty.');
      return;
    }

    if (latRaw && lngRaw) {
      const nLat = Number(latRaw);
      const nLng = Number(lngRaw);
      if (!Number.isFinite(nLat) || nLat < -90 || nLat > 90) {
        setFormError('Latitude must be a valid number between -90 and 90.');
        return;
      }
      if (!Number.isFinite(nLng) || nLng < -180 || nLng > 180) {
        setFormError('Longitude must be a valid number between -180 and 180.');
        return;
      }
      parsedLat = Number(nLat.toFixed(6));
      parsedLng = Number(nLng.toFixed(6));
    }

    const trimmedUrl = formGoogleUrl.trim();
    if (trimmedUrl && !/^https:\/\/.+/i.test(trimmedUrl)) {
      setFormError('Google Maps link must start with https://');
      return;
    }
    if (trimmedUrl.length > 500) {
      setFormError('Google Maps link must be 500 characters or fewer.');
      return;
    }

    // Build strict payload with zero undefined fields
    const payload: PublicBusinessLocationDoc = {
      organizationId: safeOrgId,
      locationPublic: formPublic,
      latitude: parsedLat,
      longitude: parsedLng,
      updatedAt: Date.now(),
      updatedBy: (userId || 'SYSTEM').slice(0, 128),
    };

    const assignOptional = (
      key: 'displayName' | 'address' | 'city' | 'country' | 'googleMapsUrl' | 'directionsNote' | 'openingHours' | 'contactPhone',
      raw: string,
      maxLen: number
    ) => {
      const val = raw.trim().slice(0, maxLen);
      if (val) payload[key] = val;
    };

    assignOptional('displayName', formDisplayName, 150);
    assignOptional('address', formAddress, 250);
    assignOptional('city', formCity, 100);
    assignOptional('country', formCountry, 100);
    assignOptional('googleMapsUrl', trimmedUrl, 500);
    assignOptional('directionsNote', formDirections, 400);
    assignOptional('openingHours', formHours, 200);
    assignOptional('contactPhone', formPhone, 40);

    savingRef.current = true;
    setIsSaving(true);
    try {
      if (mockMode) {
        onSaveMockLocation?.(payload);
        setLocationDoc(payload);
        setSaveSuccess('Location updated for this mock tenant session.');
        setActiveTab('VIEW');
        return;
      }

      if (!firestoreDb) {
        throw new Error('Database connection is unavailable.');
      }
      const ref = doc(firestoreDb, FirestoreCollections.ORGANIZATIONS, safeOrgId, FirestoreCollections.PUBLIC_PROFILE, 'location');
      await setDoc(ref, payload);
      setLocationDoc(payload);
      setSaveSuccess('Business location saved.');
      setActiveTab('VIEW');
    } catch (err: any) {
      setFormError(err?.message || 'Failed to save location settings.');
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[700] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-150"
      role="dialog"
      aria-modal="true"
      aria-labelledby="location-map-modal-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[88dvh] flex flex-col rounded-2xl bg-white dark:bg-[#0f1b15] border border-border shadow-2xl overflow-hidden text-slate-900 dark:text-[#f0f5f1]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 px-4 sm:px-5 py-3.5 border-b border-border bg-slate-50/80 dark:bg-[#0b1611] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-brand-600/10 dark:bg-[#84cc16]/15 border border-brand-600/20 dark:border-[#84cc16]/30 text-brand-700 dark:text-[#bef264] flex items-center justify-center shrink-0">
              <i className="fas fa-location-dot text-base" aria-hidden="true"></i>
            </div>
            <div className="min-w-0">
              <h2 id="location-map-modal-title" className="text-sm sm:text-base font-bold tracking-tight truncate">
                {locationDoc?.displayName || organizationName || 'Find Us'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Business location, hours &amp; directions
                {mockMode ? ' · Mock Tenant' : ''}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close location modal"
            className="h-8 w-8 rounded-lg border border-border bg-white dark:bg-[#16251d] hover:bg-slate-100 dark:hover:bg-[#1f3328] text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors cursor-pointer"
          >
            <i className="fas fa-times text-xs" aria-hidden="true"></i>
          </button>
        </div>

        {/* Role-gated Tab Bar (only shown when manager/owner/system_admin) */}
        {canEdit && (
          <div className="shrink-0 px-4 sm:px-5 pt-3 pb-2 border-b border-border bg-white dark:bg-[#0f1b15] flex items-center justify-between gap-2">
            <div className="inline-flex p-1 rounded-xl bg-slate-100 dark:bg-[#16251d] border border-border">
              <button
                type="button"
                onClick={() => setActiveTab('VIEW')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'VIEW'
                    ? 'bg-brand-600 text-white dark:bg-[#84cc16] dark:text-[#0a140d] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <i className="fas fa-map-location-dot text-[11px]" aria-hidden="true"></i>
                <span>Map &amp; Info</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setFormError(null);
                  setSaveSuccess(null);
                  setActiveTab('EDIT');
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'EDIT'
                    ? 'bg-brand-600 text-white dark:bg-[#84cc16] dark:text-[#0a140d] shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <i className="fas fa-pen-to-square text-[11px]" aria-hidden="true"></i>
                <span>Edit Location</span>
              </button>
            </div>

            {locationDoc && !locationDoc.locationPublic && (
              <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-800 border border-amber-300 dark:bg-amber-900/50 dark:text-amber-200 dark:border-amber-700 text-[10px] font-bold uppercase tracking-wide">
                Draft (Hidden from Guests)
              </span>
            )}
          </div>
        )}

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto p-4 sm:p-5 space-y-4 custom-scrollbar">
          {saveSuccess && (
            <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200 text-xs font-semibold flex items-center gap-2">
              <i className="fas fa-circle-check" aria-hidden="true"></i>
              <span>{saveSuccess}</span>
            </div>
          )}

          {activeTab === 'VIEW' ? (
            loading ? (
              <div className="py-12 flex flex-col items-center justify-center gap-2 text-slate-500 dark:text-slate-400">
                <i className="fas fa-spinner fa-spin text-2xl text-brand-600 dark:text-[#84cc16]" aria-hidden="true"></i>
                <p className="text-xs font-medium">Loading location details...</p>
              </div>
            ) : loadError ? (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 text-xs font-medium">
                {loadError}
              </div>
            ) : !isVisibleToViewer ? (
              <div className="py-12 px-4 text-center rounded-xl border border-dashed border-border bg-slate-50/50 dark:bg-[#13211a]/40 space-y-3">
                <i className="fas fa-map-pin text-3xl text-slate-400" aria-hidden="true"></i>
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    Location Not Published Yet
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 max-w-sm mx-auto">
                    {canEdit
                      ? 'Add your street address, hours, and map coordinates so guests and applicants can find you.'
                      : 'This venue has not published its public map location yet. Please check back later or contact staff.'}
                  </p>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('EDIT')}
                    className="h-9 px-4 rounded-xl bg-brand-600 dark:bg-[#84cc16] text-white dark:text-[#0a140d] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer inline-flex items-center gap-2"
                  >
                    <i className="fas fa-plus text-[11px]" aria-hidden="true"></i>
                    <span>Add Business Location</span>
                  </button>
                )}
              </div>
            ) : (
              <div className="space-y-3.5">
                {/* Address / Hours / Directions Card */}
                <div className="rounded-xl border border-border bg-slate-50/60 dark:bg-[#13211a]/70 p-4 space-y-3">
                  {fullAddress && (
                    <div className="flex items-start justify-between gap-3">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <i className="fas fa-location-dot text-brand-600 dark:text-[#84cc16] mt-0.5 text-sm shrink-0" aria-hidden="true"></i>
                        <div className="min-w-0">
                          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Address</p>
                          <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white leading-snug">{fullAddress}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={handleCopyAddress}
                        className="h-8 px-2.5 rounded-lg border border-border bg-white dark:bg-[#1a2c23] hover:border-brand-600 dark:hover:border-[#84cc16] text-[11px] font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                      >
                        <i className={`fas ${copied ? 'fa-check text-emerald-600 dark:text-emerald-400' : 'fa-copy'} text-[10px]`} aria-hidden="true"></i>
                        <span>{copied ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  )}

                  {locationDoc?.openingHours && (
                    <div className="flex items-start gap-2.5">
                      <i className="fas fa-clock text-brand-600 dark:text-[#84cc16] mt-0.5 text-xs shrink-0" aria-hidden="true"></i>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Opening Hours</p>
                        <p className="text-xs font-medium text-slate-700 dark:text-slate-200">{locationDoc.openingHours}</p>
                      </div>
                    </div>
                  )}

                  {locationDoc?.contactPhone && (
                    <div className="flex items-start gap-2.5">
                      <i className="fas fa-phone text-brand-600 dark:text-[#84cc16] mt-0.5 text-xs shrink-0" aria-hidden="true"></i>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Desk Phone</p>
                        <a
                          href={`tel:${locationDoc.contactPhone.replace(/[^\d+]/g, '')}`}
                          className="text-xs font-semibold text-brand-700 dark:text-[#bef264] hover:underline"
                        >
                          {locationDoc.contactPhone}
                        </a>
                      </div>
                    </div>
                  )}

                  {locationDoc?.directionsNote && (
                    <div className="flex items-start gap-2.5">
                      <i className="fas fa-signs-post text-brand-600 dark:text-[#84cc16] mt-0.5 text-xs shrink-0" aria-hidden="true"></i>
                      <div>
                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Directions Note</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{locationDoc.directionsNote}</p>
                      </div>
                    </div>
                  )}
                </div>

                {/* Lazy-loaded Zero-Key OpenStreetMap Iframe */}
                {osmEmbedUrl && (
                  <div className="rounded-xl border border-border overflow-hidden bg-slate-100 dark:bg-[#0b1611]">
                    <iframe
                      title={`Map of ${locationDoc?.displayName || organizationName || 'Business Location'}`}
                      src={osmEmbedUrl}
                      loading="lazy"
                      referrerPolicy="no-referrer-when-downgrade"
                      className="w-full h-60 sm:h-72 border-0 block"
                    />
                    <div className="px-3 py-1.5 border-t border-border bg-white/80 dark:bg-[#0f1b15] flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        {Number(locationDoc?.latitude).toFixed(5)}, {Number(locationDoc?.longitude).toFixed(5)}
                      </span>
                      <a
                        href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(String(locationDoc?.latitude))}&mlon=${encodeURIComponent(String(locationDoc?.longitude))}#map=16/${encodeURIComponent(String(locationDoc?.latitude))}/${encodeURIComponent(String(locationDoc?.longitude))}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="hover:underline"
                      >
                        &copy; OpenStreetMap contributors
                      </a>
                    </div>
                  </div>
                )}

                {!osmEmbedUrl && !fullAddress && !locationDoc?.directionsNote && !googleMapsHref && (
                  <p className="text-xs text-slate-500 dark:text-slate-400 text-center py-4">
                    No address or map coordinates have been added yet.
                  </p>
                )}

                {googleMapsHref && (
                  <a
                    href={googleMapsHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full h-10 px-4 rounded-xl bg-brand-600 hover:bg-brand-500 dark:bg-[#84cc16] dark:hover:bg-[#9be034] text-white dark:text-[#0a140d] text-xs font-bold inline-flex items-center justify-center gap-2 transition-colors shadow-xs"
                  >
                    <i className="fas fa-diamond-turn-right text-xs" aria-hidden="true"></i>
                    <span>Open in Google Maps</span>
                  </a>
                )}
              </div>
            )
          ) : (
            <form id="location-settings-form" onSubmit={handleSave} className="space-y-3 text-xs">
              {formError && (
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/50 border border-rose-300 dark:border-rose-800 text-rose-800 dark:text-rose-200 font-semibold flex items-center gap-2">
                  <i className="fas fa-triangle-exclamation" aria-hidden="true"></i>
                  <span>{formError}</span>
                </div>
              )}

              <label className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border bg-slate-50/70 dark:bg-[#13211a] cursor-pointer">
                <div>
                  <span className="font-bold text-slate-900 dark:text-white block">Publish Location Publicly</span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Allow guests and job applicants to view this location without signing in.</span>
                </div>
                <input
                  type="checkbox"
                  checked={formPublic}
                  onChange={(e) => setFormPublic(e.target.checked)}
                  className="w-4 h-4 accent-[#65a30d] shrink-0"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Display Name</label>
                  <input
                    type="text"
                    maxLength={150}
                    value={formDisplayName}
                    onChange={(e) => setFormDisplayName(e.target.value)}
                    placeholder="e.g. Rest_Menu Main Branch"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Desk Phone</label>
                  <input
                    type="text"
                    maxLength={40}
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    placeholder="e.g. +251 11 661 0001"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Street Address / Landmark</label>
                <input
                  type="text"
                  maxLength={250}
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="e.g. Cameroon St, Bole Sub-City"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">City</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    placeholder="e.g. Addis Ababa"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                  />
                </div>
                <div>
                  <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Country</label>
                  <input
                    type="text"
                    maxLength={100}
                    value={formCountry}
                    onChange={(e) => setFormCountry(e.target.value)}
                    placeholder="e.g. Ethiopia"
                    className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Map Coordinates (optional pair)</span>
                  <button
                    type="button"
                    disabled={isLocating}
                    onClick={handleUseCurrentLocation}
                    className="text-[11px] font-semibold text-brand-700 dark:text-[#bef264] hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <i className={`fas ${isLocating ? 'fa-spinner fa-spin' : 'fa-crosshairs'} text-[10px]`} aria-hidden="true"></i>
                    <span>{isLocating ? 'Locating...' : 'Use current location'}</span>
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-1">Latitude (-90 to 90)</label>
                    <input
                      type="number"
                      step="any"
                      min={-90}
                      max={90}
                      value={formLat}
                      onChange={(e) => setFormLat(e.target.value)}
                      placeholder="e.g. 8.9972"
                      className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-1">Longitude (-180 to 180)</label>
                    <input
                      type="number"
                      step="any"
                      min={-180}
                      max={180}
                      value={formLng}
                      onChange={(e) => setFormLng(e.target.value)}
                      placeholder="e.g. 38.7867"
                      className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white font-mono outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Opening Hours</label>
                <input
                  type="text"
                  maxLength={200}
                  value={formHours}
                  onChange={(e) => setFormHours(e.target.value)}
                  placeholder="e.g. Daily 08:00 – 22:00"
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Google Maps Link (https:// optional)</label>
                <input
                  type="url"
                  maxLength={500}
                  value={formGoogleUrl}
                  onChange={(e) => setFormGoogleUrl(e.target.value)}
                  placeholder="https://maps.google.com/..."
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16]"
                />
              </div>

              <div>
                <label className="block text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1">Directions Note</label>
                <textarea
                  rows={2}
                  maxLength={400}
                  value={formDirections}
                  onChange={(e) => setFormDirections(e.target.value)}
                  placeholder="e.g. Ground floor next to main plaza entrance."
                  className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#13211a] border border-border text-slate-900 dark:text-white outline-none focus:border-brand-600 dark:focus:border-[#84cc16] resize-none"
                />
              </div>
            </form>
          )}
        </div>

        {/* Modal Footer */}
        <div className="shrink-0 px-4 sm:px-5 py-2.5 border-t border-border bg-slate-50/80 dark:bg-[#0b1611] flex items-center justify-between gap-2">
          <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
            {safeOrgId ? `Tenant: ${safeOrgId}` : 'No organization specified'}
          </span>
          <div className="flex items-center gap-2">
            {activeTab === 'EDIT' && canEdit ? (
              <>
                <button
                  type="button"
                  onClick={() => setActiveTab('VIEW')}
                  disabled={isSaving}
                  className="h-8 px-3 rounded-lg border border-border bg-white dark:bg-[#16251d] text-xs font-semibold text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  form="location-settings-form"
                  disabled={isSaving}
                  className="h-8 px-3.5 rounded-lg bg-brand-600 dark:bg-[#84cc16] text-white dark:text-[#0a140d] text-xs font-bold hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50 inline-flex items-center gap-1.5"
                >
                  {isSaving && <i className="fas fa-spinner fa-spin text-[10px]" aria-hidden="true"></i>}
                  <span>{isSaving ? 'Saving...' : 'Save Location'}</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="h-8 px-3.5 rounded-lg bg-slate-900 dark:bg-[#84cc16] text-white dark:text-[#0a140d] text-xs font-semibold hover:opacity-90 transition-opacity cursor-pointer"
              >
                Close
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
