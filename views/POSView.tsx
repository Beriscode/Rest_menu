
import React, { useState, useMemo, useDeferredValue, useEffect, useRef } from 'react';
import { MenuItem, MenuCategory, CartItem, Order, OrderStatus, PaymentStatus, MenuItemStatus, Permission, TableStatus, Table, ShiftStatus } from '../types';
import { Button } from '../components/Button';
import { RESTAURANT_NAME } from '../constants';
import { ConfirmationModal } from '../components/Modals';
import { db } from '../services/databaseService';
import { hasPlanFeature, normalizePlan } from '../lib/planEntitlements';
import { isServerApiEnabled, SERVER_API_UNAVAILABLE_MESSAGE } from '../lib/hostingCapabilities';
import { CHAPA_ENABLED, isReadOnlySystemAdminRole } from '../lib/featureFlags';
import { motion, AnimatePresence } from 'motion/react';

const StatusBadge = ({ status }: { status: OrderStatus }) => {
  const config: Record<string, { label: string, color: string }> = {
    [OrderStatus.AWAITING_APPROVAL]: { label: 'Service Pending', color: 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900/50 dark:text-amber-100 dark:border-amber-500' },
    [OrderStatus.PENDING]: { label: 'In Queue', color: 'bg-sky-100 text-sky-900 border-sky-400 dark:bg-sky-900/50 dark:text-sky-100 dark:border-sky-500' },
    [OrderStatus.PREPARING]: { label: 'In Kitchen', color: 'bg-indigo-100 text-indigo-900 border-indigo-400 dark:bg-indigo-900/50 dark:text-indigo-100 dark:border-indigo-500' },
    [OrderStatus.READY]: { label: 'Ready!', color: 'bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-900/50 dark:text-emerald-100 dark:border-emerald-400' },
    [OrderStatus.SERVED]: { label: 'Served', color: 'bg-slate-200 text-slate-900 border-slate-400 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600' },
    [OrderStatus.PAID]: { label: 'Closed', color: 'bg-emerald-700 text-white border-emerald-800 dark:bg-emerald-600 dark:border-emerald-500' },
    [OrderStatus.CANCELLED]: { label: 'Rejected', color: 'bg-red-100 text-red-900 border-red-400 dark:bg-red-900/50 dark:text-red-100 dark:border-red-500' },
    [OrderStatus.PAYMENT_SUBMITTED]: { label: 'Payment Sent', color: 'bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-900/50 dark:text-emerald-100 dark:border-emerald-400' }
  };
  const { label, color } = config[status] || { label: status, color: 'bg-slate-200 text-slate-900 border-slate-400' };
  return <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${color}`}>{label}</span>;
};

const MenuItemCard = React.memo(({ 
  item, 
  onItemClick, 
  readOnly = false
}: { 
  item: MenuItem; 
  onItemClick: (item: MenuItem) => void;
  readOnly?: boolean;
}) => {
  const [showDetails, setShowDetails] = useState(false);
  const [imgFailed, setImgFailed] = useState(false);
  const isAvailable = item.status === MenuItemStatus.AVAILABLE;
  const canInteract = isAvailable && !readOnly;

  const handleAddToCart = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (canInteract) {
      onItemClick(item);
    }
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0.92, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18 }}
      onClick={() => setShowDetails((prev) => !prev)}
      className={`w-full h-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-sm overflow-hidden flex flex-col cursor-pointer select-none transition-colors hover:border-blue-300 dark:hover:border-blue-700 ${
        !isAvailable ? 'opacity-70' : ''
      }`}
    >
      {/* Top Dish Image / Placeholder */}
      <div className="w-full aspect-[16/10] bg-slate-100 dark:bg-slate-800 border-b border-slate-200/80 dark:border-slate-700 shrink-0 relative flex items-center justify-center overflow-hidden">
        {imgFailed || !item.image?.trim() ? (
          <i className="fas fa-utensils text-slate-400 text-2xl" aria-hidden="true"></i>
        ) : (
          <img
            src={item.image.trim()}
            alt={item.name}
            loading="lazy"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        )}
        {!isAvailable && (
          <div className="absolute inset-0 bg-slate-950/50 flex items-center justify-center">
            <i className="fas fa-ban text-white text-lg"></i>
          </div>
        )}
      </div>

      {/* Bottom Body: Title, Description, ETB Price, + Add Button */}
      <div className="p-3.5 flex-1 min-w-0 flex flex-col justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <div className="flex items-start justify-between gap-2 min-w-0">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white leading-snug line-clamp-2 min-w-0 break-words">
              {item.name}
            </h3>
            {!isAvailable && (
              <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 whitespace-nowrap shrink-0">
                Sold out
              </span>
            )}
          </div>
          {item.description && (
            <p className={`text-xs text-slate-500 dark:text-slate-400 leading-relaxed break-words ${showDetails ? '' : 'line-clamp-2'}`}>
              {item.description}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 min-w-0">
          <span className="text-sm font-bold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
            ETB {Number(item.price || 0).toFixed(2)}
          </span>
          {!readOnly && isAvailable && (
            <button
              type="button"
              onClick={handleAddToCart}
              className="min-h-[36px] px-3.5 rounded-full bg-blue-50 hover:bg-blue-700 text-blue-700 hover:text-white dark:bg-blue-950/70 dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white border border-blue-200 dark:border-blue-800 text-xs font-semibold inline-flex items-center gap-1 transition-colors active:scale-95 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <i className="fas fa-plus text-[10px]" aria-hidden="true"></i>
              Add
            </button>
          )}
        </div>
      </div>
    </motion.div>
  );
});

const POSView: React.FC<any> = ({ 
  menu, categories, cart, onItemClick, removeFromCart, updateCartQuantity, submitOrder, onClearCart, onOpenAssistant, user, selectedTable, onOpenTableMap,
  pendingGuestOrders = [], onApproveGuestOrder, onRejectGuestOrder, customerActiveOrders = [], submittedPayments = [], unpaidOrders = [],
  onCashierConfirmPayment, onGuestSubmitPayment, readyOrders = [], onServeOrder, onOpenHistory, onOpenLogout, hasPermission, securityError, clearSecurityError,
  updateCartNote, onAddVoiceItems, onOpenScanner, initialCategoryParam, onConsumeCategoryParam, activeShift, onOpenShiftModal, organizationPlan = 'PRO',
  activeReservationContext, onClearReservationContext, isSubmittingOrder = false, onOpenLocation, onOpenGuestReservation
}) => {
  const isGuestRole = user.role === 'guest';
  const isReadOnlyAdmin = isReadOnlySystemAdminRole(user.role);
  const canCommitOrder = !isReadOnlyAdmin && db.canWriteOrders(user.role);
  const canSeeVoiceOrder = !isGuestRole && !isReadOnlyAdmin && user.role !== 'viewer' && canCommitOrder;
  const canUseVoiceOrder = canSeeVoiceOrder && hasPlanFeature(normalizePlan(organizationPlan), 'AI_VOICE_ORDER');
  const canProcessPayments = !isGuestRole && !isReadOnlyAdmin && (!hasPermission || hasPermission(Permission.PROCESS_PAYMENTS));
  const canManageOrders = !isGuestRole && !isReadOnlyAdmin && (!hasPermission || hasPermission(Permission.MANAGE_ORDERS));
  
  const [guestViewMode, setGuestViewMode] = useState<'MENU' | 'BASKET' | 'ACTIVE'>('MENU');
  const [staffPanelMode, setStaffPanelMode] = useState<'BASKET' | 'APPROVALS' | 'SETTLE' | 'SERVE'>('BASKET');
  const [mobileStaffOverlayOpen, setMobileStaffOverlayOpen] = useState(false);
  const [voiceNotice, setVoiceNotice] = useState<string | null>(null);
  const [shiftBannerDismissed, setShiftBannerDismissed] = useState(false);
  const [busyOrderId, setBusyOrderId] = useState<string | null>(null);
  const [activeCat, setActiveCat] = useState<string | undefined>(() => categories[0]?.id);
  const userSelectedCatRef = useRef(false);
  const guestAutoSelectedRef = useRef(false);

  useEffect(() => {
    if (!categories || categories.length === 0) return;

    const categoryTarget =
      initialCategoryParam ||
      (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('category') : null);

    if (categoryTarget) {
      const normalizedTarget = categoryTarget.toLowerCase();
      const matchedCat = categories.find((c: any) =>
        c.id.toLowerCase() === normalizedTarget ||
        c.name.toLowerCase() === normalizedTarget ||
        c.name.toLowerCase().replace(/\s+/g, '_') === normalizedTarget ||
        c.name.toLowerCase().replace(/\s+/g, '-') === normalizedTarget
      );
      if (matchedCat) {
        userSelectedCatRef.current = true;
        setActiveCat(matchedCat.id);
      }
      if (onConsumeCategoryParam) {
        onConsumeCategoryParam();
      }
      return;
    }

    const firstGuestNonEmptyCat = isGuestRole && Array.isArray(menu) && menu.length > 0
      ? categories.find((c: any) =>
          menu.some((m: MenuItem) =>
            m.categoryId === c.id &&
            m.status === MenuItemStatus.AVAILABLE &&
            m.visible_to_guest
          )
        )
      : undefined;

    if (!activeCat || !categories.some((c: any) => c.id === activeCat)) {
      if (firstGuestNonEmptyCat) {
        guestAutoSelectedRef.current = true;
        setActiveCat(firstGuestNonEmptyCat.id);
      } else {
        setActiveCat(categories[0].id);
      }
      return;
    }

    if (isGuestRole && !userSelectedCatRef.current && !guestAutoSelectedRef.current && Array.isArray(menu) && menu.length > 0) {
      const currentHasVisibleGuestItems = menu.some((m: MenuItem) =>
        m.categoryId === activeCat &&
        m.status === MenuItemStatus.AVAILABLE &&
        m.visible_to_guest
      );

      if (currentHasVisibleGuestItems) {
        guestAutoSelectedRef.current = true;
      } else if (firstGuestNonEmptyCat) {
        guestAutoSelectedRef.current = true;
        setActiveCat(firstGuestNonEmptyCat.id);
      }
    }
  }, [categories, menu, isGuestRole, initialCategoryParam, onConsumeCategoryParam, activeCat]);

  const [searchQuery, setSearchQuery] = useState('');
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [isProcessingVoice, setIsProcessingVoice] = useState(false);

  const serverApiEnabled = isServerApiEnabled();

  const handleVoiceOrder = () => {
    if (!serverApiEnabled) {
      setVoiceNotice(`Voice-to-Order is ${SERVER_API_UNAVAILABLE_MESSAGE.toLowerCase()}`);
      return;
    }
    if (!canUseVoiceOrder) {
      setVoiceNotice('Voice-to-Order requires Operations Pro or Enterprise Sovereign plan. Owner can upgrade in Billing.');
      return;
    }
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRecognition) {
      setVoiceNotice('Voice recognition is unavailable in this browser. Please use search or tap items to add.');
      return;
    }
    setVoiceNotice(null);

    const recognition = new SpeechRecognition();
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      setIsListening(true);
    };

    recognition.onresult = async (event: any) => {
      const transcript = event.results[0][0].transcript;
      setIsListening(false);
      setIsProcessingVoice(true);
      
      try {
        const { parseVoiceOrder } = await import('../services/geminiService');
        const result = await parseVoiceOrder(transcript, menu, user?.organizationId);
        
        if (result && result.items && result.items.length > 0) {
          if (onAddVoiceItems) {
            onAddVoiceItems(result.items);
          }
        }
      } catch (error: any) {
        console.error('Voice processing error:', error);
        setVoiceNotice(error?.message || 'Voice order parsing failed.');
      } finally {
        setIsProcessingVoice(false);
      }
    };

    recognition.onerror = (event: any) => {
      console.error('Speech recognition error', event.error);
      setIsListening(false);
      setIsProcessingVoice(false);
    };

    recognition.onend = () => {
      setIsListening(false);
    };

    recognition.start();
  };

  const deferredSearchQuery = useDeferredValue(searchQuery);

  const filteredItems = useMemo(() => {
    let base = [...menu];
    if (isGuestRole) base = base.filter(m => m.status === MenuItemStatus.AVAILABLE && m.visible_to_guest);
    if (deferredSearchQuery) {
        const query = deferredSearchQuery.toLowerCase();
        base = base.filter((m: MenuItem) => m.name.toLowerCase().includes(query) || m.description.toLowerCase().includes(query));
    } else {
        base = base.filter((m: MenuItem) => m.categoryId === activeCat);
    }
    return base;
  }, [menu, activeCat, deferredSearchQuery, isGuestRole]);

  const cartTotal = useMemo(() => cart.reduce((a: any, b: any) => a + (b.price * b.quantity), 0), [cart]);
  const cartItemCount = useMemo(() => cart.reduce((a: any, b: any) => a + b.quantity, 0), [cart]);

  const settlementCount = submittedPayments.length + unpaidOrders.length;

  const runOrderAction = async (orderId: string, fn: () => Promise<void> | void) => {
    setBusyOrderId(orderId);
    try {
      await fn();
    } finally {
      setBusyOrderId(null);
    }
  };

  const staffQueuesContent = (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="p-3 border-b border-border bg-slate-50/80 dark:bg-slate-800/80 shrink-0">
        <div className="flex items-center justify-between mb-2">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white tracking-tight">Order Queue</h2>
          <button
            type="button"
            onClick={() => setMobileStaffOverlayOpen(false)}
            aria-label="Close order queue"
            className="lg:hidden h-8 w-8 rounded-lg bg-white dark:bg-slate-800 border border-border flex items-center justify-center text-slate-900 dark:text-white"
          >
            <i className="fas fa-times text-xs"></i>
          </button>
        </div>
        <div className="grid grid-cols-4 gap-1">
          {[
            { id: 'BASKET' as const, label: 'Basket', count: cartItemCount },
            { id: 'APPROVALS' as const, label: 'Approve', count: pendingGuestOrders.length },
            { id: 'SETTLE' as const, label: 'Settle', count: settlementCount },
            { id: 'SERVE' as const, label: 'Serve', count: readyOrders.length }
          ].map(tab => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setStaffPanelMode(tab.id)}
              className={`h-8 px-1 rounded-lg text-[11px] font-medium border whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors ${
                staffPanelMode === tab.id
                  ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                  : 'bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border-border hover:border-blue-500'
              }`}
            >
              <span className="truncate">{tab.label}</span>
              <span className={`px-1 rounded text-[10px] font-semibold tabular-nums leading-tight ${
                tab.count > 0
                  ? (staffPanelMode === tab.id ? 'bg-amber-900 text-amber-100' : 'bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-200')
                  : (staffPanelMode === tab.id ? 'bg-amber-900/15 text-amber-900 dark:text-amber-200' : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300')
              }`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
        {staffPanelMode === 'APPROVALS' && (
          pendingGuestOrders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12 text-center">
              <i className="fas fa-clipboard-check text-3xl mb-2 opacity-40"></i>
              <p className="text-xs font-medium">No orders awaiting approval</p>
            </div>
          ) : pendingGuestOrders.map((o: Order) => (
            <div key={o.id} className="p-3 rounded-xl border border-amber-300 dark:border-amber-700/60 bg-amber-50/50 dark:bg-amber-950/20 space-y-2">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-amber-800 dark:text-amber-300 block truncate">
                    {o.tableId ? `Table ${o.tableId}` : 'Takeaway'} · {o.customerName || 'Guest'}
                  </span>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">Order #{o.id.slice(-5)}</h4>
                </div>
                <span className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">ETB {o.total.toFixed(2)}</span>
              </div>
              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                {o.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span className="truncate tabular-nums">{it.quantity}× {it.name}</span>
                    <span className="tabular-nums shrink-0">ETB {(it.price * it.quantity).toFixed(2)}</span>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-2 gap-1.5 pt-1">
                <Button
                  size="sm"
                  disabled={!canManageOrders || busyOrderId === o.id}
                  onClick={() => void runOrderAction(o.id, () => onApproveGuestOrder?.(o))}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={!canManageOrders || busyOrderId === o.id}
                  onClick={() => void runOrderAction(o.id, () => onRejectGuestOrder?.(o))}
                >
                  Reject
                </Button>
              </div>
            </div>
          ))
        )}

        {staffPanelMode === 'SETTLE' && (
          settlementCount === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12 text-center">
              <i className="fas fa-cash-register text-3xl mb-2 opacity-40"></i>
              <p className="text-xs font-medium">No open bills awaiting settlement</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {submittedPayments.map((o: Order) => (
                <div key={o.id} className="p-3 rounded-xl border border-emerald-400 dark:border-emerald-700 bg-emerald-50/50 dark:bg-emerald-950/20 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <span className="inline-block px-1.5 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-semibold">
                        Chapa Submitted
                      </span>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white mt-1 truncate">
                        #{o.id.slice(-5)} · {o.tableId ? `Table ${o.tableId}` : o.customerName || 'Guest'}
                      </h4>
                      {o.txRef && <p className="text-[11px] font-mono text-emerald-800 dark:text-emerald-300 truncate">{o.txRef}</p>}
                    </div>
                    <span className="text-sm font-semibold text-emerald-800 dark:text-emerald-300 tabular-nums shrink-0">ETB {o.total.toFixed(2)}</span>
                  </div>
                  <Button
                    size="sm"
                    className="w-full bg-emerald-700 hover:bg-emerald-600"
                    disabled={!canProcessPayments || busyOrderId === o.id}
                    onClick={() => void runOrderAction(o.id, () => onCashierConfirmPayment?.(o, (o.paymentMethod as any) || 'CHAPA'))}
                  >
                    {busyOrderId === o.id ? 'Settling...' : 'Confirm Payment'}
                  </Button>
                </div>
              ))}

              {unpaidOrders.map((o: Order) => (
                <div key={o.id} className="p-3 rounded-xl border border-border bg-white dark:bg-slate-800/80 space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">#{o.id.slice(-5)}</h4>
                        <StatusBadge status={o.status} />
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 truncate">
                        {o.tableId ? `Table ${o.tableId}` : 'Takeaway'} · {o.customerName || 'Walk-in'}
                      </p>
                    </div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums shrink-0">ETB {o.total.toFixed(2)}</span>
                  </div>
                  <div className={`grid ${CHAPA_ENABLED ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5`}>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canProcessPayments || busyOrderId === o.id}
                      onClick={() => void runOrderAction(o.id, () => onCashierConfirmPayment?.(o, 'CASH'))}
                    >
                      Cash
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!canProcessPayments || busyOrderId === o.id}
                      onClick={() => void runOrderAction(o.id, () => onCashierConfirmPayment?.(o, 'CARD'))}
                    >
                      Card
                    </Button>
                    {CHAPA_ENABLED && (
                      <Button
                        size="sm"
                        className="bg-emerald-700 hover:bg-emerald-600"
                        disabled={!canProcessPayments || busyOrderId === o.id}
                        onClick={() => onGuestSubmitPayment?.(o)}
                      >
                        Chapa
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )
        )}

        {staffPanelMode === 'SERVE' && (
          readyOrders.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12 text-center">
              <i className="fas fa-bell-concierge text-3xl mb-2 opacity-40"></i>
              <p className="text-xs font-medium">No ready dishes waiting</p>
            </div>
          ) : readyOrders.map((o: Order) => (
            <div key={o.id} className="p-3 rounded-xl border border-emerald-300 dark:border-emerald-700/60 bg-emerald-50/40 dark:bg-emerald-950/15 space-y-2">
              <div className="flex justify-between items-start gap-2">
                <div className="min-w-0">
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300 block truncate">
                    {o.tableId ? `Table ${o.tableId}` : 'Counter Pickup'} · {o.customerName || 'Guest'}
                  </span>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">Order #{o.id.slice(-5)}</h4>
                </div>
                <StatusBadge status={o.status} />
              </div>
              <div className="text-xs text-slate-700 dark:text-slate-300 space-y-0.5">
                {o.items.map((it, idx) => (
                  <div key={idx} className="truncate tabular-nums">{it.quantity}× {it.name}</div>
                ))}
              </div>
              <Button
                size="sm"
                className="w-full"
                disabled={isReadOnlyAdmin || busyOrderId === o.id}
                onClick={() => void runOrderAction(o.id, () => onServeOrder?.(o))}
              >
                {isReadOnlyAdmin ? 'Read-Only' : 'Mark Served'}
              </Button>
            </div>
          ))
        )}
      </div>
    </div>
  );

  const basketSidebarContent = (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-slate-900 overflow-hidden">
      <div className="px-3 py-2.5 border-b border-slate-200/80 dark:border-slate-800 flex justify-between items-center shrink-0 bg-slate-50/80 dark:bg-slate-800/70">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white tracking-tight truncate">
            {isGuestRole ? 'My Basket' : 'Active Order'}
          </h2>
          {isGuestRole ? (
            <button onClick={onOpenScanner} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
              <i className="fas fa-qrcode text-[11px]"></i> {selectedTable ? `Table ${selectedTable.number}` : 'Scan Table QR'}
            </button>
          ) : (
            <button onClick={onOpenTableMap} className="inline-flex items-center gap-1.5 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
              <i className="fas fa-location-dot text-[11px]"></i> {selectedTable ? `Table ${selectedTable.number}` : 'Select Table'}
            </button>
          )}
        </div>
        <button
          onClick={() => setGuestViewMode('MENU')}
          aria-label="Close basket"
          className={isGuestRole ? 'lg:hidden h-9 w-9 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white rounded-lg border border-slate-200 dark:border-slate-700 shrink-0' : 'hidden'}
        >
          <i className="fas fa-times text-xs"></i>
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2 custom-scrollbar">
        {cart.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-10 text-center">
            <i className="fas fa-shopping-basket text-3xl mb-2 opacity-30"></i>
            <p className="text-xs font-medium">Basket is empty</p>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {cart.map((item: CartItem) => (
              <motion.div 
                key={item.cartId}
                initial={{ opacity: 0, y: 12, height: 'auto' }}
                animate={{ opacity: 1, y: 0, height: 'auto' }}
                exit={{ 
                  opacity: 0, 
                  height: 0, 
                  marginTop: 0, 
                  marginBottom: 0, 
                  paddingTop: 0, 
                  paddingBottom: 0, 
                  overflow: 'hidden',
                  transition: { opacity: { duration: 0.12 }, height: { delay: 0.08, duration: 0.2 } }
                }}
                className="bg-white dark:bg-slate-800/80 rounded-xl p-2.5 border border-slate-200/80 dark:border-slate-700 flex flex-col gap-2"
              >
                <div className="flex items-center gap-2.5">
                  {item.image?.trim() ? (
                    <img src={item.image.trim()} referrerPolicy="no-referrer" className="w-10 h-10 rounded-lg object-cover shrink-0 border border-slate-200 dark:border-slate-700" alt="" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg shrink-0 border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 flex items-center justify-center text-slate-400">
                      <i className="fas fa-utensils text-xs" aria-hidden="true"></i>
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <h4 className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">{item.name}</h4>
                    <div className="flex items-center justify-between gap-2 mt-1">
                      <div className="inline-flex items-center bg-slate-50 dark:bg-slate-900 rounded-lg border border-slate-200 dark:border-slate-700">
                        <button onClick={() => item.quantity > 1 ? updateCartQuantity(item.cartId, item.quantity - 1) : removeFromCart(item.cartId)} className="w-6 h-6 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-rose-600"><i className={`fas ${item.quantity > 1 ? 'fa-minus' : 'fa-trash-can'} text-[10px]`}></i></button>
                        <span className="w-6 text-center text-xs font-semibold tabular-nums text-slate-900 dark:text-white">{item.quantity}</span>
                        <button onClick={() => updateCartQuantity(item.cartId, item.quantity + 1)} className="w-6 h-6 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:text-emerald-600"><i className="fas fa-plus text-[10px]"></i></button>
                      </div>
                      <span className="text-[13px] font-semibold text-slate-900 dark:text-white tabular-nums">ETB {(item.price * item.quantity).toFixed(2)}</span>
                    </div>
                  </div>
                </div>
                {editingNoteId === item.cartId ? (
                  <textarea 
                    autoFocus
                    rows={2}
                    className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg p-2 text-xs outline-none focus:border-blue-600 text-slate-900 dark:text-white"
                    placeholder="Add preparation note..."
                    defaultValue={item.notes || ''}
                    onBlur={(e) => {
                      updateCartNote(item.cartId, e.target.value);
                      setEditingNoteId(null);
                    }}
                  />
                ) : (
                  <div 
                    onClick={() => setEditingNoteId(item.cartId)}
                    className="px-2 py-1 bg-amber-50/70 dark:bg-amber-950/25 rounded-md border border-amber-200 dark:border-amber-800/40 cursor-text"
                  >
                    <p className="text-[11px] text-amber-800 dark:text-amber-300 truncate">
                      <i className="fas fa-sticky-note mr-1 opacity-70"></i>
                      {item.notes || 'Add note...'}
                    </p>
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>
        )}
      </div>

      <div className={`shrink-0 p-3 pt-2 border-t border-slate-200/80 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-800/70 space-y-2 ${isGuestRole ? 'pb-3' : 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'}`}>
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-muted-foreground leading-none">Total</p>
            <span className="text-lg font-bold text-slate-900 dark:text-white tabular-nums">ETB {cartTotal.toFixed(2)}</span>
          </div>
          {cart.length > 0 && (
            <button onClick={onClearCart} className="h-8 px-2.5 text-xs font-medium text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg border border-transparent hover:border-rose-200 whitespace-nowrap">
              Clear
            </button>
          )}
        </div>
        {isReadOnlyAdmin ? (
          <div className="w-full py-2 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 text-center">
            Read-only support mode — order creation disabled
          </div>
        ) : (
          <Button 
            size="md"
            className={`w-full h-10 ${!canCommitOrder ? 'opacity-50 grayscale' : ''}`} 
            disabled={cart.length === 0 || !canCommitOrder || isSubmittingOrder} 
            onClick={() => { if (isSubmittingOrder) return; submitOrder(); if (isGuestRole) setGuestViewMode('ACTIVE'); }}
          >
            {isSubmittingOrder ? 'Sending...' : isGuestRole ? 'Place Order (Pay After)' : activeReservationContext ? 'Send Reservation Order' : 'Send Order'}
          </Button>
        )}
      </div>
    </div>
  );

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_320px] gap-3 h-full min-h-0">
      <div className="flex flex-col min-w-0 min-h-0 overflow-hidden bg-white dark:bg-slate-900 rounded-2xl border border-slate-200/80 dark:border-slate-800 shadow-sm">
        <header className="px-3 py-2.5 border-b border-slate-200/80 dark:border-slate-800 shrink-0 space-y-2 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white leading-tight truncate">{RESTAURANT_NAME}</h1>
              <p className="text-xs text-muted-foreground truncate">
                {isGuestRole 
                  ? (selectedTable ? `Guest Menu · Table ${selectedTable.number}` : 'Guest Menu · Table not linked') 
                  : activeReservationContext
                    ? `Reservation: ${activeReservationContext.guestName} · ${activeReservationContext.partySize}p${selectedTable ? ` · Table ${selectedTable.number}` : ''}`
                    : (selectedTable ? `Table ${selectedTable.number}` : 'Select a table to start an order')
                }
              </p>
              {!isGuestRole && activeReservationContext && (
                <div className="mt-1 inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-300 dark:border-emerald-700 text-[11px] font-semibold text-emerald-800 dark:text-emerald-200">
                  <i className="fas fa-calendar-check text-[10px]"></i>
                  <span>Linked to {activeReservationContext.guestName}</span>
                  {onClearReservationContext && (
                    <button
                      type="button"
                      onClick={onClearReservationContext}
                      title="Detach reservation context"
                      className="ml-0.5 text-emerald-700 hover:text-rose-600 cursor-pointer"
                    >
                      <i className="fas fa-times text-[10px]"></i>
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <div className="relative hidden md:block">
                <i className="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-xs"></i>
                <input 
                  type="text" 
                  placeholder="Search menu..." 
                  className="h-9 w-44 xl:w-52 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl pl-8 pr-2.5 text-[13px] outline-none focus:border-blue-600 text-slate-900 dark:text-white placeholder:text-slate-500"
                  value={searchQuery}
                  onChange={e => setSearchQuery(e.target.value)}
                />
              </div>
              <button type="button" onClick={onOpenHistory} title="View Past Orders" className="h-9 w-9 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl inline-flex items-center justify-center text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors shrink-0 cursor-pointer">
                <i className="fas fa-clock-rotate-left text-xs"></i>
              </button>
              {canSeeVoiceOrder && (
                <button 
                  type="button"
                  onClick={handleVoiceOrder} 
                  disabled={isProcessingVoice}
                  title={serverApiEnabled ? "Voice Order" : SERVER_API_UNAVAILABLE_MESSAGE}
                  className={`h-9 w-9 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl inline-flex items-center justify-center transition-colors shrink-0 cursor-pointer ${!serverApiEnabled ? 'opacity-50 text-amber-700 dark:text-amber-400 border-amber-300 dark:border-amber-700' : isListening ? 'text-red-700 border-red-500 bg-red-50' : isProcessingVoice ? 'text-amber-700 border-amber-500' : 'text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-700'}`}
                >
                  <i className={`fas ${isProcessingVoice ? 'fa-spinner fa-spin' : 'fa-microphone'} text-xs`}></i>
                </button>
              )}
              <button 
                type="button"
                onClick={onOpenScanner} 
                title="Scan QR Code" 
                className="h-9 w-9 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl inline-flex items-center justify-center text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors shrink-0 cursor-pointer"
              >
                <i className="fas fa-qrcode text-xs"></i>
              </button>
              {isGuestRole && onOpenGuestReservation && (
                <button
                  type="button"
                  onClick={onOpenGuestReservation}
                  title="Reserve a Table"
                  aria-label="Reserve a Table"
                  className="min-h-[36px] px-3 bg-rose-600 hover:bg-rose-700 border border-rose-600 rounded-full inline-flex items-center justify-center gap-1.5 text-white transition-colors shrink-0 text-xs font-semibold whitespace-nowrap cursor-pointer shadow-sm"
                >
                  <i className="fas fa-calendar-plus text-xs" aria-hidden="true"></i>
                  <span className="hidden sm:inline">Reserve</span>
                </button>
              )}
              {isGuestRole && onOpenLocation && (
                <button
                  type="button"
                  onClick={onOpenLocation}
                  title="Find Us & Directions"
                  aria-label="Find Us and Directions"
                  className="h-9 w-9 bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl inline-flex items-center justify-center text-blue-700 dark:text-blue-300 hover:border-blue-500 transition-colors shrink-0 cursor-pointer"
                >
                  <i className="fas fa-location-dot text-xs" aria-hidden="true"></i>
                </button>
              )}
              {isGuestRole && onOpenLogout && (
                <button
                  type="button"
                  onClick={onOpenLogout}
                  title="Exit Guest Session / Sign Out"
                  aria-label="Exit Guest Session"
                  className="h-8 px-2.5 bg-rose-50 dark:bg-rose-950 border border-rose-300 dark:border-rose-700 rounded-lg inline-flex items-center justify-center gap-1.5 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900 transition-colors shrink-0 text-xs font-medium whitespace-nowrap cursor-pointer"
                >
                  <i className="fas fa-right-from-bracket text-[11px]"></i>
                  <span>Exit</span>
                </button>
              )}
            </div>
          </div>

          <div className="relative md:hidden">
            <i className="fas fa-search absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-500 dark:text-slate-400 text-xs"></i>
            <input 
              type="text" 
              placeholder="Search menu items..." 
              className="h-9 w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg pl-8 pr-2.5 text-[13px] outline-none focus:border-blue-600 text-slate-900 dark:text-white placeholder:text-slate-500"
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
            />
          </div>

          {/* Workflow strip (mobile & tablet primarily, synced with right rail on lg+) */}
          {!isGuestRole ? (
            <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar" role="tablist" aria-label="Order workflow tabs">
              {[
                { id: 'BASKET' as const, label: 'Basket', icon: 'fa-basket-shopping', count: cartItemCount },
                { id: 'APPROVALS' as const, label: 'Approve', icon: 'fa-clipboard-check', count: pendingGuestOrders.length },
                { id: 'SETTLE' as const, label: 'Settle', icon: 'fa-receipt', count: settlementCount },
                { id: 'SERVE' as const, label: 'Serve', icon: 'fa-bell-concierge', count: readyOrders.length }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={staffPanelMode === tab.id}
                  onClick={() => {
                    setStaffPanelMode(tab.id);
                    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
                      setMobileStaffOverlayOpen(true);
                    }
                  }}
                  className={`h-9 lg:h-8 px-2.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                    staffPanelMode === tab.id
                      ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-blue-500'
                  }`}
                >
                  <i className={`fas ${tab.icon} text-[11px]`}></i>
                  <span>{tab.label}</span>
                  <span className="px-1 rounded text-[10px] font-semibold tabular-nums bg-black/10 dark:bg-white/15">{tab.count}</span>
                </button>
              ))}
            </div>
          ) : (
            <div className="flex lg:hidden items-center gap-1.5 overflow-x-auto no-scrollbar">
              {[
                { id: 'MENU' as const, label: 'Menu', icon: 'fa-utensils', count: 0 },
                { id: 'BASKET' as const, label: 'My Order', icon: 'fa-basket-shopping', count: cartItemCount },
                { id: 'ACTIVE' as const, label: 'Status', icon: 'fa-receipt', count: customerActiveOrders.length }
              ].map(tab => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setGuestViewMode(tab.id)}
                  className={`h-9 lg:h-8 px-2.5 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 transition-colors ${
                    guestViewMode === tab.id
                      ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border-slate-200 dark:border-slate-700 hover:border-blue-500'
                  }`}
                >
                  <i className={`fas ${tab.icon} text-[11px]`}></i>
                  <span>{tab.label}</span>
                  {tab.count > 0 && <span className="px-1 rounded text-[10px] font-semibold tabular-nums bg-black/10">{tab.count}</span>}
                </button>
              ))}
            </div>
          )}

          {!isGuestRole && !activeShift && !shiftBannerDismissed && onOpenShiftModal && (
            <div className="px-3 py-2 rounded-lg bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-amber-950 dark:text-amber-100 text-xs flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <i className="fas fa-clock text-amber-700 dark:text-amber-300 shrink-0"></i>
                <span className="truncate">Clocked out — check in to track your shift and cash drawer.</span>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={onOpenShiftModal}
                  className="h-7 px-2.5 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium whitespace-nowrap"
                >
                  Check In
                </button>
                <button
                  type="button"
                  onClick={() => setShiftBannerDismissed(true)}
                  className="h-7 w-7 rounded-md hover:bg-amber-200 dark:hover:bg-amber-900/60 inline-flex items-center justify-center text-amber-900 dark:text-amber-200"
                  aria-label="Dismiss shift reminder"
                >
                  <i className="fas fa-times text-xs"></i>
                </button>
              </div>
            </div>
          )}

          {voiceNotice && (
            <div className="px-3 py-2 rounded-lg bg-red-50 dark:bg-red-950/50 border border-red-300 dark:border-red-700 text-red-900 dark:text-red-100 text-xs flex items-center justify-between gap-2">
              <span>{voiceNotice}</span>
              <button type="button" onClick={() => setVoiceNotice(null)} className="text-red-800 dark:text-red-200 hover:opacity-75">
                <i className="fas fa-times"></i>
              </button>
            </div>
          )}
          
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar touch-pan-x">
            {categories.map((cat: any) => (
              <button
                type="button"
                key={cat.id}
                onClick={() => {
                  userSelectedCatRef.current = true;
                  setActiveCat(cat.id);
                }}
                className={`min-h-[36px] px-3.5 rounded-full border whitespace-nowrap shrink-0 text-xs font-semibold transition-colors inline-flex items-center gap-1.5 cursor-pointer ${
                  activeCat === cat.id
                    ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                    : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200/80 dark:border-slate-700 hover:border-blue-400'
                }`}
              >
                <i className={`fas ${cat.icon} text-[11px]`}></i>
                <span>{cat.name}</span>
              </button>
            ))}
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto p-3 pb-[max(9rem,calc(8.5rem+env(safe-area-inset-bottom)))] md:pb-24 lg:pb-3 custom-scrollbar bg-[#f4f6f9] dark:bg-[#0b1120]">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 content-start">
            {filteredItems.map(item => (
              <MenuItemCard key={item.id} item={item} onItemClick={onItemClick} readOnly={false} />
            ))}
          </div>
        </div>
      </div>

      {/* Right 320px Cart / Order Panel */}
      <aside className="hidden lg:flex flex-col min-h-0 overflow-hidden rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-sm">
        {!isGuestRole ? (
          staffPanelMode === 'BASKET' ? (
            <div className="flex flex-col h-full min-h-0 overflow-hidden">
              <div className="p-2.5 border-b border-border bg-slate-50/70 dark:bg-slate-800/70 shrink-0">
                <div className="grid grid-cols-4 gap-1">
                  {[
                    { id: 'BASKET' as const, label: 'Basket', count: cartItemCount },
                    { id: 'APPROVALS' as const, label: 'Approve', count: pendingGuestOrders.length },
                    { id: 'SETTLE' as const, label: 'Settle', count: settlementCount },
                    { id: 'SERVE' as const, label: 'Serve', count: readyOrders.length }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setStaffPanelMode(tab.id)}
                      className={`h-8 px-1 rounded-lg text-[11px] font-semibold border whitespace-nowrap inline-flex items-center justify-center gap-1 transition-colors ${
                        staffPanelMode === tab.id
                          ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-border hover:border-blue-500'
                      }`}
                    >
                      <span className="truncate">{tab.label}</span>
                      <span className="px-1 rounded text-[10px] font-semibold tabular-nums bg-black/10 dark:bg-white/15">
                        {tab.count}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex-1 min-h-0">{basketSidebarContent}</div>
            </div>
          ) : staffQueuesContent
        ) : guestViewMode === 'ACTIVE' ? (
          <div className="flex flex-col h-full min-h-0">
            <div className="px-3 py-2.5 border-b border-border bg-slate-50/70 dark:bg-slate-800/70 flex justify-between items-center shrink-0">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white truncate">Active Orders</h2>
                <button onClick={onOpenHistory} className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 dark:text-blue-400 hover:underline">
                  <i className="fas fa-clock-rotate-left text-[10px]"></i> Full History
                </button>
              </div>
              <button onClick={() => setGuestViewMode('MENU')} className="h-8 w-8 rounded-lg border border-border flex items-center justify-center text-slate-500 hover:text-slate-900 dark:hover:text-white"><i className="fas fa-times text-xs"></i></button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5 custom-scrollbar">
              {customerActiveOrders.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground py-12 text-center">
                  <i className="fas fa-receipt text-3xl mb-2 opacity-30"></i>
                  <p className="text-xs font-medium">No active orders</p>
                </div>
              ) : customerActiveOrders.map((order: Order) => (
                <div key={order.id} className="bg-white dark:bg-slate-800/70 border border-border p-3 rounded-xl space-y-2">
                  <div className="flex justify-between items-start gap-2">
                    <div>
                      <h4 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mb-1">#{order.id.slice(-4)}</h4>
                      <StatusBadge status={order.status} />
                    </div>
                    <span className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">ETB {order.total.toFixed(2)}</span>
                  </div>
                  <div className="text-xs text-muted-foreground space-y-0.5 border-t border-border pt-2">
                    {order.items.map((it, idx) => (
                      <div key={idx} className="flex justify-between gap-2">
                        <span className="truncate tabular-nums">{it.quantity}× {it.name}</span>
                        <span className="tabular-nums shrink-0">ETB {(it.price * it.quantity).toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                  {order.paymentStatus === PaymentStatus.SUBMITTED ? (
                    <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                      Payment submitted · Awaiting cashier {order.txRef ? `(${order.txRef})` : ''}
                    </div>
                  ) : order.paymentStatus !== PaymentStatus.PAID && order.status !== OrderStatus.CANCELLED && (
                    CHAPA_ENABLED ? (
                      <Button
                        size="sm"
                        className="w-full bg-emerald-700 hover:bg-emerald-600"
                        onClick={() => onGuestSubmitPayment?.(order)}
                      >
                        Pay via Chapa (ETB {order.total.toFixed(2)})
                      </Button>
                    ) : (
                      <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-900 dark:text-amber-200">
                        Pay after your meal — Cash or Card at the cashier counter.
                      </div>
                    )
                  )}
                </div>
              ))}
            </div>
            <div className="shrink-0 p-3 border-t border-border bg-slate-50/90 dark:bg-slate-800/80 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setGuestViewMode('MENU')}
                className="flex-1 h-9 px-3 rounded-lg border border-border bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 hover:border-blue-500 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <i className="fas fa-utensils text-[11px]"></i>
                <span>New Order</span>
              </button>
              {onOpenLogout && (
                <button
                  type="button"
                  onClick={onOpenLogout}
                  aria-label="Reset order and exit guest session"
                  className="flex-1 h-9 px-3 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <i className="fas fa-right-from-bracket text-[11px]"></i>
                  <span>Reset / Exit</span>
                </button>
              )}
            </div>
          </div>
        ) : basketSidebarContent}
      </aside>

      {/* Mobile-only Staff Operations Overlay */}
      {!isGuestRole && mobileStaffOverlayOpen && (
        <div className="fixed inset-x-0 top-0 h-[100dvh] w-full flex flex-col overflow-hidden z-[100] bg-white dark:bg-slate-900 lg:hidden animate-in slide-in-from-bottom-full duration-300">
          {staffPanelMode === 'BASKET' ? (
            <div className="flex flex-col h-full">
              <div className="p-2.5 border-b border-border bg-slate-50 dark:bg-slate-800 flex items-center justify-between gap-2 pt-safe">
                <div className="flex gap-1 flex-1 min-w-0 overflow-x-auto no-scrollbar">
                  {[
                    { id: 'BASKET' as const, label: 'Basket', count: cartItemCount },
                    { id: 'APPROVALS' as const, label: 'Approve', count: pendingGuestOrders.length },
                    { id: 'SETTLE' as const, label: 'Settle', count: settlementCount },
                    { id: 'SERVE' as const, label: 'Serve', count: readyOrders.length }
                  ].map(tab => (
                    <button
                      key={tab.id}
                      onClick={() => setStaffPanelMode(tab.id)}
                      className={`h-9 px-2 rounded-lg text-xs font-semibold border whitespace-nowrap shrink-0 inline-flex items-center gap-1 ${
                        staffPanelMode === tab.id ? 'bg-amber-100 text-amber-900 border-amber-300 dark:bg-amber-500/20 dark:text-amber-200 dark:border-amber-500/40' : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-border'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className="px-1 rounded text-[10px] font-semibold tabular-nums bg-black/10 dark:bg-white/15">{tab.count}</span>
                    </button>
                  ))}
                </div>
                <button onClick={() => setMobileStaffOverlayOpen(false)} aria-label="Close order drawer" className="h-9 w-9 rounded-lg border border-border flex items-center justify-center shrink-0 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"><i className="fas fa-times text-xs"></i></button>
              </div>
              <div className="flex-1 min-h-0">{basketSidebarContent}</div>
            </div>
          ) : staffQueuesContent}
        </div>
      )}

      {/* Mobile-only Full-screen Basket/Status Overlays */}
      {(guestViewMode === 'BASKET' || guestViewMode === 'ACTIVE') && (
        <div className="fixed inset-x-0 top-0 h-[100dvh] w-full flex flex-col overflow-hidden pb-[calc(3.5rem+env(safe-area-inset-bottom))] z-[100] bg-white dark:bg-slate-900 lg:hidden animate-in slide-in-from-bottom-full duration-300">
          {guestViewMode === 'BASKET' ? basketSidebarContent : (
            <div className="flex flex-col h-full bg-[#f4f6f9] dark:bg-[#0b1120] overflow-hidden">
              <div className="px-3 py-2.5 border-b border-border bg-white dark:bg-slate-900 flex justify-between items-center gap-2 pt-safe shrink-0">
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate">Active Orders</h2>
                  <button onClick={onOpenHistory} className="text-xs font-medium text-blue-700 dark:text-blue-400">View Full History</button>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {onOpenLogout && (
                    <button
                      type="button"
                      onClick={onOpenLogout}
                      title="Exit Guest Session"
                      aria-label="Exit Guest Session"
                      className="h-8 px-2.5 rounded-lg border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200 hover:bg-rose-100 dark:hover:bg-rose-900 inline-flex items-center justify-center gap-1.5 text-xs font-medium whitespace-nowrap cursor-pointer"
                    >
                      <i className="fas fa-right-from-bracket text-[11px]"></i>
                      <span>Exit</span>
                    </button>
                  )}
                  <button onClick={() => setGuestViewMode('MENU')} aria-label="Close active orders" className="h-8 w-8 rounded-lg border border-border flex items-center justify-center text-slate-700 dark:text-slate-200"><i className="fas fa-times text-xs"></i></button>
                </div>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-2.5">
                {customerActiveOrders.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground text-center py-12">
                    <i className="fas fa-receipt text-3xl mb-2 opacity-30"></i>
                    <p className="text-xs font-medium">No active orders</p>
                  </div>
                ) : customerActiveOrders.map((o: Order) => (
                  <div key={o.id} className="bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 rounded-2xl shadow-sm space-y-2">
                    <div className="flex justify-between items-start gap-2">
                      <div>
                        <h4 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums mb-1">Order #{o.id.slice(-4)}</h4>
                        <StatusBadge status={o.status} />
                      </div>
                      <span className="text-sm font-bold text-blue-700 dark:text-blue-400 tabular-nums">ETB {o.total.toFixed(2)}</span>
                    </div>
                    {o.paymentStatus === PaymentStatus.SUBMITTED ? (
                      <div className="p-2 rounded-lg bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-700 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                        Payment submitted · Awaiting cashier release
                      </div>
                    ) : o.paymentStatus !== PaymentStatus.PAID && o.status !== OrderStatus.CANCELLED && (
                      CHAPA_ENABLED ? (
                        <Button
                          size="sm"
                          className="w-full bg-emerald-700 hover:bg-emerald-600"
                          onClick={() => onGuestSubmitPayment?.(o)}
                        >
                          Pay via Chapa (ETB {o.total.toFixed(2)})
                        </Button>
                      ) : (
                        <div className="p-2 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700 text-xs font-medium text-amber-900 dark:text-amber-200">
                          Pay after your meal — Cash or Card at the cashier counter.
                        </div>
                      )
                    )}
                  </div>
                ))}
              </div>
              <div className="shrink-0 p-3 border-t border-border bg-white dark:bg-slate-900 flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setGuestViewMode('MENU')}
                  className="flex-1 h-10 px-3 rounded-xl border border-border bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <i className="fas fa-utensils text-[11px]"></i>
                  <span>New Order</span>
                </button>
                {onOpenLogout && (
                  <button
                    type="button"
                    onClick={onOpenLogout}
                    aria-label="Reset order and exit guest session"
                    className="flex-1 h-10 px-3 rounded-xl border border-rose-300 dark:border-rose-700 bg-rose-50 dark:bg-rose-950 text-rose-800 dark:text-rose-200 text-xs font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap cursor-pointer"
                  >
                    <i className="fas fa-right-from-bracket text-[11px]"></i>
                    <span>Reset / Exit</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Floating Cart Drawer Button for Staff (Mobile & Tablet — sits above MobileBottomNav on < md) */}
      {!isGuestRole && !mobileStaffOverlayOpen && (
        <div className="fixed bottom-[calc(4rem+env(safe-area-inset-bottom))] md:bottom-0 left-0 right-0 lg:hidden z-40 px-3 pt-2 pb-2.5 md:pb-[max(0.75rem,env(safe-area-inset-bottom))] pointer-events-none">
          <button
            type="button"
            onClick={() => {
              setStaffPanelMode('BASKET');
              setMobileStaffOverlayOpen(true);
            }}
            className="pointer-events-auto w-full h-11 px-4 rounded-2xl bg-blue-700 hover:bg-blue-800 text-white shadow-lg border border-blue-800/60 flex items-center justify-between gap-2 text-sm font-semibold whitespace-nowrap shrink-0 cursor-pointer"
          >
            <span className="inline-flex items-center gap-2 min-w-0 truncate">
              <i className="fas fa-shopping-basket text-xs shrink-0"></i>
              <span>View Order ({cartItemCount})</span>
            </span>
            <span className="tabular-nums shrink-0">ETB {cartTotal.toFixed(2)}</span>
          </button>
        </div>
      )}

      {/* Mobile Bottom Navigation for Guests */}
      {isGuestRole && (
        <div className="fixed bottom-0 left-0 right-0 lg:hidden z-[110] bg-white dark:bg-slate-900 border-t border-slate-200 dark:border-slate-800 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_20px_-8px_rgba(0,0,0,0.1)]">
          <div className="grid grid-cols-3 h-14 items-center px-2">
            <button 
              type="button"
              onClick={() => setGuestViewMode('MENU')} 
              className={`flex flex-col items-center justify-center gap-0.5 h-11 rounded-xl transition-colors ${guestViewMode === 'MENU' ? 'bg-amber-100/80 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300 font-semibold' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <i className="fas fa-utensils text-sm"></i>
              <span className="text-[11px] font-medium">Explore</span>
            </button>
            <button 
              type="button"
              onClick={() => setGuestViewMode('BASKET')} 
              className={`relative flex flex-col items-center justify-center gap-0.5 h-11 rounded-xl transition-colors ${guestViewMode === 'BASKET' ? 'bg-amber-100/80 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300 font-semibold' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <i className="fas fa-shopping-basket text-sm"></i>
              <span className="text-[11px] font-medium">My Order</span>
              {cartItemCount > 0 && (
                <span className="absolute top-0.5 right-1/4 bg-rose-600 text-white text-[10px] font-bold min-w-[16px] h-[16px] px-1 rounded-full flex items-center justify-center tabular-nums">{cartItemCount}</span>
              )}
            </button>
            <button 
              type="button"
              onClick={() => setGuestViewMode('ACTIVE')} 
              className={`relative flex flex-col items-center justify-center gap-0.5 h-11 rounded-xl transition-colors ${guestViewMode === 'ACTIVE' ? 'bg-amber-100/80 text-amber-900 dark:bg-amber-500/20 dark:text-amber-300 font-semibold' : 'text-slate-600 dark:text-slate-300'}`}
            >
              <i className="fas fa-receipt text-sm"></i>
              <span className="text-[11px] font-medium">Status</span>
              {customerActiveOrders.length > 0 && <span className="absolute top-1.5 right-1/4 w-2 h-2 bg-rose-600 rounded-full border border-white dark:border-slate-900"></span>}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default POSView;
