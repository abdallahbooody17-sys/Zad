import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Bell, LoaderCircle, Smartphone, X } from 'lucide-react';

interface PushPermissionPromptModalProps {
  open: boolean;
  supported: boolean;
  isIOSNeedsInstall: boolean;
  permission: NotificationPermission;
  busy: boolean;
  onEnable: () => Promise<{ ok: boolean; message: string }>;
  onDismiss: () => void;
}

export const PushPermissionPromptModal: React.FC<
  PushPermissionPromptModalProps
> = ({
  open,
  supported,
  isIOSNeedsInstall,
  permission,
  busy,
  onEnable,
  onDismiss,
}) => {
  const [feedback, setFeedback] = useState<{
    kind: 'error' | 'info' | 'success';
    text: string;
  } | null>(null);

  useEffect(() => {
    if (!open) {
      setFeedback(null);
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) {
        onDismiss();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, busy, onDismiss]);

  if (!open || typeof document === 'undefined') return null;

  const isDenied = permission === 'denied';

  const handleEnableClick = async () => {
    setFeedback(null);
    const res = await onEnable();
    if (res.ok) {
      setFeedback({ kind: 'success', text: res.message });
      window.setTimeout(() => {
        onDismiss();
      }, 900);
      return;
    }
    setFeedback({
      kind: isIOSNeedsInstall ? 'info' : 'error',
      text: res.message,
    });
  };

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="لا يفوتك الخير"
      dir="rtl"
      className="fixed inset-0 z-[115] flex items-center justify-center p-4 sm:p-5 bg-black/78 backdrop-blur-sm zad-fade-in"
    >
      <div className="relative w-full max-w-[390px] max-h-[88dvh] overflow-y-auto rounded-[26px] border border-[#2c4a3b] bg-[radial-gradient(circle_at_50%_0%,rgba(45,110,76,0.22),transparent_60%),linear-gradient(180deg,#111a16_0%,#090d0b_100%)] p-6 text-center space-y-4 shadow-[0_28px_72px_rgba(0,0,0,0.88)]">
        <button
          type="button"
          onClick={onDismiss}
          disabled={busy}
          aria-label="إغلاق"
          className="absolute top-3.5 left-3.5 min-w-[34px] min-h-[34px] rounded-[10px] border border-[#22342b] bg-[#0e1612] text-[#8fa297] hover:text-[#f1f2ec] grid place-items-center disabled:opacity-50"
        >
          <X size={15} />
        </button>

        <div className="flex flex-col items-center space-y-2.5 pt-1">
          <span className="w-12 h-12 rounded-[16px] border border-[#3a6b52] bg-gradient-to-br from-[#1b4334] to-[#0e1915] text-[#e0c892] grid place-items-center shadow-[0_10px_24px_rgba(0,0,0,0.45)]">
            <Bell size={22} />
          </span>
          <h2 className="text-[19px] sm:text-[20px] font-bold text-[#f1f2ec]">
            لا يفوتك الخير 🌙
          </h2>
        </div>

        <p className="text-[13px] leading-[1.9] text-[#c3d1c8]">
          «فعّل الإشعارات لتصلك الأذكار والتذكيرات الإسلامية ومواقيت الصلاة، وتبقى
          على صلة دائمة بالخير».
        </p>

        {isIOSNeedsInstall && (
          <div className="rounded-[14px] border border-[#443a21] bg-[#1b180f] px-3.5 py-2.5 text-[11.5px] leading-[1.8] text-[#e0c892] flex items-start gap-2 text-right">
            <Smartphone size={16} className="shrink-0 mt-0.5 text-[#c9ad72]" />
            <span>
              على أجهزة iPhone وiPad: اضغط زر المشاركة في Safari ثم{' '}
              <b>«إضافة إلى الشاشة الرئيسية»</b> أولًا لتفعيل الإشعارات.
            </span>
          </div>
        )}

        {!isIOSNeedsInstall && !supported && (
          <div className="rounded-[14px] border border-[#2a3b31] bg-[#0e1511] px-3.5 py-2.5 text-[11.5px] leading-[1.8] text-[#9eb4a7]">
            متصفحك الحالي لا يدعم إشعارات الويب، أو يحتاج إلى تثبيت التطبيق كـ
            PWA أولًا.
          </div>
        )}

        {isDenied && (
          <div className="rounded-[14px] border border-[#543034] bg-[#1c1113] px-3.5 py-2.5 text-[11.5px] leading-[1.8] text-[#eba0a0]">
            الإشعارات محظورة حاليًا من المتصفح. يمكنك السماح بها لاحقًا من
            إعدادات الموقع في المتصفح (الأذونات → الإشعارات).
          </div>
        )}

        {feedback && (
          <div
            className={`rounded-[12px] border px-3 py-2 text-[11.5px] leading-[1.7] ${
              feedback.kind === 'success'
                ? 'border-[#2f664b] bg-[#11241a] text-[#8be0b8]'
                : feedback.kind === 'info'
                  ? 'border-[#443a21] bg-[#1b180f] text-[#e0c892]'
                  : 'border-[#543034] bg-[#1c1113] text-[#eba0a0]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        <div className="space-y-2 pt-1">
          {supported && !isDenied && !isIOSNeedsInstall && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleEnableClick()}
              className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] hover:brightness-105 active:scale-[0.99] transition-all text-white text-[13.5px] font-bold flex items-center justify-center gap-2 shadow-[0_12px_28px_rgba(29,118,88,0.34)] disabled:opacity-60"
            >
              {busy ? (
                <LoaderCircle size={17} className="animate-spin" />
              ) : (
                <Bell size={16} />
              )}
              <span>تفعيل الإشعارات</span>
            </button>
          )}

          <button
            type="button"
            disabled={busy}
            onClick={onDismiss}
            className="w-full min-h-[44px] rounded-[13px] border border-[#2a3b31] bg-[#0f1612] hover:border-[#3e5749] text-[#b4c4ba] text-[13px] font-semibold transition-colors disabled:opacity-60"
          >
            {isDenied || isIOSNeedsInstall || !supported ? 'حسنًا' : 'ليس الآن'}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
