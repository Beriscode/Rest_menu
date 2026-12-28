
import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Order, OrderStatus, Role, Permission, MenuCategory } from '../types';
import { isPayNowUnpaidOrder, isReadOnlySystemAdminRole } from '../lib/featureFlags';

interface KDSViewProps {
    orders: Order[];
    categories: MenuCategory[];
    updateOrderStatus: (id: string, s: OrderStatus) => void;
    userRole: Role | string;
    hasPermission: (p: Permission) => boolean;
}

const formatTimeMMSS = (ms: number) => {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000));
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  if (mins >= 99) {
    return `${mins}m`;
  }
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
};

const PrepTimerBadge = ({ order, now }: { order: Order; now: number }) => {
  if (order.status !== OrderStatus.PREPARING) {
    return null;
  }

  const prepStart = order.preparingStartedAt || order.updatedAt || order.timestamp;
  const elapsedMs = Math.max(0, now - prepStart);
  const elapsedMins = Math.floor(elapsedMs / 60000);
  const formattedTime = formatTimeMMSS(elapsedMs);

  let bgClass = "bg-amber-100 text-amber-900 border-amber-400";
  let iconClass = "fa-stopwatch text-amber-700";
  let statusText = "In Prep";

  if (elapsedMins >= 15) {
    bgClass = "bg-rose-700 text-white border-rose-500 animate-pulse";
    iconClass = "fa-triangle-exclamation text-white";
    statusText = "Late";
  } else if (elapsedMins >= 8) {
    bgClass = "bg-amber-200 text-amber-950 border-amber-500";
    iconClass = "fa-fire-flame-curved text-amber-800";
    statusText = "Delay";
  }

  return (
    <div className={`px-2 py-0.5 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap ${bgClass}`}>
      <i className={`fas ${iconClass} text-[11px]`}></i>
      <span className="font-mono tabular-nums font-semibold">{formattedTime}</span>
      <span>{statusText}</span>
    </div>
  );
};

const KDSStatusBadge = ({ status }: { status: OrderStatus }) => {
  const configs: Record<string, { label: string, color: string, icon: string }> = {
    [OrderStatus.PENDING]: { 
      label: 'Queued', 
      color: 'bg-slate-100 text-slate-800 border-slate-300 dark:bg-slate-800 dark:text-slate-100 dark:border-slate-600', 
      icon: 'fa-clock',
    },
    [OrderStatus.PREPARING]: { 
      label: 'Preparing', 
      color: 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900/50 dark:text-amber-100 dark:border-amber-500', 
      icon: 'fa-fire-flame-curved',
    },
    [OrderStatus.READY]: { 
      label: 'Ready', 
      color: 'bg-emerald-100 text-emerald-900 border-emerald-500 dark:bg-emerald-900/50 dark:text-emerald-100 dark:border-emerald-400', 
      icon: 'fa-check-double',
    }
  };
  
  const config = configs[status] || { label: status, color: 'bg-slate-100 text-slate-800 border-slate-300', icon: 'fa-circle' };
  
  return (
    <span className={`px-2 py-0.5 rounded-md text-xs font-medium border inline-flex items-center gap-1.5 whitespace-nowrap ${config.color}`}>
      <i className={`fas ${config.icon} text-[11px]`}></i>
      {config.label}
    </span>
  );
};

const StationAlerts = ({ orders, categories }: { orders: Order[], categories: MenuCategory[] }) => {
  const stationStats = useMemo(() => {
    const stats: Record<string, { id: string, name: string, activeItems: number, totalPrepTimeMins: number, overloaded: boolean }> = {};

    categories.forEach(c => {
      stats[c.id] = { id: c.id, name: c.name, activeItems: 0, totalPrepTimeMins: 0, overloaded: false };
    });

    orders.forEach(order => {
      if (order.status === OrderStatus.PENDING || order.status === OrderStatus.PREPARING) {
        order.items.forEach(item => {
           const catId = item.categoryId || 'unknown';
           if (!stats[catId]) {
             stats[catId] = { id: catId, name: categories.find(c => c.id === catId)?.name || catId, activeItems: 0, totalPrepTimeMins: 0, overloaded: false };
           }

           let complexity = 1;
           if (item.selectedOptions && item.selectedOptions.length > 0) {
              complexity += item.selectedOptions.length * 0.5;
           }
           if (item.notes) {
              complexity += 1;
           }

           const prepTimeEstimate = complexity * 4 * item.quantity;

           stats[catId].activeItems += item.quantity;
           stats[catId].totalPrepTimeMins += prepTimeEstimate;
        });
      }
    });

    Object.values(stats).forEach(s => {
      s.overloaded = s.totalPrepTimeMins > 25; 
    });

    return Object.values(stats).filter(s => s.activeItems > 0).sort((a, b) => b.totalPrepTimeMins - a.totalPrepTimeMins);
  }, [orders, categories]);

  if (stationStats.length === 0) return null;

  return (
    <div className="flex flex-wrap gap-2">
       {stationStats.map(stat => (
          <div key={stat.id} className={`px-3 py-2 rounded-lg border flex items-center gap-3 ${stat.overloaded ? 'bg-rose-50 dark:bg-rose-950/60 border-rose-400 text-rose-900 dark:text-rose-100' : 'bg-white dark:bg-[#0f1b15] border-border text-slate-900 dark:text-white'}`}>
             <div className="min-w-0">
               <span className="text-xs font-semibold block truncate">{stat.name}</span>
               <span className="text-xs text-muted-foreground tabular-nums">{stat.activeItems} items</span>
             </div>
             <span className={`text-sm font-semibold tabular-nums shrink-0 ${stat.overloaded ? 'text-rose-700 dark:text-rose-300' : 'text-brand-700 dark:text-[#84cc16]'}`}>
               {Math.round(stat.totalPrepTimeMins)}m
             </span>
          </div>
       ))}
    </div>
  );
};

const KDSView: React.FC<KDSViewProps> = ({ orders, categories = [], updateOrderStatus, userRole, hasPermission }) => {
  const [showToast, setShowToast] = useState(false);
  const [now, setNow] = useState(Date.now());
  const prevConfirmedIds = useRef<Set<string>>(new Set());
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const isReadOnlyAdmin = isReadOnlySystemAdminRole(userRole);
  const canPrepare = !isReadOnlyAdmin && hasPermission(Permission.PREPARE_ORDERS);

  const visibleOrders = useMemo(
    () => orders.filter(o => !isPayNowUnpaidOrder(o)),
    [orders]
  );

  const activeOrders = visibleOrders.filter(o => 
    o.status === OrderStatus.PENDING || 
    o.status === OrderStatus.PREPARING ||
    o.status === OrderStatus.READY
  );

  useEffect(() => {
    audioRef.current = new Audio('https://assets.mixkit.co/active_storage/sfx/2354/2354-preview.mp3');
    audioRef.current.volume = 0.15;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const currentConfirmedIds = visibleOrders.filter(o => o.status === OrderStatus.PENDING).map(o => o.id);
    const newOrderIds = currentConfirmedIds.filter(id => !prevConfirmedIds.current.has(id));
    
    if (newOrderIds.length > 0 && prevConfirmedIds.current.size > 0) {
        setShowToast(true);
        if (audioRef.current) audioRef.current.play().catch(() => {});
        setTimeout(() => setShowToast(false), 6000);
    }
    prevConfirmedIds.current = new Set(currentConfirmedIds);
  }, [visibleOrders]);

  const sortedOrders = [...activeOrders].sort((a, b) => a.timestamp - b.timestamp);

  return (
    <div className="space-y-3 w-full">
       {showToast && (
         <div className="fixed top-14 left-1/2 -translate-x-1/2 z-[500]">
           <div className="bg-brand-700 text-white px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-3 border border-[#84cc16]">
              <i className="fas fa-fire-flame-curved text-[#84cc16]"></i>
              <span className="text-[13px] font-semibold">New order received in kitchen queue</span>
           </div>
         </div>
       )}

       <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-border">
         <div className="flex items-center gap-2.5">
           <h2 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white">Active Tickets</h2>
           <span className="px-2 py-0.5 rounded-md bg-brand-600 text-white dark:bg-[#84cc16] dark:text-[#0a140d] text-xs font-medium tabular-nums">
             {activeOrders.filter(o => o.status !== OrderStatus.READY).length} processing
           </span>
         </div>
         <span className="text-xs text-muted-foreground tabular-nums">
           {activeOrders.length} total active
         </span>
       </div>

       <StationAlerts orders={visibleOrders} categories={categories} />

       {activeOrders.length === 0 ? (
         <div className="flex flex-col items-center justify-center py-16 px-4 text-center rounded-xl border border-dashed border-border bg-white dark:bg-[#0f1b15]">
           <i className="fas fa-layer-group text-3xl text-muted-foreground mb-3"></i>
           <p className="text-sm font-semibold text-slate-900 dark:text-white">Kitchen Queue Empty</p>
           <p className="text-xs text-muted-foreground mt-1">New tickets will appear here automatically.</p>
         </div>
       ) : (
         <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3 items-start">
           {sortedOrders.map(order => {
             const elapsedMins = Math.floor((now - order.timestamp) / 60000);
             const progress = Math.min(100, (elapsedMins / 20) * 100);
             const isLate = elapsedMins >= 15 && order.status !== OrderStatus.READY;
             const isCritical = elapsedMins >= 25 && order.status !== OrderStatus.READY;
             
             const borderClass = isCritical
               ? 'border-rose-500 ring-1 ring-rose-500/40'
               : isLate
               ? 'border-amber-500'
               : 'border-border';
             const progressColor = isCritical ? 'bg-rose-600' : isLate ? 'bg-amber-500' : 'bg-brand-600 dark:bg-[#84cc16]';

             return (
               <div 
                 key={order.id} 
                 className={`bg-white dark:bg-[#0f1b15] rounded-xl border ${borderClass} overflow-hidden flex flex-col shadow-xs`}
               >
                 <div className="h-1 bg-slate-200 dark:bg-slate-800 w-full">
                   <div className={`h-full transition-all duration-1000 ${progressColor}`} style={{ width: `${progress}%` }} />
                 </div>

                 <div className={`p-3 border-b border-border flex items-start justify-between gap-2 ${isLate ? 'bg-rose-50/70 dark:bg-rose-950/30' : 'bg-slate-50/70 dark:bg-[#13211a]'}`}>
                   <div className="min-w-0 space-y-1.5">
                     <div className="flex items-center gap-2 flex-wrap">
                       <h3 className="text-sm font-semibold text-slate-900 dark:text-white tabular-nums">#{order.id.slice(-4)}</h3>
                       <span className="text-xs text-muted-foreground truncate">
                         {order.tableId ? `Table ${order.tableId}` : 'Takeaway'}
                       </span>
                       {order.reservationId && (
                         <span className="px-1.5 py-0.5 rounded bg-sky-50 dark:bg-sky-950/60 border border-sky-300 dark:border-sky-700 text-[10px] font-bold text-sky-800 dark:text-sky-200 inline-flex items-center gap-1">
                           <i className="fas fa-calendar-check text-[9px]"></i>
                           {order.customerName ? `${order.customerName}${order.partySize ? ` (${order.partySize}p)` : ''}` : 'Reserved'}
                         </span>
                       )}
                     </div>
                     <div className="flex flex-wrap items-center gap-1.5">
                       <KDSStatusBadge status={order.status} />
                       <PrepTimerBadge order={order} now={now} />
                     </div>
                   </div>
                   <div className="text-right shrink-0">
                     <span className={`text-sm font-semibold tabular-nums ${isLate ? 'text-rose-700 dark:text-rose-300' : 'text-slate-900 dark:text-white'}`}>
                       {elapsedMins}m
                     </span>
                     <p className="text-[11px] text-muted-foreground">age</p>
                   </div>
                 </div>
                 
                 <div className="p-3 space-y-1.5">
                   {order.items.map((item, idx) => (
                     <div key={idx} className="flex items-start gap-2 text-[13px]">
                       <span className="w-6 h-6 rounded-md bg-[#0e1a13] dark:bg-[#84cc16] text-[#84cc16] dark:text-[#0a140d] text-xs font-semibold flex items-center justify-center shrink-0 tabular-nums">
                         {item.quantity}
                       </span>
                       <div className="min-w-0 flex-1">
                         <p className="font-medium text-slate-900 dark:text-white leading-snug break-words">{item.name}</p>
                         {item.notes && (
                           <p className="mt-1 px-2 py-1 rounded bg-amber-50 dark:bg-amber-950/50 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-100">
                             <i className="fas fa-circle-exclamation mr-1 text-amber-700 dark:text-amber-300"></i>
                             {item.notes}
                           </p>
                         )}
                       </div>
                     </div>
                   ))}
                 </div>

                 <div className="p-3 pt-2 border-t border-border bg-slate-50/60 dark:bg-[#13211a]/60">
                   {order.status === OrderStatus.PENDING && (
                     <button 
                       disabled={!canPrepare}
                       className="w-full h-9 px-3 rounded-lg bg-[#0e1a13] hover:bg-brand-700 dark:bg-[#84cc16] dark:text-[#0a140d] dark:hover:bg-[#9be034] text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed" 
                       onClick={() => updateOrderStatus(order.id, OrderStatus.PREPARING)}
                     >
                       Start Prep
                     </button>
                   )}
                   {order.status === OrderStatus.PREPARING && (
                     <button 
                       disabled={!canPrepare}
                       className={`w-full h-9 px-3 rounded-lg text-white text-[13px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${isLate ? 'bg-rose-700 hover:bg-rose-800' : 'bg-brand-600 hover:bg-brand-700'}`} 
                       onClick={() => updateOrderStatus(order.id, OrderStatus.READY)}
                     >
                       {isLate ? 'Critical Clear' : 'Mark Ready'}
                     </button>
                   )}
                   {order.status === OrderStatus.READY && (
                     <div className="w-full h-9 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200 border border-emerald-400 dark:border-emerald-700 text-[13px] font-medium inline-flex items-center justify-center gap-1.5 whitespace-nowrap">
                       <i className="fas fa-check-circle text-xs"></i> Ready for Runner
                     </div>
                   )}
                 </div>
               </div>
             );
           })}
         </div>
       )}
    </div>
  );
};

export default KDSView;
