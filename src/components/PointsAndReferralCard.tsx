import React, { useState } from 'react';
import {
  Award,
  Check,
  Copy,
  Flame,
  Gift,
  LoaderCircle,
  Share2,
  Target,
  Trophy,
  UserPlus,
  UserRound,
} from 'lucide-react';
import type { GamificationSummary } from '../types';
import {
  getNextBadgeThreshold,
  getVisualProgressPercent,
  reconcileGamificationSummary,
} from '../utils/gamificationHelpers';

interface PointsAndReferralCardProps {
  summary: GamificationSummary | null;
  loading: boolean;
  onClaimReferral: (code: string) => Promise<boolean>;
  onNotifyToast: (msg: string) => void;
  onRetryLoad?: () => void;
}

export const PointsAndReferralCard: React.FC<PointsAndReferralCardProps> = ({
  summary,
  loading,
  onClaimReferral,
  onNotifyToast,
  onRetryLoad,
}) => {
  const [friendCodeInput, setFriendCodeInput] = useState('');
  const [claimingRef, setClaimingRef] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [showAllTx, setShowAllTx] = useState(false);

  if (loading && !summary) {
    return (
      <div className="rounded-[20px] border border-[#223029] bg-[#101613] p-6 flex items-center justify-center gap-2 text-[12px] text-[#93a098]">
        <LoaderCircle size={16} className="animate-spin text-[#55c69a]" />
        <span>جاري تحميل نظام النقاط ودعوة الأصدقاء...</span>
      </div>
    );
  }

  if (!summary) {
    return (
      <div className="rounded-[20px] border border-[#3e3722] bg-[#141510] p-5 text-center space-y-3">
        <div className="w-11 h-11 rounded-[14px] bg-[#262012] border border-[#5a4b29] text-[#c9ad72] grid place-items-center mx-auto">
          <Award size={20} />
        </div>
        <div>
          <b className="block text-[13px] text-[#f1f2ec]">
            رصيد النقاط ودعوة الأصدقاء
          </b>
          <p className="text-[11px] text-[#9eb0a5] mt-1">
            لم يتم استلام رصيد النقاط من الخادم بعد. اضغط للتحديث ومزامنة نقاطك.
          </p>
        </div>
        {onRetryLoad && (
          <button
            type="button"
            onClick={onRetryLoad}
            className="min-h-[40px] px-4 rounded-[11px] bg-[#1b3b2d] border border-[#32694f] text-[#a5e1bd] text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
          >
            <span>تحديث النقاط الآن</span>
          </button>
        )}
      </div>
    );
  }

  const inviteUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/?ref=${encodeURIComponent(summary.referral_code)}`
      : `/?ref=${summary.referral_code}`;

  async function copyText(text: string, type: 'code' | 'link', successMsg: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      onNotifyToast(successMsg);
      setTimeout(() => setCopiedType(null), 2000);
    } catch {
      onNotifyToast('تعذر النسخ التلقائي على هذا المتصفح.');
    }
  }

  async function shareInvite() {
    const shareText = `انضم معي إلى منصة زاد المسلم للأذكار والقرآن الكريم ومواقيت الصلاة، واستخدم كود الدعوة (${summary?.referral_code}) لتحصل على ٢٥ نقطة ترحيبية:\n${inviteUrl}`;
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'دعوة إلى منصة زاد المسلم',
          text: shareText,
          url: inviteUrl,
        });
        return;
      } catch {
        // Fallback to clipboard
      }
    }
    await copyText(shareText, 'link', 'تم نسخ رسالة ورابط الدعوة لمشاركتها مع أصدقائك!');
  }

  async function handleReferralSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = friendCodeInput.trim();
    if (!cleaned) return;
    setClaimingRef(true);
    try {
      const ok = await onClaimReferral(cleaned);
      if (ok) setFriendCodeInput('');
    } finally {
      setClaimingRef(false);
    }
  }

  const reconciled = reconcileGamificationSummary(summary);
  const rankTarget = getNextBadgeThreshold(reconciled.points);
  const rankBarWidth = rankTarget
    ? getVisualProgressPercent(reconciled.points, rankTarget)
    : 100;
  const goalTarget = reconciled.goal_target ?? 5000;
  const goalBarWidth = getVisualProgressPercent(reconciled.points, goalTarget);

  const displayedTx = showAllTx
    ? reconciled.transactions
    : reconciled.transactions.slice(0, 4);

  return (
    <div className="space-y-4">
      {/* بطاقة النقاط والرتبة الإيمانية */}
      <div className="rounded-[22px] border border-[#3e3722] bg-gradient-to-b from-[#17150e] via-[#111714] to-[#0d1210] p-4 space-y-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-[14px] bg-[#262012] border border-[#5a4b29] text-[#c9ad72] grid place-items-center shrink-0">
              <Award size={21} />
            </span>
            <div className="min-w-0">
              <span className="text-[11px] text-[#c9ad72] font-semibold">
                رصيد النقاط والرتبة
              </span>
              <h2 className="text-[17px] font-bold text-[#f1f2ec] mt-0.5">
                {reconciled.badge_title}
              </h2>
            </div>
          </div>

          <div className="text-left shrink-0">
            <span className="block text-[22px] font-extrabold text-[#f0d89d] tabular-nums leading-none">
              {reconciled.points}
            </span>
            <small className="text-[10px] text-[#9eb0a5]">نقطة</small>
          </div>
        </div>

        {/* شريط التقدم للرتبة التالية */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[11px] gap-2">
            <span className="text-[#a5b5ab]">
              {reconciled.next_badge_title
                ? `متبقي ${reconciled.points_to_next_badge} نقطة للوصول إلى «${reconciled.next_badge_title}»`
                : 'وصلت إلى أعلى رتبة في المنصة ما شاء الله'}
            </span>
            <span className="text-[#c9ad72] font-bold tabular-nums shrink-0">
              {rankTarget ? `${reconciled.points} / ${rankTarget} (${reconciled.progress_percent}%)` : '100%'}
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#090d0b] border border-[#222f28] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-[#c9ad72] to-[#55c69a] transition-all duration-500"
              style={{ width: `${rankBarWidth}%` }}
            />
          </div>
        </div>

        {/* هدف 5000 نقطة */}
        <div className="rounded-[14px] border border-[#2d382d] bg-[#0b100e] p-3 space-y-1.5">
          <div className="flex items-center justify-between text-[11px] gap-2">
            <span className="flex items-center gap-1.5 text-[#f0d89d] font-semibold">
              <Target size={13} className="text-[#c9ad72]" />
              <span>الهدف الكبير: {goalTarget} نقطة</span>
            </span>
            <span className="text-[#55c69a] font-bold tabular-nums shrink-0">
              {reconciled.points} / {goalTarget} ({reconciled.goal_progress_percent}%)
            </span>
          </div>
          <div className="w-full h-2.5 rounded-full bg-[#060807] border border-[#222d26] overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-[#e0bc66] to-[#55c69a] transition-all duration-500"
              style={{ width: `${goalBarWidth}%` }}
            />
          </div>
          <p className="text-[10px] text-[#8d9d93]">
            {reconciled.goal_reached
              ? 'مبارك! حققت هدف ٥٠٠٠ نقطة ويستمر رصيدك في الزيادة مع كل إنجاز.'
              : `متبقي ${reconciled.points_to_goal} نقطة لتحقيق الهدف.`}
          </p>
        </div>

        {summary.last_achievement_label && (
          <div className="rounded-[12px] border border-[#283a30] bg-[#0d1511] px-3 py-2 flex items-center gap-2 text-[11px] text-[#cbe3d5]">
            <Trophy size={14} className="text-[#c9ad72] shrink-0" />
            <span className="truncate">آخر إنجاز: {summary.last_achievement_label}</span>
          </div>
        )}

        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-[13px] border border-[#223029] bg-[#0d1310] p-2.5 flex items-center gap-2.5">
            <Flame size={17} className="text-[#c9ad72] shrink-0" />
            <div>
              <b className="block text-[14px] text-[#f1f2ec] tabular-nums">
                {summary.streak_days} يوم
              </b>
              <small className="text-[10px] text-[#8d9b92]">سلسلة الحضور</small>
            </div>
          </div>
          <div className="rounded-[13px] border border-[#223029] bg-[#0d1310] p-2.5 flex items-center gap-2.5">
            <UserPlus size={17} className="text-[#55c69a] shrink-0" />
            <div>
              <b className="block text-[14px] text-[#f1f2ec] tabular-nums">
                {summary.referrals_count} صديق
              </b>
              <small className="text-[10px] text-[#8d9b92]">انضموا بدعوتك</small>
            </div>
          </div>
        </div>

        <div className="rounded-[12px] border border-[#1d2822] bg-[#0a0f0d] p-3 text-[11px] text-[#9eb0a5] leading-[1.85]">
          <strong className="block text-[#d7e2db] mb-1">طرق كسب النقاط:</strong>
          <span>• كل إجابة صحيحة في اختبر دينك: +10 · ورد القرآن اليومي: +10 · كل 33 تسبيحة: +5 · تفعيل الإشعارات: +20 · دعوة صديق: +50 لك و+25 لصديقك.</span>
        </div>
      </div>

      {/* بطاقة دعوة الأصدقاء */}
      <div className="rounded-[22px] border border-[#243d31] bg-gradient-to-b from-[#122019] to-[#0d1210] p-4 space-y-3.5">
        <div className="flex items-start gap-3">
          <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
            <Gift size={19} />
          </span>
          <div className="min-w-0">
            <h3 className="text-[14px] font-bold text-[#f1f2ec]">
              دعوة الأصدقاء (+50 نقطة لكل صديق)
            </h3>
            <p className="text-[11px] text-[#9eb0a5] leading-[1.7] mt-0.5">
              شارك رابط أو كود دعوتك مع أهلك وأصدقائك؛ الدالّ على الخير كفاعله،
              وتحصل على +50 نقطة وصديقك على +25 نقطة فور تسجيله.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-[14px] border border-[#2d4f3f] bg-[#0a110e] px-3.5 py-2.5">
          <div>
            <small className="block text-[10px] text-[#8d9b92]">كود الدعوة الخاص بك</small>
            <b dir="ltr" className="text-[16px] font-extrabold tracking-widest text-[#f0d89d]">
              {summary.referral_code}
            </b>
          </div>
          <button
            type="button"
            onClick={() =>
              void copyText(
                summary.referral_code,
                'code',
                'تم نسخ كود الدعوة الخاص بك!'
              )
            }
            className="min-h-[38px] px-3 rounded-[10px] border border-[#315544] bg-[#152820] text-[#9be0bc] text-[11px] font-semibold flex items-center gap-1.5"
          >
            {copiedType === 'code' ? <Check size={14} /> : <Copy size={14} />}
            <span>نسخ الكود</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void shareInvite()}
            className="min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#9c7d3b] to-[#c9ad72] text-[#080a0c] text-[12px] font-bold flex items-center justify-center gap-1.5"
          >
            <Share2 size={15} />
            <span>مشاركة الدعوة</span>
          </button>
          <button
            type="button"
            onClick={() =>
              void copyText(
                inviteUrl,
                'link',
                'تم نسخ رابط الدعوة المباشر!'
              )
            }
            className="min-h-[44px] rounded-[12px] border border-[#2b4036] bg-[#131d18] text-[#cbe0d4] text-[12px] font-semibold flex items-center justify-center gap-1.5"
          >
            {copiedType === 'link' ? <Check size={15} /> : <Copy size={15} />}
            <span>نسخ الرابط</span>
          </button>
        </div>

        {!summary.referred_by && (
          <form
            onSubmit={handleReferralSubmit}
            className="pt-2 border-t border-[#1d2d25] space-y-2"
          >
            <label className="block text-[11px] text-[#c3d0c8]">
              هل دعاك صديق؟ أدخل كود الدعوة لتحصل على +25 نقطة ترحيبية:
            </label>
            <div className="flex gap-2">
              <input
                dir="ltr"
                value={friendCodeInput}
                onChange={(e) =>
                  setFriendCodeInput(
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16)
                  )
                }
                placeholder="ZADXXXXXX"
                className="flex-1 min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-3 text-[12px] tracking-wider text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
              <button
                type="submit"
                disabled={claimingRef || !friendCodeInput.trim()}
                className="min-h-[42px] px-4 rounded-[11px] bg-[#1b3c2d] border border-[#32664b] text-[#a5e1bd] text-[12px] font-bold disabled:opacity-50 flex items-center gap-1.5"
              >
                {claimingRef && <LoaderCircle size={14} className="animate-spin" />}
                <span>تفعيل</span>
              </button>
            </div>
          </form>
        )}
      </div>

      {/* سجل النقاط */}
      {summary.transactions.length > 0 && (
        <div className="rounded-[20px] border border-[#202c26] bg-[#101513] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1c2621] flex items-center justify-between">
            <h3 className="text-[13px] font-bold text-[#f1f2ec]">سجل نقاطك</h3>
            {summary.transactions.length > 4 && (
              <button
                type="button"
                onClick={() => setShowAllTx((p) => !p)}
                className="text-[11px] text-[#55c69a] font-semibold"
              >
                {showAllTx ? 'عرض أقل' : `عرض الكل (${summary.transactions.length})`}
              </button>
            )}
          </div>
          <div className="divide-y divide-[#1a231e]">
            {displayedTx.map((tx) => (
              <div
                key={tx.id}
                className="px-4 py-2.5 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <b className="block text-[12px] font-medium text-[#e5ebe7] truncate">
                    {tx.label}
                  </b>
                  <small className="text-[10px] text-[#7a8980] tabular-nums">
                    {new Date(tx.created_at).toLocaleDateString('ar-EG', {
                      month: 'short',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </small>
                </div>
                <span className="shrink-0 text-[12px] font-bold text-[#55c69a] tabular-nums">
                  +{tx.points}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* لوحة الشرف الإيمانية */}
      {summary.leaderboard.length > 0 && (
        <div className="rounded-[20px] border border-[#202c26] bg-[#101513] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#1c2621] flex items-center gap-2">
            <Trophy size={15} className="text-[#c9ad72]" />
            <h3 className="text-[13px] font-bold text-[#f1f2ec]">
              لوحة الشرف — المتنافسون في الخير
            </h3>
          </div>
          <div className="divide-y divide-[#1a231e]">
            {summary.leaderboard.map((entry) => (
              <div
                key={`${entry.rank}-${entry.display_name}`}
                className={`px-4 py-2.5 flex items-center justify-between gap-2.5 ${
                  entry.is_me ? 'bg-[#14251d]/70' : ''
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-6 h-6 rounded-full text-[11px] font-bold grid place-items-center shrink-0 tabular-nums ${
                      entry.rank === 1
                        ? 'bg-[#3b2f13] text-[#f0d89d] border border-[#7c642b]'
                        : entry.rank === 2
                        ? 'bg-[#212b26] text-[#d5ded8]'
                        : entry.rank === 3
                        ? 'bg-[#2a2019] text-[#d8b48c]'
                        : 'bg-[#131a17] text-[#8d9b92]'
                    }`}
                  >
                    {entry.rank}
                  </span>
                  {entry.avatar_url ? (
                    <img
                      src={entry.avatar_url}
                      alt={entry.display_name}
                      className="w-8 h-8 rounded-[10px] object-cover border border-[#2d4539] shrink-0"
                    />
                  ) : (
                    <span className="w-8 h-8 rounded-[10px] bg-[#172820] border border-[#294437] text-[#55c69a] grid place-items-center shrink-0">
                      <UserRound size={14} />
                    </span>
                  )}
                  <div className="min-w-0">
                    <b className="block text-[12px] text-[#f1f2ec] truncate">
                      {entry.display_name}
                      {entry.is_me ? ' (أنت)' : ''}
                    </b>
                    <small className="text-[10px] text-[#8d9b92]">
                      {entry.badge_title}
                    </small>
                  </div>
                </div>
                <span className="shrink-0 text-[12px] font-bold text-[#c9ad72] tabular-nums">
                  {entry.points} نقطة
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
