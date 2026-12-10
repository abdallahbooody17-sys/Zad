import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="sticky top-14 z-20 mx-4 mt-3 flex items-center gap-2 rounded-[12px] border border-[#614f27] bg-[#211b0f] px-3.5 py-2 text-[11px] text-[#e6cb8e]">
      <WifiOff size={14} className="shrink-0 text-[#c9ad72]" />
      <span>أنت تتصفح بدون اتصال — يتم عرض المحتوى المحفوظ مؤقتاً.</span>
    </div>
  );
};
