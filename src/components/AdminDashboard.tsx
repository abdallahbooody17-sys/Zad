import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Award,
  Bell,
  BellRing,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  Clock,
  Database,
  Eye,
  EyeOff,
  Flame,
  HelpCircle,
  History,
  Image as ImageIcon,
  Link2,
  LoaderCircle,
  Mail,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserRound,
  Users,
  XCircle,
} from 'lucide-react';
import {
  CATEGORIES,
  CONTENT_CATEGORIES,
  type AdminGuestEntry,
  type AdminGuestsResponse,
  type AdminRegisteredUser,
  type AdminSupabaseDiagnostics,
  type AdminUsersResponse,
  type ContentCategory,
  type DailyReminder,
  type Notice,
  type Post,
  type PushLogEntry,
  type PushOverviewResponse,
  type ScheduledPushNotification,
  type SeedPostsResult,
} from '../types';
import { getCountryByCode } from '../utils/worldCountries';
import { AdminQuizManager } from './AdminQuizManager';
import { CustomSelectSheet } from './CustomSelectSheet';

interface AdminDashboardProps {
  posts: Post[];
  notices: Notice[];
  hasDatabasePosts: boolean;
  isDemoMode: boolean;
  currentPushEndpoint?: string | null;
  getAdminHeaders: () => Promise<Record<string, string>>;
  onNotifyToast: (msg: string) => void;
  onRefreshContent: () => Promise<unknown>;
  onSavePost: (
    payload: {
      title: string;
      body: string;
      category: ContentCategory;
      reference: string;
      is_published: boolean;
      notifyUsers?: boolean;
    },
    editingId: string | null
  ) => Promise<boolean>;
  onTogglePublish: (post: Post) => Promise<void>;
  onDeletePost: (id: string) => Promise<void>;
  onSeedInitialPosts: () => Promise<SeedPostsResult>;
  onPublishNotice: (
    title: string,
    body: string,
    alsoSendPush?: boolean
  ) => Promise<boolean>;
  onDeleteNotice: (id: string) => Promise<void>;
}

const TIMEZONE_OPTIONS = [
  { value: 'Africa/Cairo', label: 'توقيت القاهرة (مصر)' },
  { value: 'Asia/Riyadh', label: 'توقيت الرياض (السعودية)' },
  { value: 'Asia/Dubai', label: 'توقيت دبي (الإمارات)' },
  { value: 'Asia/Amman', label: 'توقيت عمّان (الأردن)' },
  { value: 'Africa/Casablanca', label: 'توقيت الرباط (المغرب)' },
  { value: 'UTC', label: 'التوقيت العالمي (UTC)' },
];

const QUICK_URL_OPTIONS = [
  { label: 'الرئيسية', url: '/?tab=home' },
  { label: 'القرآن', url: '/?tab=quran' },
  { label: 'اختبر دينك', url: '/?tab=quiz' },
  { label: 'المكتبة', url: '/?tab=library' },
  { label: 'الأذكار', url: '/?tab=library&category=أذكار' },
  { label: 'الأدعية', url: '/?tab=library&category=أدعية' },
  { label: 'الإشعارات', url: '/?tab=notifications' },
];

export const AdminDashboard: React.FC<AdminDashboardProps> = ({
  posts,
  notices,
  hasDatabasePosts,
  isDemoMode,
  currentPushEndpoint = null,
  getAdminHeaders,
  onNotifyToast,
  onRefreshContent,
  onSavePost,
  onTogglePublish,
  onDeletePost,
  onSeedInitialPosts,
  onPublishNotice,
  onDeleteNotice,
}) => {
  const [adminTab, setAdminTab] = useState<
    | 'posts'
    | 'users'
    | 'guests'
    | 'quiz'
    | 'notices'
    | 'push'
    | 'reminders'
    | 'calendar'
  >('posts');

  // Guests directory state
  const [guests, setGuests] = useState<AdminGuestEntry[]>([]);
  const [guestsLoading, setGuestsLoading] = useState(false);
  const [guestsError, setGuestsError] = useState<string | null>(null);
  const [guestsSource, setGuestsSource] = useState<
    'supabase' | 'server-store' | 'table-missing' | null
  >(null);
  const [guestsTotalCount, setGuestsTotalCount] = useState(0);
  const [guestsActiveCount, setGuestsActiveCount] = useState(0);
  const [guestsConvertedCount, setGuestsConvertedCount] = useState(0);

  // Content management state
  const [showEditor, setShowEditor] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postCategory, setPostCategory] = useState<ContentCategory>('أدعية');
  const [postReference, setPostReference] = useState('');
  const [postPublished, setPostPublished] = useState(true);
  const [notifyUsersOnSave, setNotifyUsersOnSave] = useState(true);
  const [filterCategory, setFilterCategory] = useState<string>('الكل');
  const [savingPost, setSavingPost] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<SeedPostsResult | null>(null);

  // In-app notices state
  const [noticeTitle, setNoticeTitle] = useState('');
  const [noticeBody, setNoticeBody] = useState('');
  const [alsoSendPushNotice, setAlsoSendPushNotice] = useState(true);
  const [sendingNotice, setSendingNotice] = useState(false);

  // Web Push & Daily Reminders state
  const [pushLoading, setPushLoading] = useState(false);
  const [pushError, setPushError] = useState<string | null>(null);
  const [vapidConfigured, setVapidConfigured] = useState<boolean | null>(null);
  const [subscribersCount, setSubscribersCount] = useState(0);
  const [activeSubscribersCount, setActiveSubscribersCount] = useState(0);
  const [pushLogs, setPushLogs] = useState<PushLogEntry[]>([]);
  const [reminders, setReminders] = useState<DailyReminder[]>([]);
  const [scheduledNotifications, setScheduledNotifications] = useState<
    ScheduledPushNotification[]
  >([]);

  const [pushTitle, setPushTitle] = useState('');
  const [pushBody, setPushBody] = useState('');
  const [pushImageUrl, setPushImageUrl] = useState('');
  const [pushUrl, setPushUrl] = useState('/?tab=home');
  const [alsoSaveInApp, setAlsoSaveInApp] = useState(true);
  const [scheduleEnabled, setScheduleEnabled] = useState(false);
  const [scheduledFor, setScheduledFor] = useState('');
  const [scheduleTimezone, setScheduleTimezone] = useState('Africa/Cairo');
  const [sendingPush, setSendingPush] = useState(false);
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [cancellingScheduledId, setCancellingScheduledId] = useState<
    string | null
  >(null);

  const [savingReminderId, setSavingReminderId] = useState<string | null>(null);
  const [testingReminderId, setTestingReminderId] = useState<string | null>(
    null
  );
  const [runningCron, setRunningCron] = useState(false);

  // Hijri Calendar Offset Settings
  const [hijriOffset, setHijriOffset] = useState<number>(0);
  const [savingHijriOffset, setSavingHijriOffset] = useState(false);
  const [hijriPreviewText, setHijriPreviewText] = useState<string>('');

  // Registered users directory (synced from Supabase)
  const [registeredUsers, setRegisteredUsers] = useState<AdminRegisteredUser[]>(
    []
  );
  const [usersSource, setUsersSource] = useState<
    'supabase' | 'not-configured' | null
  >(null);
  const [usersDiagnostics, setUsersDiagnostics] =
    useState<AdminSupabaseDiagnostics | null>(null);
  const [usersLoading, setUsersLoading] = useState(false);
  const [backfillingUsers, setBackfillingUsers] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  const [usersSearch, setUsersSearch] = useState('');

  const [confirmDelete, setConfirmDelete] = useState<{
    type: 'post' | 'notice';
    id: string;
    label: string;
  } | null>(null);
  const [deleting, setDeleting] = useState(false);

  const publishedCount = useMemo(
    () => posts.filter((p) => p.is_published !== false).length,
    [posts]
  );
  const dbPostsCount = useMemo(
    () => posts.filter((p) => !p.isSample).length,
    [posts]
  );
  const samplePostsCount = useMemo(
    () => posts.filter((p) => p.isSample).length,
    [posts]
  );
  const draftCount = posts.length - publishedCount;

  const filteredPosts = useMemo(
    () =>
      posts.filter(
        (p) => filterCategory === 'الكل' || p.category === filterCategory
      ),
    [posts, filterCategory]
  );

  const loadPushOverview = useCallback(async () => {
    setPushLoading(true);
    setPushError(null);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/push/overview', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      const data = (await res.json().catch(() => ({}))) as
        | (PushOverviewResponse & { error?: string })
        | { error?: string };

      if (!res.ok || !('reminders' in data)) {
        setPushError(
          data.error || 'تعذر تحميل بيانات إشعارات Web Push من الخادم.'
        );
        return;
      }

      setVapidConfigured(data.vapidConfigured);
      setSubscribersCount(data.subscribersCount);
      setActiveSubscribersCount(data.activeSubscribersCount);
      setPushLogs(data.logs || []);
      setReminders(data.reminders || []);
      setScheduledNotifications(data.scheduledNotifications || []);
    } catch {
      setPushError('تعذر الاتصال بالخادم لجلب بيانات الإشعارات.');
    } finally {
      setPushLoading(false);
    }
  }, [getAdminHeaders]);

  const loadCalendarSettings = useCallback(async () => {
    try {
      const [settingsRes, prayerRes] = await Promise.all([
        fetch('/api/app-settings/public'),
        fetch('/api/prayer-times?cityKey=cairo'),
      ]);
      if (settingsRes.ok) {
        const sData = (await settingsRes.json()) as { hijriOffset?: number };
        if (typeof sData.hijriOffset === 'number') {
          setHijriOffset(sData.hijriOffset);
        }
      }
      if (prayerRes.ok) {
        const pData = (await prayerRes.json()) as {
          hijri?: {
            weekdayAr: string;
            day: string;
            monthAr: string;
            year: string;
          };
          gregorian?: { formatted: string };
        };
        if (pData.hijri) {
          setHijriPreviewText(
            `${pData.hijri.weekdayAr}، ${pData.hijri.day} ${pData.hijri.monthAr} ${pData.hijri.year} هـ`
          );
        }
      }
    } catch {
      // Ignore transient error
    }
  }, []);

  const loadGuests = useCallback(async () => {
    setGuestsLoading(true);
    setGuestsError(null);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/guests', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      const data = (await res.json().catch(() => ({}))) as Partial<AdminGuestsResponse> & {
        error?: string | null;
      };
      if (!res.ok || !Array.isArray(data.guests)) {
        setGuestsError(data.error || 'تعذر جلب سجل الزوار من الخادم.');
        return;
      }
      setGuestsSource(data.source || 'supabase');
      setGuests(data.guests);
      setGuestsTotalCount(Number(data.totalCount ?? data.guests.length));
      setGuestsActiveCount(
        Number(data.activeCount ?? data.guests.filter((g) => g.isActive).length)
      );
      setGuestsConvertedCount(
        Number(
          data.convertedCount ??
            data.guests.filter((g) => Boolean(g.convertedUserId)).length
        )
      );
      if (data.error) {
        setGuestsError(data.error);
      }
    } catch {
      setGuestsError('تعذر الاتصال بالخادم لجلب سجل الزوار.');
    } finally {
      setGuestsLoading(false);
    }
  }, [getAdminHeaders]);

  const loadRegisteredUsers = useCallback(async () => {
    setUsersLoading(true);
    setUsersError(null);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/users', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: {
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      const data = (await res.json().catch(() => ({}))) as
        | (AdminUsersResponse & { error?: string })
        | { error?: string };

      if (!res.ok || !('users' in data)) {
        setUsersError(
          data.error || 'تعذر جلب قائمة المسجلين من قاعدة البيانات.'
        );
        return;
      }

      setRegisteredUsers(data.users || []);
      setUsersSource(data.source);
      setUsersDiagnostics(data.diagnostics || null);
    } catch {
      setUsersError('تعذر الاتصال بالخادم لفحص المسجلين وقاعدة البيانات.');
    } finally {
      setUsersLoading(false);
    }
  }, [getAdminHeaders]);

  const handleRunSupabaseBackfill = useCallback(async () => {
    setBackfillingUsers(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/supabase/backfill', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'XMLHttpRequest',
          ...headers,
        },
      });
      const data = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        authUsersCount?: number;
        profilesBackfilled?: number;
        gamificationBackfilled?: number;
        readyTables?: number;
        totalTables?: number;
      };
      if (!res.ok || !data.ok) {
        onNotifyToast(data.error || 'تعذر تنفيذ المزامنة الآمنة مع Supabase.');
        return;
      }
      onNotifyToast(
        `تم التحقق من ${data.readyTables ?? 0}/${data.totalTables ?? 21} جدول ومزامنة ${data.authUsersCount ?? 0} مستخدم (ملفات مضافة: ${data.profilesBackfilled ?? 0}، نقاط: ${data.gamificationBackfilled ?? 0}).`
      );
      await loadRegisteredUsers();
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم أثناء المزامنة.');
    } finally {
      setBackfillingUsers(false);
    }
  }, [getAdminHeaders, loadRegisteredUsers, onNotifyToast]);

  const filteredRegisteredUsers = useMemo(() => {
    const q = usersSearch.trim().toLowerCase();
    if (!q) return registeredUsers;
    return registeredUsers.filter((u) =>
      `${u.fullName} ${u.phone ?? ''} ${u.email ?? ''} ${u.referralCode ?? ''} ${u.badgeTitle}`
        .toLowerCase()
        .includes(q)
    );
  }, [registeredUsers, usersSearch]);

  useEffect(() => {
    void loadPushOverview();
    void loadCalendarSettings();
    void loadRegisteredUsers();
  }, [loadPushOverview, loadCalendarSettings, loadRegisteredUsers]);

  async function handleSaveHijriOffset(nextOffset: number) {
    setSavingHijriOffset(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/app-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json', ...headers },
        body: JSON.stringify({ hijriOffset: nextOffset }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر حفظ ضبط التاريخ الهجري.');
        return;
      }
      setHijriOffset(nextOffset);
      try {
        localStorage.removeItem('zad_prayer_cache_v1');
      } catch {
        // Ignore storage error
      }
      await loadCalendarSettings();
      onNotifyToast('تم تحديث ضبط التاريخ الهجري لجميع المستخدمين.');
    } catch {
      onNotifyToast('تعذر الاتصال بالخادم لحفظ ضبط التاريخ.');
    } finally {
      setSavingHijriOffset(false);
    }
  }

  function openNewEditor() {
    setEditingId(null);
    setPostTitle('');
    setPostBody('');
    setPostCategory('أدعية');
    setPostReference('');
    setPostPublished(true);
    setNotifyUsersOnSave(true);
    setShowEditor(true);
  }

  function openEditEditor(post: Post) {
    setEditingId(post.id);
    setPostTitle(post.title);
    setPostBody(post.body);
    setPostCategory(
      (CONTENT_CATEGORIES.includes(post.category as ContentCategory)
        ? post.category
        : 'أدعية') as ContentCategory
    );
    setPostReference(post.reference ?? '');
    setPostPublished(post.is_published !== false);
    setNotifyUsersOnSave(false);
    setShowEditor(true);
  }

  async function handleSubmitPost(e: React.FormEvent) {
    e.preventDefault();
    if (!postTitle.trim() || !postBody.trim()) return;
    setSavingPost(true);
    const shouldNotify = postPublished && notifyUsersOnSave;
    const ok = await onSavePost(
      {
        title: postTitle.trim(),
        body: postBody.trim(),
        category: postCategory,
        reference: postReference.trim(),
        is_published: postPublished,
        notifyUsers: shouldNotify,
      },
      editingId
    );
    setSavingPost(false);
    if (ok) {
      setShowEditor(false);
      setEditingId(null);
      setPostTitle('');
      setPostBody('');
      setPostReference('');
      if (shouldNotify) {
        void loadPushOverview();
      }
    }
  }

  async function handleSubmitNotice(e: React.FormEvent) {
    e.preventDefault();
    if (!noticeTitle.trim() || !noticeBody.trim()) return;
    setSendingNotice(true);
    const ok = await onPublishNotice(
      noticeTitle.trim(),
      noticeBody.trim(),
      alsoSendPushNotice
    );
    setSendingNotice(false);
    if (ok) {
      setNoticeTitle('');
      setNoticeBody('');
      if (alsoSendPushNotice) {
        void loadPushOverview();
      }
    }
  }

  async function handleSendInstantPush(e: React.FormEvent) {
    e.preventDefault();
    if (!pushTitle.trim() || !pushBody.trim()) return;
    if (scheduleEnabled && !scheduledFor.trim()) {
      onNotifyToast('يرجى تحديد تاريخ ووقت جدولة الإشعار.');
      return;
    }
    setSendingPush(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/push/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          title: pushTitle.trim(),
          body: pushBody.trim(),
          url: pushUrl.trim() || '/',
          imageUrl: pushImageUrl.trim() || null,
          alsoSaveInAppNotice: alsoSaveInApp,
          ...(scheduleEnabled
            ? {
                scheduledFor: scheduledFor.trim(),
                timezone: scheduleTimezone,
              }
            : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        scheduled?: boolean;
        sentCount?: number;
        failedCount?: number;
        totalSubscribers?: number;
        noticeWarning?: string | null;
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر إرسال الإشعار.');
        return;
      }

      if (data.scheduled) {
        onNotifyToast('تمت جدولة الإشعار بنجاح وسيُرسل في الموعد المحدد.');
        setPushTitle('');
        setPushBody('');
        setPushImageUrl('');
        setScheduleEnabled(false);
        setScheduledFor('');
        await Promise.all([loadPushOverview(), onRefreshContent()]);
        return;
      }

      if (data.noticeWarning) {
        onNotifyToast(
          `تم إرسال التنبيه (${data.sentCount ?? 0} من ${
            data.totalSubscribers ?? 0
          })، لكن تعذر حفظه في التطبيق: ${data.noticeWarning}`
        );
      } else {
        onNotifyToast(
          `تم الإرسال: نجح ${data.sentCount ?? 0} من أصل ${
            data.totalSubscribers ?? 0
          } جهاز مشترك.`
        );
      }
      setPushTitle('');
      setPushBody('');
      setPushImageUrl('');
      await Promise.all([loadPushOverview(), onRefreshContent()]);
    } catch {
      onNotifyToast('حدث خطأ أثناء إرسال الإشعار الفوري.');
    } finally {
      setSendingPush(false);
    }
  }

  async function handleSendTestPush() {
    setSendingTestPush(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/admin/push/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({
          title: pushTitle.trim() || 'إشعار تجريبي — زاد المسلم',
          body:
            pushBody.trim() ||
            'تجربة ناجحة لوصول إشعارات Web Push إلى جهازك حتى عند إغلاق التطبيق.',
          url: pushUrl.trim() || '/?tab=notifications',
          imageUrl: pushImageUrl.trim() || null,
          endpoint: currentPushEndpoint || undefined,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        sentCount?: number;
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر إرسال الإشعار التجريبي.');
        return;
      }
      onNotifyToast(
        data.sentCount && data.sentCount > 0
          ? 'تم إرسال الإشعار التجريبي إلى جهازك بنجاح.'
          : 'لم يصل الإشعار التجريبي؛ تأكد من تفعيل الإشعارات على جهازك.'
      );
      await loadPushOverview();
    } catch {
      onNotifyToast('حدث خطأ أثناء إرسال الإشعار التجريبي.');
    } finally {
      setSendingTestPush(false);
    }
  }

  async function handleCancelScheduled(id: string) {
    setCancellingScheduledId(id);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(
        `/api/admin/push/scheduled/${encodeURIComponent(id)}`,
        {
          method: 'DELETE',
          credentials: 'same-origin',
          headers,
        }
      );
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر إلغاء الإشعار المجدول.');
        return;
      }
      onNotifyToast('تم إلغاء الإشعار المجدول.');
      await loadPushOverview();
    } catch {
      onNotifyToast('حدث خطأ أثناء إلغاء الإشعار المجدول.');
    } finally {
      setCancellingScheduledId(null);
    }
  }

  function updateReminderField(
    id: string,
    patch: Partial<DailyReminder>
  ): void {
    setReminders((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  }

  async function handleSaveReminder(reminder: DailyReminder) {
    setSavingReminderId(reminder.id);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(
        `/api/admin/reminders/${encodeURIComponent(reminder.id)}`,
        {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({
            title: reminder.title,
            message: reminder.message,
            send_time: reminder.send_time,
            timezone: reminder.timezone,
            is_enabled: reminder.is_enabled,
            target_url: reminder.target_url,
          }),
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        reminder?: DailyReminder;
        error?: string;
      };
      if (!res.ok || !data.reminder) {
        onNotifyToast(data.error || 'تعذر حفظ إعدادات التذكير.');
        return;
      }
      updateReminderField(reminder.id, data.reminder);
      onNotifyToast(`تم حفظ تذكير «${reminder.reminder_type}» بنجاح.`);
    } catch {
      onNotifyToast('حدث خطأ أثناء حفظ التذكير.');
    } finally {
      setSavingReminderId(null);
    }
  }

  async function handleTestReminder(reminder: DailyReminder) {
    setTestingReminderId(reminder.id);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch(
        `/api/admin/reminders/${encodeURIComponent(reminder.id)}/test`,
        {
          method: 'POST',
          headers,
        }
      );
      const data = (await res.json().catch(() => ({}))) as {
        sentCount?: number;
        totalSubscribers?: number;
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر إرسال التذكير الآن.');
        return;
      }
      onNotifyToast(
        `تم إرسال «${reminder.reminder_type}» إلى ${data.sentCount ?? 0} من ${
          data.totalSubscribers ?? 0
        } جهاز.`
      );
      await loadPushOverview();
    } catch {
      onNotifyToast('حدث خطأ أثناء الإرسال التجريبي.');
    } finally {
      setTestingReminderId(null);
    }
  }

  async function handleRunDueCronNow() {
    setRunningCron(true);
    try {
      const headers = await getAdminHeaders();
      const res = await fetch('/api/cron/daily-reminders', {
        method: 'POST',
        headers,
      });
      const data = (await res.json().catch(() => ({}))) as {
        dispatched?: Array<{ type: string; sentCount: number }>;
        error?: string;
      };
      if (!res.ok) {
        onNotifyToast(data.error || 'تعذر تشغيل فحص التذكيرات المستحقة.');
        return;
      }
      const count = data.dispatched?.length ?? 0;
      onNotifyToast(
        count > 0
          ? `تم إرسال ${count} تذكير مستحق الآن.`
          : 'لا توجد تذكيرات مستحقة لم تُرسل اليوم بعد.'
      );
      await loadPushOverview();
    } catch {
      onNotifyToast('حدث خطأ أثناء تشغيل فحص التذكيرات.');
    } finally {
      setRunningCron(false);
    }
  }

  async function handleConfirmDelete() {
    if (!confirmDelete) return;
    setDeleting(true);
    if (confirmDelete.type === 'post') {
      await onDeletePost(confirmDelete.id);
    } else {
      await onDeleteNotice(confirmDelete.id);
    }
    setDeleting(false);
    setConfirmDelete(null);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 p-4 rounded-[16px] border border-[#4c432d] bg-[#1b1811] text-[#e0c892]">
        <div className="w-10 h-10 rounded-[12px] bg-[#2a2315] border border-[#594b2d] grid place-items-center shrink-0">
          <ShieldCheck size={20} className="text-[#c9ad72]" />
        </div>
        <div className="min-w-0">
          <b className="block text-[13px] font-bold">لوحة إدارة زاد المسلم</b>
          <small className="block text-[11px] text-[#b8aa86] mt-0.5">
            {isDemoMode
              ? 'معاينة محلية للوحة الإدارة.'
              : 'تم التحقق من صلاحية الإدارة عبر الخادم بنجاح.'}
          </small>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {publishedCount}
          </span>
          <small className="text-[10px] text-[#55c69a]">منشور منشور</small>
        </div>
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {activeSubscribersCount}
          </span>
          <small className="text-[10px] text-[#c9ad72]">جهاز مشترك</small>
        </div>
        <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
          <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
            {pushLogs.length}
          </span>
          <small className="text-[10px] text-[#93a098]">حملة إشعار</small>
        </div>
      </div>

      {/* تبويبات لوحة الإدارة (4 أقسام متجاوبة على شبكة 2×2) */}
      <div className="grid grid-cols-2 gap-1.5 p-1.5 rounded-[16px] bg-[#0a0f0d] border border-[#202c26]">
        <button
          type="button"
          onClick={() => setAdminTab('posts')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'posts'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <span>إدارة المحتوى</span>
        </button>

        <button
          type="button"
          onClick={() => setAdminTab('push')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'push'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <BellRing size={14} />
          <span>إشعارات فورية</span>
        </button>

        <button
          type="button"
          onClick={() => setAdminTab('reminders')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'reminders'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <Clock size={14} />
          <span>التذكير اليومي</span>
        </button>

        <button
          type="button"
          onClick={() => setAdminTab('notices')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'notices'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <Bell size={14} />
          <span>إشعارات التطبيق</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdminTab('users');
            void loadRegisteredUsers();
          }}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'users'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <Users size={14} />
          <span>المسجلين في المنصة ({registeredUsers.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setAdminTab('quiz')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'quiz'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <HelpCircle size={14} />
          <span>بنك اختبر دينك</span>
        </button>

        <button
          type="button"
          onClick={() => {
            setAdminTab('guests');
            void loadGuests();
          }}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'guests'
              ? 'bg-[#1b3b2d] text-[#a7e6c4]'
              : 'text-[#93a098] hover:text-[#f1f2ec]'
          }`}
        >
          <UserRound size={14} />
          <span>الزوار ({guestsTotalCount})</span>
        </button>

        <button
          type="button"
          onClick={() => setAdminTab('calendar')}
          className={`min-h-[42px] rounded-[11px] text-[12px] font-semibold flex items-center justify-center gap-1.5 transition-colors ${
            adminTab === 'calendar'
              ? 'bg-[#2a2315] border border-[#c9ad72]/70 text-[#f0d89d]'
              : 'text-[#c9ad72]/85 hover:text-[#f0d89d]'
          }`}
        >
          <CalendarDays size={14} />
          <span>التاريخ الهجري ({hijriOffset > 0 ? `+${hijriOffset}` : hijriOffset})</span>
        </button>
      </div>

      {adminTab === 'guests' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                الزوار (Guest Mode)
              </h3>
              <p className="text-[11px] text-[#9eb0a5] mt-0.5">
                سجل حقيقي للزوار المحفوظين في قاعدة البيانات مع نقاطهم وأوقات نشاطهم.
              </p>
            </div>
            <button
              type="button"
              disabled={guestsLoading}
              onClick={() => void loadGuests()}
              className="min-h-[38px] px-3 rounded-[11px] border border-[#2d5843] bg-[#14281f] text-[#a5e1bd] text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
            >
              {guestsLoading ? (
                <LoaderCircle size={13} className="animate-spin" />
              ) : (
                <RefreshCw size={13} />
              )}
              <span>تحديث</span>
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
              <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
                {guestsTotalCount}
              </span>
              <small className="text-[10px] text-[#93a098]">إجمالي الزوار</small>
            </div>
            <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
              <span className="block text-[18px] font-bold text-[#55c69a] tabular-nums">
                {guestsActiveCount}
              </span>
              <small className="text-[10px] text-[#93a098]">نشط (7 أيام)</small>
            </div>
            <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
              <span className="block text-[18px] font-bold text-[#c9ad72] tabular-nums">
                {guestsConvertedCount}
              </span>
              <small className="text-[10px] text-[#93a098]">تحوّلوا لأعضاء</small>
            </div>
          </div>

          {guestsError && (
            <div className="rounded-[14px] border border-[#5f2b2f] bg-[#2a1517] px-3.5 py-3 text-[11px] leading-[1.8] text-[#f0a5a5]">
              {guestsError}
            </div>
          )}

          {guestsSource === 'server-store' && (
            <div className="rounded-[14px] border border-[#443a21] bg-[#1d1a11] px-3.5 py-2.5 text-[11px] text-[#e0c892]">
              يتم العرض حالياً من مخزن الخادم المحلي لعدم توفر متغيرات Supabase في بيئة التشغيل الحالية.
            </div>
          )}

          {guestsLoading && guests.length === 0 ? (
            <div className="py-10 flex items-center justify-center gap-2 text-[12px] text-[#93a098]">
              <LoaderCircle size={18} className="animate-spin text-[#55c69a]" />
              <span>جارٍ تحميل سجل الزوار...</span>
            </div>
          ) : guests.length === 0 ? (
            <div className="rounded-[16px] border border-[#202c26] bg-[#101613] p-6 text-center text-[12px] text-[#93a098]">
              لا يوجد زوار مسجلون بعد.
            </div>
          ) : (
            <div className="space-y-2.5">
              {guests.map((g) => {
                const country = getCountryByCode(g.countryCode);
                const firstFmt = g.firstSeenAt
                  ? new Date(g.firstSeenAt).toLocaleString('ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : '—';
                const lastFmt = g.lastSeenAt
                  ? new Date(g.lastSeenAt).toLocaleString('ar-EG', {
                      dateStyle: 'short',
                      timeStyle: 'short',
                    })
                  : '—';
                return (
                  <div
                    key={g.guestId}
                    className="rounded-[16px] border border-[#202c26] bg-[#101613] p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <b className="text-[12px] font-bold text-[#f1f2ec]">
                            {g.displayName || 'زائر'}
                          </b>
                          {g.convertedUserId ? (
                            <span className="text-[10px] font-semibold text-[#c9ad72]">
                              تم التحويل لعضو
                            </span>
                          ) : g.isActive ? (
                            <span className="text-[10px] font-semibold text-[#55c69a]">
                              نشط
                            </span>
                          ) : (
                            <span className="text-[10px] text-[#809086]">
                              غير نشط
                            </span>
                          )}
                        </div>
                        <p
                          dir="ltr"
                          className="text-[10px] text-[#7e9185] font-mono break-all mt-0.5 text-right"
                        >
                          {g.guestId}
                        </p>
                      </div>
                      <div className="text-left shrink-0">
                        <span className="block text-[15px] font-bold text-[#e0c892] tabular-nums">
                          {g.points}
                        </span>
                        <small className="text-[9px] text-[#93a098]">نقطة</small>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1.5 border-t border-[#1b2620] text-[10px] text-[#a7b5ac]">
                      <div>
                        <span className="text-[#78897f] block">أول دخول</span>
                        <span className="tabular-nums">{firstFmt}</span>
                      </div>
                      <div>
                        <span className="text-[#78897f] block">آخر نشاط</span>
                        <span className="tabular-nums">{lastFmt}</span>
                      </div>
                      {(country || g.countryCode) && (
                        <div>
                          <span className="text-[#78897f] block">الدولة</span>
                          <span>
                            {country ? `${country.flag} ${country.nameAr}` : g.countryCode}
                          </span>
                        </div>
                      )}
                      {g.timezone && (
                        <div className="min-w-0">
                          <span className="text-[#78897f] block">المنطقة الزمنية</span>
                          <span dir="ltr" className="block truncate text-right">
                            {g.timezone}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {adminTab === 'users' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                المسجلين في المنصة وفحص Supabase
              </h3>
              <p className="text-[11px] text-[#9eb0a5] mt-0.5">
                بيانات حقيقية متزامنة مباشرة مع قاعدة البيانات بدون أي بيانات وهمية.
              </p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              {usersSource === 'supabase' && (
                <button
                  type="button"
                  disabled={backfillingUsers || usersLoading}
                  onClick={() => void handleRunSupabaseBackfill()}
                  className="min-h-[38px] px-3 rounded-[11px] border border-[#3d6a53] bg-[#183327] text-[#b4ebd0] text-[11px] font-semibold flex items-center gap-1.5"
                >
                  {backfillingUsers ? (
                    <LoaderCircle size={13} className="animate-spin" />
                  ) : (
                    <Database size={13} />
                  )}
                  <span>مزامنة 21 جدول</span>
                </button>
              )}
              <button
                type="button"
                disabled={usersLoading}
                onClick={() => void loadRegisteredUsers()}
                className="min-h-[38px] px-3 rounded-[11px] border border-[#2d5843] bg-[#14281f] text-[#a5e1bd] text-[11px] font-semibold flex items-center gap-1.5 shrink-0"
              >
                <RefreshCw
                  size={13}
                  className={usersLoading ? 'animate-spin' : ''}
                />
                <span>تحديث</span>
              </button>
            </div>
          </div>

          {usersError && (
            <div className="rounded-[14px] border border-[#5e2a2f] bg-[#1e1012] p-3.5 text-[12px] text-[#f09b9b] flex items-start gap-2">
              <XCircle size={16} className="shrink-0 mt-0.5" />
              <span>{usersError}</span>
            </div>
          )}

          {usersDiagnostics && (
            <div className="rounded-[18px] border border-[#24342b] bg-[#0e1512] p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Database
                    size={16}
                    className={
                      usersSource === 'supabase' && usersDiagnostics.authConnected
                        ? 'text-[#55c69a]'
                        : 'text-[#c9ad72]'
                    }
                  />
                  <b className="text-[12px] text-[#f1f2ec]">
                    حالة اتصال Supabase والمشروع
                  </b>
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    usersSource === 'supabase' && usersDiagnostics.authConnected
                      ? 'border-[#336b4d] bg-[#13291e] text-[#83d2a7]'
                      : 'border-[#5c4923] bg-[#211a0e] text-[#f0d89d]'
                  }`}
                >
                  {usersSource === 'supabase' && usersDiagnostics.authConnected
                    ? 'متصل بـ Supabase'
                    : 'غير مكتمل الربط في هذه البيئة'}
                </span>
              </div>

              <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                <div className="rounded-[10px] border border-[#1d2922] bg-[#090e0c] p-2">
                  <span className="block text-[#8c9b92]">URL</span>
                  <b
                    className={
                      usersDiagnostics.supabaseUrlConfigured
                        ? 'text-[#55c69a]'
                        : 'text-[#e08989]'
                    }
                  >
                    {usersDiagnostics.supabaseUrlConfigured ? 'مضبوط' : 'غير مضبوط'}
                  </b>
                </div>
                <div className="rounded-[10px] border border-[#1d2922] bg-[#090e0c] p-2">
                  <span className="block text-[#8c9b92]">Anon Key</span>
                  <b
                    className={
                      usersDiagnostics.supabaseAnonKeyConfigured
                        ? 'text-[#55c69a]'
                        : 'text-[#e08989]'
                    }
                  >
                    {usersDiagnostics.supabaseAnonKeyConfigured
                      ? 'مضبوط'
                      : 'غير مضبوط'}
                  </b>
                </div>
                <div className="rounded-[10px] border border-[#1d2922] bg-[#090e0c] p-2">
                  <span className="block text-[#8c9b92]">Service Key</span>
                  <b
                    className={
                      usersDiagnostics.supabaseServiceRoleConfigured
                        ? 'text-[#55c69a]'
                        : 'text-[#e08989]'
                    }
                  >
                    {usersDiagnostics.supabaseServiceRoleConfigured
                      ? 'مضبوط'
                      : 'غير مضبوط'}
                  </b>
                </div>
              </div>

              {usersDiagnostics.supabaseHost && (
                <p
                  dir="ltr"
                  className="text-[10px] text-[#9eb0a5] text-left font-mono truncate"
                >
                  Host: {usersDiagnostics.supabaseHost}
                </p>
              )}

              {usersDiagnostics.authError && (
                <p className="text-[11px] text-[#e8b878] leading-[1.6]">
                  ملاحظة فحص الاتصال: {usersDiagnostics.authError}
                </p>
              )}

              <div className="grid grid-cols-3 gap-1.5">
                {Object.entries(usersDiagnostics.tables).map(([tbl, info]) => (
                  <div
                    key={tbl}
                    className="rounded-[10px] border border-[#1b2721] bg-[#090d0b] px-2 py-1.5 text-[10px]"
                  >
                    <span className="block font-mono text-[#a6b6ac] truncate">
                      {tbl}
                    </span>
                    <div className="flex items-center justify-between mt-0.5">
                      <span
                        className={
                          info.ok ? 'text-[#55c69a] font-bold' : 'text-[#e08989]'
                        }
                      >
                        {info.ok ? 'سليم' : 'تعذر'}
                      </span>
                      <span className="text-[#f1f2ec] font-bold tabular-nums">
                        {info.count}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
              <span className="block text-[18px] font-bold text-[#f1f2ec] tabular-nums">
                {registeredUsers.length}
              </span>
              <small className="text-[10px] text-[#55c69a]">إجمالي المسجلين</small>
            </div>
            <div className="rounded-[14px] border border-[#202c26] bg-[#101613] p-3 text-center">
              <span className="block text-[18px] font-bold text-[#f0d89d] tabular-nums">
                {registeredUsers
                  .reduce((acc, u) => acc + (u.points || 0), 0)
                  .toLocaleString('ar-EG')}
              </span>
              <small className="text-[10px] text-[#c9ad72]">مجموع النقاط</small>
            </div>
          </div>

          <div className="relative">
            <Search
              size={15}
              className="absolute right-3.5 top-1/2 -translate-y-1/2 text-[#738379]"
            />
            <input
              type="search"
              value={usersSearch}
              onChange={(e) => setUsersSearch(e.target.value)}
              placeholder="ابحث بالاسم أو رقم الهاتف أو البريد أو كود الدعوة..."
              className="w-full min-h-[42px] bg-[#0a0f0d] border border-[#223029] rounded-[12px] pr-9 pl-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
            />
          </div>

          {usersLoading && registeredUsers.length === 0 ? (
            <div className="rounded-[18px] border border-[#202c26] bg-[#101613] p-8 flex items-center justify-center gap-2 text-[12px] text-[#93a098]">
              <LoaderCircle size={16} className="animate-spin text-[#55c69a]" />
              <span>جاري جلب بيانات المسجلين الحقيقيين...</span>
            </div>
          ) : filteredRegisteredUsers.length === 0 ? (
            <div className="rounded-[18px] border border-[#202c26] bg-[#101613] p-6 text-center space-y-1.5">
              <Users size={26} className="mx-auto text-[#66776d]" />
              <b className="block text-[13px] text-[#e5ece7]">
                {registeredUsers.length === 0
                  ? 'لا يوجد مسجلون بعد في قاعدة البيانات الحالية'
                  : 'لا توجد نتائج مطابقة للبحث'}
              </b>
              <p className="text-[11px] text-[#8d9c93] leading-[1.7]">
                {usersSource === 'not-configured'
                  ? 'عند تشغيل الموقع مع متغيرات Supabase على Vercel، ستظهر هنا كل الحسابات المسجلة فورياً مع نقاطها وصورها.'
                  : 'أي عضو يسجل حساباً جديداً سيظهر هنا مباشرة بكامل بياناته الحقيقية.'}
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredRegisteredUsers.map((u) => (
                <article
                  key={u.id}
                  className="rounded-[18px] border border-[#223029] bg-[#101613] p-3.5 space-y-3"
                >
                  <div className="flex items-start gap-3">
                    <div className="w-12 h-12 rounded-[15px] bg-[#183327] border border-[#2f5b47] text-[#55c69a] grid place-items-center overflow-hidden shrink-0">
                      {u.avatarUrl ? (
                        <img
                          src={u.avatarUrl}
                          alt={u.fullName}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <UserRound size={22} />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <b className="text-[13px] font-bold text-[#f1f2ec] truncate">
                          {u.fullName}
                        </b>
                        <span
                          className={`px-2 py-0.5 rounded-[7px] text-[10px] font-bold shrink-0 ${
                            u.role === 'admin'
                              ? 'bg-[#2a2315] text-[#f0d89d] border border-[#5a4b29]'
                              : 'bg-[#14291f] text-[#83d2a7] border border-[#2a543f]'
                          }`}
                        >
                          {u.role === 'admin' ? 'أدمن' : 'عضو'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1 text-[11px] text-[#9eb0a5]">
                        {u.phone && (
                          <span dir="ltr" className="inline-flex items-center gap-1">
                            <Phone size={11} className="text-[#55c69a]" />
                            <span>{u.phone}</span>
                          </span>
                        )}
                        {u.email && (
                          <span dir="ltr" className="inline-flex items-center gap-1 truncate">
                            <Mail size={11} className="text-[#c9ad72]" />
                            <span>{u.email}</span>
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 text-[10px]">
                    <div className="rounded-[10px] border border-[#1d2922] bg-[#0a0f0d] px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[#c9ad72]">
                        <Award size={11} />
                        <span>النقاط</span>
                      </span>
                      <b className="block text-[12px] text-[#f0d89d] tabular-nums mt-0.5">
                        {u.points.toLocaleString('ar-EG')}
                      </b>
                      <small className="text-[9px] text-[#7f9086] truncate block">
                        {u.badgeTitle}
                      </small>
                    </div>

                    <div className="rounded-[10px] border border-[#1d2922] bg-[#0a0f0d] px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[#55c69a]">
                        <HelpCircle size={11} />
                        <span>اختبر دينك</span>
                      </span>
                      <b className="block text-[12px] text-[#f1f2ec] tabular-nums mt-0.5">
                        اليوم: {u.quizTodayAnswered}/25
                      </b>
                      <small className="text-[9px] text-[#7f9086] block">
                        إجمالي: {u.quizTotalCorrect}/{u.quizTotalAnswered}
                      </small>
                    </div>

                    <div className="rounded-[10px] border border-[#1d2922] bg-[#0a0f0d] px-2.5 py-2">
                      <span className="flex items-center gap-1 text-[#e09d55]">
                        <Flame size={11} />
                        <span>التفاعل</span>
                      </span>
                      <b className="block text-[12px] text-[#f1f2ec] tabular-nums mt-0.5">
                        سلسلة {u.streakDays}
                      </b>
                      <small className="text-[9px] text-[#7f9086] block">
                        دعوات: {u.referralsCount} · إشعارات: {u.pushSubscriptionsCount}
                      </small>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#1b2721] text-[10px] text-[#839188]">
                    <span>
                      التسجيل:{' '}
                      {new Date(u.createdAt).toLocaleDateString('ar-EG', {
                        year: 'numeric',
                        month: 'short',
                        day: 'numeric',
                      })}
                    </span>
                    {u.lastSignInAt && (
                      <span>
                        آخر دخول:{' '}
                        {new Date(u.lastSignInAt).toLocaleDateString('ar-EG', {
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    )}
                    {u.referralCode && (
                      <span dir="ltr" className="font-mono text-[#c9ad72]">
                        {u.referralCode}
                      </span>
                    )}
                  </div>

                  {u.lastAchievementLabel && (
                    <p className="text-[10px] text-[#9eb8a9] bg-[#0b130f] border border-[#1d2d25] rounded-[9px] px-2.5 py-1.5">
                      آخر إنجاز: {u.lastAchievementLabel}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </div>
      )}

      {adminTab === 'quiz' && (
        <AdminQuizManager
          getAdminHeaders={getAdminHeaders}
          onNotifyToast={onNotifyToast}
        />
      )}

      {adminTab === 'posts' && (
        <div className="space-y-4">
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={openNewEditor}
              className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.28)]"
            >
              <Plus size={18} />
              <span>إضافة دعاء أو ذكر أو محتوى جديد</span>
            </button>

            {!isDemoMode && (
              <div className="rounded-[16px] border border-[#2a4a39] bg-[#0e1a14] p-3.5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <b className="block text-[13px] font-bold text-[#f1f2ec]">
                      نقل المحتوى إلى قاعدة البيانات (Supabase)
                    </b>
                    <p className="text-[11px] text-[#9eb2a6] mt-0.5 leading-[1.6]">
                      نقل آمن غير مكرّر لـ {posts.length} منشوراً عبر{' '}
                      <span dir="ltr" className="font-mono text-[#a7e6c4]">
                        POST /api/admin/posts/seed
                      </span>{' '}
                      دون المساس بـ server-store أو البيانات الأخرى.
                    </p>
                  </div>
                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                      hasDatabasePosts && samplePostsCount === 0
                        ? 'border-[#336b4d] bg-[#13291e] text-[#83d2a7]'
                        : 'border-[#5c4923] bg-[#211a0e] text-[#f0d89d]'
                    }`}
                  >
                    {hasDatabasePosts && samplePostsCount === 0
                      ? 'محفوظ في Supabase'
                      : 'بانتظار النقل'}
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-[10px] border border-[#1d2b24] bg-[#090e0c] p-2">
                    <span className="block text-[14px] font-bold text-[#f1f2ec] tabular-nums">
                      {posts.length}
                    </span>
                    <small className="text-[10px] text-[#93a098]">المعروض حالياً</small>
                  </div>
                  <div className="rounded-[10px] border border-[#1d2b24] bg-[#090e0c] p-2">
                    <span className="block text-[14px] font-bold text-[#55c69a] tabular-nums">
                      {dbPostsCount}
                    </span>
                    <small className="text-[10px] text-[#88b99e]">في Supabase</small>
                  </div>
                  <div className="rounded-[10px] border border-[#1d2b24] bg-[#090e0c] p-2">
                    <span className="block text-[14px] font-bold text-[#f0d89d] tabular-nums">
                      {samplePostsCount}
                    </span>
                    <small className="text-[10px] text-[#c9ad72]">تجريبي (Sample)</small>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={seeding}
                  onClick={async () => {
                    setSeeding(true);
                    try {
                      const res = await onSeedInitialPosts();
                      setSeedResult(res);
                    } finally {
                      setSeeding(false);
                    }
                  }}
                  className={`w-full min-h-[46px] rounded-[12px] border text-[12px] font-bold flex items-center justify-center gap-2 transition-colors ${
                    !hasDatabasePosts || samplePostsCount > 0
                      ? 'border-[#4a8567] bg-gradient-to-l from-[#1c4b36] to-[#28684c] text-[#e6faef]'
                      : 'border-[#325e49] bg-[#11231b] text-[#9be0bc]'
                  } disabled:opacity-60`}
                >
                  {seeding ? (
                    <LoaderCircle size={16} className="animate-spin" />
                  ) : (
                    <Database size={16} />
                  )}
                  <span>
                    {seeding
                      ? 'جاري نقل المحتوى إلى public.posts...'
                      : !hasDatabasePosts || samplePostsCount > 0
                      ? 'نقل المحتوى المبدئي إلى قاعدة البيانات الآن'
                      : 'مزامنة / التحقق من المحتوى في public.posts'}
                  </span>
                </button>

                {seedResult && (
                  <div
                    className={`rounded-[12px] border p-3 space-y-2.5 ${
                      seedResult.ok && seedResult.source === 'supabase'
                        ? 'border-[#2f6348] bg-[#0d1c15]'
                        : 'border-[#6b3438] bg-[#1e1012]'
                    }`}
                  >
                    {seedResult.ok && seedResult.source === 'supabase' ? (
                      <>
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="font-bold text-[#83d2a7] flex items-center gap-1.5">
                            <CheckCircle2 size={14} />
                            <span>نتيجة النقل الفعلية من قاعدة البيانات</span>
                          </span>
                          <span dir="ltr" className="font-mono text-[#9be0bc]">
                            source: {seedResult.source}
                          </span>
                        </div>
                        <div className="grid grid-cols-3 gap-2 text-center">
                          <div className="rounded-[9px] border border-[#214231] bg-[#08120d] p-2">
                            <span className="block text-[15px] font-bold text-[#55c69a] tabular-nums">
                              {seedResult.inserted}
                            </span>
                            <small dir="ltr" className="block text-[10px] text-[#93a098] font-mono">
                              inserted
                            </small>
                          </div>
                          <div className="rounded-[9px] border border-[#214231] bg-[#08120d] p-2">
                            <span className="block text-[15px] font-bold text-[#c9ad72] tabular-nums">
                              {seedResult.skippedExisting}
                            </span>
                            <small dir="ltr" className="block text-[10px] text-[#93a098] font-mono">
                              skippedExisting
                            </small>
                          </div>
                          <div className="rounded-[9px] border border-[#214231] bg-[#08120d] p-2">
                            <span className="block text-[15px] font-bold text-[#f1f2ec] tabular-nums">
                              {seedResult.totalInDatabase}
                            </span>
                            <small dir="ltr" className="block text-[10px] text-[#93a098] font-mono">
                              totalInDatabase
                            </small>
                          </div>
                        </div>
                        <p className="text-[11px] text-[#a7e6c4]">
                          {seedResult.totalInDatabase >= 326
                            ? `تم التأكد: جدول public.posts يحتوي الآن على ${seedResult.totalInDatabase} منشوراً (≥ 326).`
                            : `الإجمالي الحالي في public.posts هو ${seedResult.totalInDatabase} منشوراً.`}
                        </p>
                      </>
                    ) : (
                      <div className="text-[11px] text-[#f0a5a5] flex items-start gap-2">
                        <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                        <span>
                          {seedResult.error ||
                            'لم يتم الحفظ في Supabase لأن الخادم استخدم server-store مؤقتاً.'}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {showEditor && (
            <form
              onSubmit={handleSubmitPost}
              className="rounded-[18px] border border-[#283830] bg-[#101613] p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                  {editingId ? 'تعديل المنشور' : 'إنشاء منشور جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="text-[11px] text-[#93a098] hover:text-[#f1f2ec] px-2 py-1"
                >
                  إغلاق
                </button>
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1.5">عنوان المنشور</span>
                <input
                  required
                  value={postTitle}
                  onChange={(e) => setPostTitle(e.target.value)}
                  placeholder="مثال: أذكار الصباح أو قصة نبي الله موسى"
                  className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">القسم</span>
                  <CustomSelectSheet
                    ariaLabel="القسم"
                    value={postCategory}
                    options={CONTENT_CATEGORIES.map((c) => ({
                      value: c,
                      label: c,
                    }))}
                    onChange={(val) => setPostCategory(val as ContentCategory)}
                    title="اختيار القسم"
                    searchable={false}
                    triggerClassName="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec]"
                  />
                </div>

                <label className="block text-[11px] text-[#c9d1cb]">
                  <span className="block mb-1.5">المصدر / المرجع</span>
                  <input
                    value={postReference}
                    onChange={(e) => setPostReference(e.target.value)}
                    placeholder="مثال: صحيح مسلم"
                    className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                  />
                </label>
              </div>

              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="block mb-1.5">المحتوى</span>
                <textarea
                  required
                  rows={5}
                  value={postBody}
                  onChange={(e) => setPostBody(e.target.value)}
                  placeholder="اكتب الدعاء أو الذكر أو الآية أو الحديث أو القصة هنا..."
                  className="w-full bg-[#080d0b] border border-[#26342c] rounded-[12px] p-3 text-[13px] leading-[1.85] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <label className="flex items-center justify-between py-2.5 px-3 rounded-[12px] bg-[#0a0f0d] border border-[#1f2b24] cursor-pointer">
                <span className="text-[12px] text-[#d5ded6]">
                  نشر مباشر للأعضاء
                </span>
                <input
                  type="checkbox"
                  checked={postPublished}
                  onChange={(e) => setPostPublished(e.target.checked)}
                  className="w-4 h-4 accent-[#3ca77a]"
                />
              </label>

              {postPublished && (
                <label className="flex items-center justify-between py-2.5 px-3 rounded-[12px] bg-[#121f18] border border-[#2a4738] cursor-pointer">
                  <span className="text-[11px] text-[#a7e6c4]">
                    إرسال إشعار وتنبيه للجميع بهذا التحديث (التطبيق + الأجهزة)
                  </span>
                  <input
                    type="checkbox"
                    checked={notifyUsersOnSave}
                    onChange={(e) => setNotifyUsersOnSave(e.target.checked)}
                    className="w-4 h-4 accent-[#3ca77a]"
                  />
                </label>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="submit"
                  disabled={savingPost}
                  className="min-h-[46px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                >
                  {savingPost ? (
                    <LoaderCircle size={15} className="animate-spin" />
                  ) : (
                    <CheckCircle2 size={15} />
                  )}
                  <span>{postPublished ? 'حفظ ونشر' : 'حفظ كمسودة'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowEditor(false)}
                  className="min-h-[46px] rounded-[12px] border border-[#24322b] bg-[#141c18] text-[#b9c6bd] text-[12px] font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </form>
          )}

          <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
            {CATEGORIES.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setFilterCategory(c)}
                className={`min-h-[38px] px-3 rounded-full text-[11px] whitespace-nowrap border transition-colors ${
                  filterCategory === c
                    ? 'bg-[#1b3c2d] border-[#32664b] text-[#a5e1bd]'
                    : 'bg-[#101613] border-[#202c26] text-[#93a098]'
                }`}
              >
                {c}
              </button>
            ))}
          </div>

          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] divide-y divide-[#1c2621]">
            {filteredPosts.map((post) => (
              <div
                key={post.id}
                className="flex items-center justify-between gap-2 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] mb-1">
                    <span className="text-[#55c69a]">{post.category}</span>
                    <span className="text-[#55645c]">·</span>
                    <span
                      className={
                        post.is_published !== false
                          ? 'text-[#93a098]'
                          : 'text-[#c9ad72]'
                      }
                    >
                      {post.is_published !== false ? 'منشور' : 'مسودة'}
                    </span>
                    {post.isSample && (
                      <>
                        <span className="text-[#55645c]">·</span>
                        <span className="text-[#c9ad72]">محتوى مبدئي</span>
                      </>
                    )}
                  </div>
                  <b className="block text-[12px] font-semibold text-[#f1f2ec] truncate">
                    {post.title}
                  </b>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  {!post.isSample && (
                    <>
                      <button
                        type="button"
                        onClick={() => onTogglePublish(post)}
                        title={
                          post.is_published !== false
                            ? 'تحويل إلى مسودة'
                            : 'نشر المنشور'
                        }
                        aria-label={
                          post.is_published !== false
                            ? 'إلغاء النشر'
                            : 'نشر المنشور'
                        }
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#223029] bg-[#131b17] text-[#c9ad72] grid place-items-center"
                      >
                        {post.is_published !== false ? (
                          <Eye size={15} />
                        ) : (
                          <EyeOff size={15} />
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => openEditEditor(post)}
                        aria-label="تعديل المنشور"
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#223029] bg-[#131b17] text-[#a5e1bd] grid place-items-center"
                      >
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setConfirmDelete({
                            type: 'post',
                            id: post.id,
                            label: post.title,
                          })
                        }
                        aria-label="حذف المنشور"
                        className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#3a2225] bg-[#1d1214] text-[#e07a7a] grid place-items-center"
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            ))}

            {filteredPosts.length === 0 && (
              <div className="p-8 text-center text-[12px] text-[#839188]">
                لا توجد منشورات في هذا القسم بعد.
              </div>
            )}
          </div>
        </div>
      )}

      {adminTab === 'push' && (
        <div className="space-y-4">
          <div className="rounded-[18px] border border-[#253e32] bg-gradient-to-b from-[#122019] to-[#0d1210] p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
                  <Users size={18} />
                </span>
                <div>
                  <b className="block text-[13px] text-[#f1f2ec]">
                    المشتركون في إشعارات الأجهزة
                  </b>
                  <small className="block text-[11px] text-[#9eb0a5] tabular-nums">
                    نشط الآن: {activeSubscribersCount} جهاز · إجمالي المسجلين:{' '}
                    {subscribersCount}
                  </small>
                </div>
              </div>

              <button
                type="button"
                onClick={() => void loadPushOverview()}
                aria-label="تحديث البيانات"
                className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#273830] bg-[#111915] text-[#9be0bc] grid place-items-center"
              >
                <RefreshCw
                  size={15}
                  className={pushLoading ? 'animate-spin' : ''}
                />
              </button>
            </div>

            {vapidConfigured === false && (
              <div className="rounded-[12px] border border-[#5a4623] bg-[#1e170c] p-3 text-[11px] text-[#e3c688] leading-[1.8] flex items-start gap-2">
                <AlertTriangle size={15} className="shrink-0 mt-0.5" />
                <span>
                  مفاتيح VAPID غير مضبوطة على الخادم بعد. أضف{' '}
                  <code dir="ltr">VAPID_PUBLIC_KEY</code> و{' '}
                  <code dir="ltr">VAPID_PRIVATE_KEY</code> في متغيرات البيئة
                  لتفعيل الإرسال الفعلي للأجهزة.
                </span>
              </div>
            )}

            {pushError && (
              <div className="rounded-[12px] border border-[#5a2f33] bg-[#201214] p-3 text-[11px] text-[#e8a3a3]">
                {pushError}
              </div>
            )}
          </div>

          <form
            onSubmit={handleSendInstantPush}
            className="rounded-[18px] border border-[#202c26] bg-[#101613] p-4 space-y-3.5"
          >
            <h3 className="text-[14px] font-bold text-[#f1f2ec] flex items-center gap-2">
              <Send size={16} className="text-[#55c69a]" />
              <span>إرسال إشعار Web Push فوري أو مجدول</span>
            </h3>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">عنوان الإشعار</span>
              <input
                required
                maxLength={160}
                value={pushTitle}
                onChange={(e) => setPushTitle(e.target.value)}
                placeholder="مثال: أذكار المساء — حصّن نفسك الآن"
                className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">نص الإشعار</span>
              <textarea
                required
                rows={3}
                maxLength={1000}
                value={pushBody}
                onChange={(e) => setPushBody(e.target.value)}
                placeholder="اكتب رسالة الإشعار التي ستظهر على شاشة هاتف المشترك..."
                className="w-full bg-[#080d0b] border border-[#26342c] rounded-[12px] p-3 text-[12px] leading-[1.8] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="flex items-center gap-1.5 mb-1.5">
                <ImageIcon size={13} className="text-[#55c69a]" />
                <span>صورة اختيارية للإشعار (رابط https:// أو مسار محلي)</span>
              </span>
              <input
                dir="ltr"
                value={pushImageUrl}
                onChange={(e) => setPushImageUrl(e.target.value)}
                placeholder="https://example.com/banner.jpg"
                className="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <div className="space-y-2">
              <label className="block text-[11px] text-[#c9d1cb]">
                <span className="flex items-center gap-1.5 mb-1.5">
                  <Link2 size={13} className="text-[#c9ad72]" />
                  <span>الرابط الذي يفتح عند الضغط على الإشعار</span>
                </span>
                <input
                  dir="ltr"
                  value={pushUrl}
                  onChange={(e) => setPushUrl(e.target.value)}
                  placeholder="/?tab=library&category=أذكار"
                  className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                />
              </label>

              <div className="flex flex-wrap gap-1.5">
                {QUICK_URL_OPTIONS.map((opt) => (
                  <button
                    key={opt.url}
                    type="button"
                    onClick={() => setPushUrl(opt.url)}
                    className={`px-2.5 py-1 rounded-[8px] border text-[10px] transition-colors ${
                      pushUrl === opt.url
                        ? 'border-[#3a7558] bg-[#163125] text-[#9de3be]'
                        : 'border-[#23312a] bg-[#0c120f] text-[#8d9b92]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-[12px] bg-[#0a0f0d] border border-[#1f2b24] p-3 space-y-2.5">
              <label className="flex items-center justify-between cursor-pointer">
                <span className="text-[11px] text-[#d5ded6] flex items-center gap-1.5">
                  <CalendarClock size={14} className="text-[#c9ad72]" />
                  <span>جدولة الإشعار لوقت محدد لاحقاً</span>
                </span>
                <input
                  type="checkbox"
                  checked={scheduleEnabled}
                  onChange={(e) => setScheduleEnabled(e.target.checked)}
                  className="w-4 h-4 accent-[#c9ad72]"
                />
              </label>

              {scheduleEnabled && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1">التاريخ والوقت</span>
                    <input
                      type="datetime-local"
                      required={scheduleEnabled}
                      dir="ltr"
                      value={scheduledFor}
                      onChange={(e) => setScheduledFor(e.target.value)}
                      className="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>

                  <div className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1">المنطقة الزمنية</span>
                    <CustomSelectSheet
                      ariaLabel="المنطقة الزمنية للجدولة"
                      value={scheduleTimezone}
                      options={TIMEZONE_OPTIONS.map((tz) => ({
                        value: tz.value,
                        label: tz.label,
                      }))}
                      onChange={setScheduleTimezone}
                      title="اختيار المنطقة الزمنية"
                      searchable={false}
                      triggerClassName="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-2.5 text-[11px] text-[#f1f2ec]"
                    />
                  </div>
                </div>
              )}
            </div>

            <label className="flex items-center justify-between py-2.5 px-3 rounded-[12px] bg-[#0a0f0d] border border-[#1f2b24] cursor-pointer">
              <span className="text-[11px] text-[#d5ded6]">
                حفظ نسخة أيضاً في تبويب الإشعارات داخل التطبيق
              </span>
              <input
                type="checkbox"
                checked={alsoSaveInApp}
                onChange={(e) => setAlsoSaveInApp(e.target.checked)}
                className="w-4 h-4 accent-[#3ca77a]"
              />
            </label>

            <div className="space-y-2">
              <button
                type="submit"
                disabled={sendingPush}
                className="w-full min-h-[48px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.28)] disabled:opacity-60"
              >
                {sendingPush ? (
                  <LoaderCircle size={16} className="animate-spin" />
                ) : scheduleEnabled ? (
                  <CalendarClock size={16} />
                ) : (
                  <BellRing size={16} />
                )}
                <span>
                  {scheduleEnabled
                    ? 'جدولة الإشعار للموعد المحدد'
                    : `إرسال إشعار فوري الآن (${activeSubscribersCount} جهاز)`}
                </span>
              </button>

              <button
                type="button"
                disabled={sendingTestPush}
                onClick={() => void handleSendTestPush()}
                className="w-full min-h-[42px] rounded-[12px] border border-[#2d4a3c] bg-[#111d17] text-[#9be0bc] text-[12px] font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
              >
                {sendingTestPush ? (
                  <LoaderCircle size={15} className="animate-spin" />
                ) : (
                  <Send size={14} />
                )}
                <span>إرسال إشعار تجريبي لجهازي فقط</span>
              </button>
            </div>
          </form>

          {/* الإشعارات المجدولة */}
          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1c2621] flex items-center justify-between">
              <h4 className="text-[13px] font-bold text-[#f1f2ec] flex items-center gap-1.5">
                <CalendarClock size={15} className="text-[#c9ad72]" />
                <span>الإشعارات المجدولة</span>
              </h4>
              <span className="text-[11px] text-[#8d9b92] tabular-nums">
                {scheduledNotifications.length} إشعار
              </span>
            </div>

            <div className="divide-y divide-[#1c2621]">
              {scheduledNotifications.map((item) => {
                const isPending = item.status === 'pending';
                const statusLabel =
                  item.status === 'pending'
                    ? 'قيد الانتظار'
                    : item.status === 'sent'
                    ? 'تم الإرسال'
                    : item.status === 'cancelled'
                    ? 'ملغي'
                    : item.status === 'processing'
                    ? 'جاري الإرسال'
                    : 'فشل الإرسال';
                return (
                  <div
                    key={item.id}
                    className="p-3.5 flex items-start justify-between gap-3"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <b className="text-[12px] text-[#f1f2ec]">{item.title}</b>
                        <span
                          className={`px-2 py-0.5 rounded-[7px] border text-[10px] ${
                            isPending
                              ? 'border-[#4a3e25] bg-[#1b170e] text-[#e3c688]'
                              : item.status === 'sent'
                              ? 'border-[#293d33] bg-[#13221b] text-[#83d2a7]'
                              : 'border-[#3a2225] bg-[#1d1214] text-[#e08989]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#a5b5ab] leading-[1.65]">
                        {item.body}
                      </p>
                      <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#7f8e84] tabular-nums">
                        <span>
                          الموعد:{' '}
                          {new Date(item.scheduled_for).toLocaleString('ar-EG', {
                            month: 'short',
                            day: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </span>
                        <span dir="ltr" className="text-[#c9ad72]">
                          {item.target_url}
                        </span>
                        {item.image_url && (
                          <span className="text-[#55c69a]">مع صورة</span>
                        )}
                      </div>
                    </div>

                    {isPending && (
                      <button
                        type="button"
                        disabled={cancellingScheduledId === item.id}
                        onClick={() => void handleCancelScheduled(item.id)}
                        className="min-h-[36px] px-2.5 rounded-[10px] border border-[#4a2b2f] bg-[#1f1315] text-[#e89898] text-[11px] font-semibold flex items-center gap-1 shrink-0"
                      >
                        {cancellingScheduledId === item.id ? (
                          <LoaderCircle size={13} className="animate-spin" />
                        ) : (
                          <XCircle size={13} />
                        )}
                        <span>إلغاء</span>
                      </button>
                    )}
                  </div>
                );
              })}

              {scheduledNotifications.length === 0 && (
                <div className="p-6 text-center text-[12px] text-[#839188]">
                  لا توجد إشعارات مجدولة حالياً.
                </div>
              )}
            </div>
          </div>

          {/* سجل الإشعارات المرسلة ونتائج الإرسال */}
          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] overflow-hidden">
            <div className="px-4 py-3 border-b border-[#1c2621] flex items-center justify-between">
              <h4 className="text-[13px] font-bold text-[#f1f2ec] flex items-center gap-1.5">
                <History size={15} className="text-[#c9ad72]" />
                <span>سجل الإرسال ونتائج التوصيل</span>
              </h4>
              <span className="text-[11px] text-[#8d9b92] tabular-nums">
                {pushLogs.length} سجل
              </span>
            </div>

            <div className="divide-y divide-[#1c2621]">
              {pushLogs.map((log) => (
                <div key={log.id} className="p-3.5 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <b className="text-[12px] text-[#f1f2ec]">{log.title}</b>
                    <span className="shrink-0 px-2 py-0.5 rounded-[7px] border border-[#293d33] bg-[#13221b] text-[#83d2a7] text-[10px]">
                      {log.reminder_type}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#a5b5ab] leading-[1.7]">
                    {log.body}
                  </p>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] text-[#7f8e84] pt-1 tabular-nums">
                    <span className="text-[#55c69a]">
                      وصل: {log.sent_count} / {log.total_subscribers}
                    </span>
                    {log.failed_count > 0 && (
                      <span className="text-[#e08989]">
                        فشل: {log.failed_count}
                      </span>
                    )}
                    {log.image_url && (
                      <span className="text-[#55c69a]">مرفق صورة</span>
                    )}
                    <span dir="ltr" className="text-[#c9ad72]">
                      {log.target_url}
                    </span>
                    <span>
                      ·{' '}
                      {new Date(log.created_at).toLocaleString('ar-EG', {
                        month: 'short',
                        day: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  {log.error_summary && (
                    <p className="text-[10px] text-[#c9ad72]">
                      {log.error_summary}
                    </p>
                  )}
                </div>
              ))}

              {pushLogs.length === 0 && (
                <div className="p-8 text-center text-[12px] text-[#839188]">
                  لم يتم إرسال أي إشعارات Web Push حتى الآن.
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {adminTab === 'reminders' && (
        <div className="space-y-4">
          <div className="rounded-[18px] border border-[#263f33] bg-[#101915] p-4 space-y-3">
            <div className="flex items-start gap-2.5">
              <Sparkles size={18} className="text-[#c9ad72] shrink-0 mt-0.5" />
              <div className="min-w-0">
                <b className="block text-[13px] text-[#f1f2ec]">
                  نظام التذكير اليومي التلقائي
                </b>
                <p className="text-[11px] text-[#9eb0a5] leading-[1.75] mt-1">
                  تُرسل التذكيرات المفعّلة تلقائياً عبر مهمة الجدولة (Cron)
                  للمشتركين حتى عندما يكون التطبيق مغلقاً. يمكنك تفعيل أو إيقاف
                  كل نوع وتعديل رسالته ووقته في أي وقت.
                </p>
              </div>
            </div>

            <button
              type="button"
              disabled={runningCron}
              onClick={() => void handleRunDueCronNow()}
              className="w-full min-h-[42px] rounded-[12px] border border-[#325e49] bg-[#152a20] text-[#9be0bc] text-[12px] font-semibold flex items-center justify-center gap-2"
            >
              {runningCron ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Clock size={15} />
              )}
              <span>تشغيل فحص وإرسال التذكيرات المستحقة الآن</span>
            </button>
          </div>

          <div className="space-y-3">
            {reminders.map((rem) => {
              const isSaving = savingReminderId === rem.id;
              const isTesting = testingReminderId === rem.id;
              return (
                <div
                  key={rem.id}
                  className="rounded-[18px] border border-[#212f28] bg-[#101613] p-4 space-y-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="inline-block px-2.5 py-0.5 rounded-[8px] border border-[#2e5240] bg-[#14271e] text-[#83d2a7] text-[11px] font-semibold">
                        {rem.reminder_type}
                      </span>
                      {rem.last_sent_date && (
                        <small className="block text-[10px] text-[#7f8e84] mt-1 tabular-nums">
                          آخر إرسال تلقائي: {rem.last_sent_date}
                        </small>
                      )}
                    </div>

                    <button
                      type="button"
                      role="switch"
                      aria-checked={rem.is_enabled}
                      onClick={() =>
                        updateReminderField(rem.id, {
                          is_enabled: !rem.is_enabled,
                        })
                      }
                      className={`relative w-12 h-7 rounded-full transition-colors shrink-0 border ${
                        rem.is_enabled
                          ? 'bg-[#237555] border-[#3ca77a]'
                          : 'bg-[#171f1b] border-[#293730]'
                      }`}
                    >
                      <span
                        className={`absolute top-0.5 w-5 h-5 rounded-full transition-all ${
                          rem.is_enabled ? 'right-1 bg-white' : 'right-6 bg-[#8d9b92]'
                        }`}
                      />
                    </button>
                  </div>

                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1">عنوان التذكير</span>
                    <input
                      value={rem.title}
                      onChange={(e) =>
                        updateReminderField(rem.id, { title: e.target.value })
                      }
                      className="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>

                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1">رسالة التذكير</span>
                    <textarea
                      rows={2}
                      value={rem.message}
                      onChange={(e) =>
                        updateReminderField(rem.id, { message: e.target.value })
                      }
                      className="w-full bg-[#080d0b] border border-[#26342c] rounded-[11px] p-2.5 text-[12px] leading-[1.75] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2.5">
                    <label className="block text-[11px] text-[#c9d1cb]">
                      <span className="block mb-1">وقت الإرسال</span>
                      <input
                        type="time"
                        dir="ltr"
                        value={rem.send_time}
                        onChange={(e) =>
                          updateReminderField(rem.id, {
                            send_time: e.target.value,
                          })
                        }
                        className="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                      />
                    </label>

                    <div className="block text-[11px] text-[#c9d1cb]">
                      <span className="block mb-1">المنطقة الزمنية</span>
                      <CustomSelectSheet
                        ariaLabel="المنطقة الزمنية"
                        value={rem.timezone}
                        options={TIMEZONE_OPTIONS.map((tz) => ({
                          value: tz.value,
                          label: tz.label,
                        }))}
                        onChange={(val) =>
                          updateReminderField(rem.id, {
                            timezone: val,
                          })
                        }
                        title="اختيار المنطقة الزمنية"
                        searchable={false}
                        triggerClassName="w-full min-h-[42px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-2.5 text-[11px] text-[#f1f2ec]"
                      />
                    </div>
                  </div>

                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1">رابط الفتح عند الضغط</span>
                    <input
                      dir="ltr"
                      value={rem.target_url}
                      onChange={(e) =>
                        updateReminderField(rem.id, {
                          target_url: e.target.value,
                        })
                      }
                      className="w-full min-h-[40px] bg-[#080d0b] border border-[#26342c] rounded-[11px] px-3 text-[11px] text-[#c9ad72] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>

                  <div className="grid grid-cols-2 gap-2 pt-1">
                    <button
                      type="button"
                      disabled={isSaving}
                      onClick={() => void handleSaveReminder(rem)}
                      className="min-h-[42px] rounded-[11px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                    >
                      {isSaving ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <CheckCircle2 size={14} />
                      )}
                      <span>حفظ التعديل</span>
                    </button>

                    <button
                      type="button"
                      disabled={isTesting}
                      onClick={() => void handleTestReminder(rem)}
                      className="min-h-[42px] rounded-[11px] border border-[#2e4c3d] bg-[#13221b] text-[#9be0bc] text-[12px] font-semibold flex items-center justify-center gap-1.5"
                    >
                      {isTesting ? (
                        <LoaderCircle size={14} className="animate-spin" />
                      ) : (
                        <Send size={14} />
                      )}
                      <span>إرسال الآن</span>
                    </button>
                  </div>
                </div>
              );
            })}

            {reminders.length === 0 && !pushLoading && (
              <div className="rounded-[18px] border border-[#202c26] bg-[#101513] p-6 text-center text-[12px] text-[#839188]">
                لم يتم العثور على قوالب تذكيرات يومية بعد.
              </div>
            )}
          </div>
        </div>
      )}

      {adminTab === 'notices' && (
        <div className="space-y-4">
          <form
            onSubmit={handleSubmitNotice}
            className="rounded-[18px] border border-[#202c26] bg-[#101613] p-4 space-y-3.5"
          >
            <h3 className="text-[14px] font-bold text-[#f1f2ec] flex items-center gap-2">
              <Send size={16} className="text-[#55c69a]" />
              <span>إرسال إشعار داخل التطبيق للأعضاء</span>
            </h3>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">عنوان الإشعار</span>
              <input
                required
                value={noticeTitle}
                onChange={(e) => setNoticeTitle(e.target.value)}
                placeholder="مثال: تذكير بصلاة الضحى أو أذكار المساء"
                className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <label className="block text-[11px] text-[#c9d1cb]">
              <span className="block mb-1.5">نص الإشعار</span>
              <textarea
                required
                rows={3}
                value={noticeBody}
                onChange={(e) => setNoticeBody(e.target.value)}
                placeholder="اكتب نص التنبيه الذي سيظهر لجميع الأعضاء..."
                className="w-full bg-[#080d0b] border border-[#26342c] rounded-[12px] p-3 text-[12px] leading-[1.8] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
              />
            </label>

            <label className="flex items-center justify-between py-2.5 px-3 rounded-[12px] bg-[#121f18] border border-[#2a4738] cursor-pointer">
              <span className="text-[11px] text-[#a7e6c4]">
                إرسال إشعار فوري لأجهزة المشتركين أيضاً (Web Push)
              </span>
              <input
                type="checkbox"
                checked={alsoSendPushNotice}
                onChange={(e) => setAlsoSendPushNotice(e.target.checked)}
                className="w-4 h-4 accent-[#3ca77a]"
              />
            </label>

            <button
              type="submit"
              disabled={sendingNotice}
              className="w-full min-h-[46px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-2"
            >
              {sendingNotice ? (
                <LoaderCircle size={15} className="animate-spin" />
              ) : (
                <Send size={15} />
              )}
              <span>نشر الإشعار لجميع الأعضاء</span>
            </button>
          </form>

          <div className="rounded-[18px] border border-[#202c26] bg-[#101513] divide-y divide-[#1c2621]">
            {notices.map((notice) => (
              <div
                key={notice.id}
                className="flex items-start justify-between gap-3 p-3.5"
              >
                <div className="min-w-0 flex-1">
                  <b className="block text-[12px] text-[#f1f2ec]">
                    {notice.title}
                  </b>
                  <p className="text-[11px] text-[#9eb0a5] leading-[1.7] mt-1">
                    {notice.body}
                  </p>
                  <small className="block text-[10px] text-[#6d7c73] mt-1">
                    {new Date(notice.created_at).toLocaleDateString('ar-EG')}
                  </small>
                </div>

                {!notice.isSample && (
                  <button
                    type="button"
                    onClick={() =>
                      setConfirmDelete({
                        type: 'notice',
                        id: notice.id,
                        label: notice.title,
                      })
                    }
                    aria-label="حذف الإشعار"
                    className="min-w-[40px] min-h-[40px] rounded-[10px] border border-[#3a2225] bg-[#1d1214] text-[#e07a7a] grid place-items-center shrink-0"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}

            {notices.length === 0 && (
              <div className="p-8 text-center text-[12px] text-[#839188]">
                لم يتم إرسال أي إشعارات بعد.
              </div>
            )}
          </div>
        </div>
      )}

      {adminTab === 'calendar' && (
        <div className="rounded-[18px] border border-[#2d3b32] bg-[#101613] p-4 space-y-4">
          <div className="flex items-start gap-3">
            <span className="w-10 h-10 rounded-[12px] bg-[#241e12] border border-[#4e3f22] text-[#c9ad72] grid place-items-center shrink-0">
              <CalendarDays size={18} />
            </span>
            <div>
              <h3 className="text-[14px] font-bold text-[#f1f2ec]">
                ضبط فرق التاريخ الهجري
              </h3>
              <p className="text-[11px] text-[#9eb0a5] leading-[1.7] mt-0.5">
                اضبط فرق الأيام (-2 إلى +2 يوم) لمطابقة رؤية الهلال الرسمية في بلدك،
                وسيتم التحديث تلقائياً لجميع الأعضاء في الصفحة الرئيسية.
              </p>
            </div>
          </div>

          {hijriPreviewText && (
            <div className="rounded-[14px] border border-[#3a311e] bg-[#14120c] px-3.5 py-3 text-center space-y-1">
              <span className="block text-[10px] text-[#b4a682]">
                المعاينة الحالية للتاريخ الهجري:
              </span>
              <b className="block text-[14px] font-bold text-[#f0d89d]">
                {hijriPreviewText}
              </b>
            </div>
          )}

          <div className="grid grid-cols-5 gap-1.5">
            {[-2, -1, 0, 1, 2].map((val) => {
              const active = hijriOffset === val;
              const label =
                val === 0 ? 'تلقائي' : val > 0 ? `+${val}` : String(val);
              return (
                <button
                  key={val}
                  type="button"
                  disabled={savingHijriOffset}
                  onClick={() => void handleSaveHijriOffset(val)}
                  className={`min-h-[44px] rounded-[11px] border text-[12px] font-bold transition-colors ${
                    active
                      ? 'bg-gradient-to-l from-[#247656] to-[#3ca77a] border-[#55c69a] text-white'
                      : 'bg-[#0b100e] border-[#23322a] text-[#c7d3cb] hover:border-[#c9ad72]/60'
                  }`}
                >
                  {savingHijriOffset && active ? (
                    <LoaderCircle size={14} className="animate-spin mx-auto" />
                  ) : (
                    label
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {confirmDelete &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => setConfirmDelete(null)}
            className="fixed inset-0 z-[100] flex items-center justify-center p-5 bg-black/75 backdrop-blur-sm"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[360px] rounded-[22px] border border-[#3b2729] bg-[#141716] p-5 space-y-4 shadow-[0_24px_60px_rgba(0,0,0,0.8)]"
            >
              <h4 className="text-[15px] font-bold text-[#f1f2ec]">
                تأكيد الحذف
              </h4>
              <p className="text-[12px] text-[#b8c4bc] leading-[1.75]">
                هل أنت متأكد من حذف «{confirmDelete.label}»؟ لا يمكن التراجع عن
                هذه الخطوة.
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleConfirmDelete}
                  className="min-h-[44px] rounded-[12px] bg-[#9c3238] text-white text-[12px] font-bold flex items-center justify-center gap-1.5"
                >
                  {deleting && <LoaderCircle size={14} className="animate-spin" />}
                  <span>نعم، احذف</span>
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(null)}
                  className="min-h-[44px] rounded-[12px] border border-[#26352d] bg-[#141c18] text-[#cbd6cf] text-[12px] font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

