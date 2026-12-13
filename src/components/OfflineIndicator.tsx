import React, { useEffect, useState } from 'react';
import { RefreshCw, Wifi, WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';
import {
  getOfflineSyncStatus,
  subscribeSyncStatus,
  type OfflineSyncStatus,
} from '../utils/offlineSync';

function useSyncStatus(): OfflineSyncStatus {
  const [status, setStatus] = useState<OfflineSyncStatus>(() =>
    getOfflineSyncStatus()
  );

  useEffect(() => {
    return subscribeSyncStatus(setStatus);
  }, []);

  return status;
}

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

export const ConnectionStatusBadge: React.FC = () => {
  const isOnline = useOnlineStatus();
  const syncStatus = useSyncStatus();

  if (!isOnline) {
    return (
      <span
        title="أنت تتصفح بدون اتصال بالإنترنت"
        className="min-h-[30px] px-2 rounded-full border border-[#614f27] bg-[#211b0f] text-[#f0d89d] text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-[#e09d55] shrink-0" />
        <WifiOff size={11} className="text-[#c9ad72] shrink-0" />
        <span>بدون إنترنت</span>
      </span>
    );
  }

  if (syncStatus.isSyncing || syncStatus.pendingCount > 0) {
    return (
      <span
        title="جاري مزامنة التقدم والنقاط مع الحساب"
        className="min-h-[30px] px-2 rounded-full border border-[#2f5b47] bg-[#12261d] text-[#a5e1bd] text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
      >
        <RefreshCw
          size={11}
          className={`text-[#55c69a] shrink-0 ${
            syncStatus.isSyncing ? 'animate-spin' : ''
          }`}
        />
        <span>
          مزامنة ({toArDigits(syncStatus.pendingCount)})
        </span>
      </span>
    );
  }

  return (
    <span
      title="متصل بالإنترنت"
      className="min-h-[30px] px-2 rounded-full border border-[#244234] bg-[#0f1a15] text-[#83d2a7] text-[10px] font-semibold inline-flex items-center gap-1 whitespace-nowrap"
    >
      <span className="w-1.5 h-1.5 rounded-full bg-[#55c69a] shrink-0" />
      <Wifi size={11} className="text-[#55c69a] shrink-0" />
      <span>متصل</span>
    </span>
  );
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  const syncStatus = useSyncStatus();

  if (isOnline && !syncStatus.isSyncing && syncStatus.pendingCount === 0) {
    return null;
  }

  if (!isOnline) {
    return (
      <div className="sticky top-14 z-20 mx-4 mt-3 flex items-center justify-between gap-2 rounded-[12px] border border-[#614f27] bg-[#211b0f] px-3.5 py-2 text-[11px] text-[#e6cb8e]">
        <div className="flex items-center gap-2 min-w-0">
          <WifiOff size={14} className="shrink-0 text-[#c9ad72]" />
          <span>
            وضع عدم الاتصال — المصحف والأذكار واختبر دينك تعمل محلياً وسيتم حفظ ومزامنة تقدمك تلقائياً.
          </span>
        </div>
        {syncStatus.pendingCount > 0 && (
          <span className="shrink-0 rounded-[8px] border border-[#6e582c] bg-[#2a2212] px-2 py-0.5 text-[10px] font-bold text-[#f0d89d] tabular-nums">
            {toArDigits(syncStatus.pendingCount)} بانتظار المزامنة
          </span>
        )}
      </div>
    );
  }

  return (
    <div className="sticky top-14 z-20 mx-4 mt-3 flex items-center gap-2 rounded-[12px] border border-[#2f5b47] bg-[#11241b] px-3.5 py-2 text-[11px] text-[#bfead1]">
      <RefreshCw
        size={14}
        className={`shrink-0 text-[#55c69a] ${
          syncStatus.isSyncing ? 'animate-spin' : ''
        }`}
      />
      <span>
        جاري مزامنة {toArDigits(syncStatus.pendingCount)} عملية محفوظة محلياً مع حسابك...
      </span>
    </div>
  );
};
