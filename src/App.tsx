import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  BookMarked,
  BookOpen,
  BookText,
  Check,
  ChevronLeft,
  Heart,
  House,
  LoaderCircle,
  LogOut,
  Moon,
  RotateCcw,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  UserRound,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthScreen } from './components/AuthScreen';
import { NotificationSettingsView } from './components/NotificationSettingsView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PostCard } from './components/PostCard';
import { PostReaderModal } from './components/PostReaderModal';
import { PrayerAndDateBanner } from './components/PrayerAndDateBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { QuranSection } from './components/quran/QuranSection';
import { useWebPush } from './hooks/useWebPush';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import {
  CATEGORIES,
  type AppTab,
  type ContentCategory,
  type Notice,
  type Post,
  type Profile,
} from './types';

const TASBIH_PHRASES = [
  'سبحان الله وبحمده',
  'أستغفر الله العظيم وأتوب إليه',
  'لا إله إلا الله وحده لا شريك له',
  'اللهم صلِّ وسلم على نبينا محمد',
];

export default function App() {
  const [sessionUser, setSessionUser] = useState<{
    id: string;
    email: string;
    phone?: string;
  } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  // Admin and Member Bearer tokens kept strictly in JS/React memory (never localStorage/sessionStorage)
  const [adminToken, setAdminToken] = useState<string | null>(null);
  const [memberToken, setMemberToken] = useState<string | null>(null);

  const [posts, setPosts] = useState<Post[]>([]);
  const [hasDatabasePosts, setHasDatabasePosts] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);

  const [tab, setTab] = useState<AppTab>('الرئيسية');
  const [category, setCategory] = useState<string>('الكل');
  const [query, setQuery] = useState('');

  const [favorites, setFavorites] = useState<string[]>([]);
  const [readNoticeIds, setReadNoticeIds] = useState<string[]>([]);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);

  const [tasbihIndex, setTasbihIndex] = useState(0);
  const [tasbihCount, setTasbihCount] = useState(0);

  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [showNotificationSettings, setShowNotificationSettings] =
    useState(false);
  const [quranInitialJump, setQuranInitialJump] = useState<{
    surah: number;
    ayah?: number;
  } | null>(null);

  const webPush = useWebPush(sessionUser?.phone || sessionUser?.id || null);

  const isPasscodeAdmin = Boolean(adminToken);
  const isAdmin = isPasscodeAdmin || profile?.role === 'admin';

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const userKey = sessionUser?.id ?? 'guest';
    try {
      const savedFavs = localStorage.getItem(`zad_favorites_${userKey}`);
      setFavorites(savedFavs ? JSON.parse(savedFavs) : []);

      const savedRead = localStorage.getItem(`zad_read_notices_${userKey}`);
      setReadNoticeIds(savedRead ? JSON.parse(savedRead) : []);

      const savedTasbih = localStorage.getItem(`zad_tasbih_${userKey}`);
      if (savedTasbih) {
        const parsed = JSON.parse(savedTasbih);
        setTasbihCount(Number(parsed.count) || 0);
        setTasbihIndex(Number(parsed.index) || 0);
      }
    } catch {
      // Ignore storage parsing issues
    }
  }, [sessionUser?.id]);

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return null;
    const { data } = await supabase
      .from('profiles')
      .select('id, email, phone, full_name, role, created_at')
      .eq('id', userId)
      .maybeSingle();
    const p = (data as Profile | null) ?? null;
    setProfile(p);
    setEditingName(p?.full_name ?? '');
    return p;
  }, []);

  const loadContent = useCallback(
    async (overrideToken?: string | null) => {
      const tokenToUse = overrideToken !== undefined ? overrideToken : adminToken;

      if (tokenToUse) {
        try {
          const res = await fetch('/api/admin/posts', {
            headers: { Authorization: `Bearer ${tokenToUse}` },
          });
          if (res.status === 401) {
            setAdminToken(null);
            setSessionUser(null);
            setProfile(null);
            showToast('انتهت جلسة الإدارة، يرجى إعادة إدخال رمز المرور.');
            return;
          }
          if (res.ok) {
            const payload = (await res.json()) as {
              posts?: Post[];
              notices?: Notice[];
            };
            const list = payload.posts ?? [];
            setPosts(list);
            setHasDatabasePosts(list.length > 0);
            setNotices(payload.notices ?? []);
            return;
          }
        } catch {
          // Fall through to Supabase/public content
        }
      }

      if (isSupabaseConfigured && supabase) {
        const [{ data: postsData }, { data: noticesData }] = await Promise.all([
          supabase
            .from('posts')
            .select('*')
            .order('created_at', { ascending: false }),
          supabase
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30),
        ]);

        if (postsData && postsData.length > 0) {
          setPosts(postsData as Post[]);
          setHasDatabasePosts(true);
        } else {
          setPosts([]);
          setHasDatabasePosts(false);
        }

        if (noticesData) {
          setNotices(noticesData as Notice[]);
        }
        return;
      }

      // Public server-store content when Supabase client isn't configured yet
      try {
        const res = await fetch('/api/content');
        if (res.ok) {
          const payload = (await res.json()) as {
            posts?: Post[];
            notices?: Notice[];
          };
          const list = payload.posts ?? [];
          setPosts(list);
          setHasDatabasePosts(list.length > 0);
          setNotices(payload.notices ?? []);
          return;
        }
      } catch {
        // Keep empty list on network error
      }
      setPosts([]);
      setNotices([]);
    },
    [adminToken, showToast]
  );

  useEffect(() => {
    if (!isSupabaseConfigured || !supabase) {
      setLoading(false);
      return;
    }

    let active = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!active) return;
      const user = data.session?.user;
      if (user) {
        setSessionUser({ id: user.id, email: user.email ?? '' });
        await Promise.all([loadProfile(user.id), loadContent(null)]);
      }
      if (active) setLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      async (_event, session) => {
        const user = session?.user;
        if (user) {
          setSessionUser({ id: user.id, email: user.email ?? '' });
          await Promise.all([loadProfile(user.id), loadContent(null)]);
        } else if (!adminToken) {
          setSessionUser(null);
          setProfile(null);
        }
      }
    );

    return () => {
      active = false;
      listener.subscription.unsubscribe();
    };
  }, [adminToken, loadContent, loadProfile]);

  const unreadNoticesCount = useMemo(
    () => notices.filter((n) => !readNoticeIds.includes(n.id)).length,
    [notices, readNoticeIds]
  );

  useEffect(() => {
    if (tab !== 'الإشعارات' || notices.length === 0) return;
    const allIds = Array.from(
      new Set([...readNoticeIds, ...notices.map((n) => n.id)])
    );
    if (allIds.length !== readNoticeIds.length) {
      setReadNoticeIds(allIds);
      const userKey = sessionUser?.id ?? 'guest';
      try {
        localStorage.setItem(
          `zad_read_notices_${userKey}`,
          JSON.stringify(allIds)
        );
      } catch {
        // Ignore storage errors
      }
    }
  }, [tab, notices, readNoticeIds, sessionUser?.id]);

  useEffect(() => {
    if (tab === 'لوحة الإدارة' && !isAdmin) {
      setTab('الرئيسية');
    }
  }, [tab, isAdmin]);

  const applyDeepLinkUrl = useCallback((rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl, window.location.origin);
      const tabParam = parsed.searchParams.get('tab');
      const catParam = parsed.searchParams.get('category');

      if (catParam && CATEGORIES.includes(catParam as 'الكل' | ContentCategory)) {
        setCategory(catParam);
      }

      if (tabParam === 'quran') {
        setShowNotificationSettings(false);
        const sParam = Number(parsed.searchParams.get('surah') || 0);
        const aParam = Number(parsed.searchParams.get('ayah') || 0);
        if (Number.isInteger(sParam) && sParam >= 1 && sParam <= 114) {
          setQuranInitialJump({
            surah: sParam,
            ayah: Number.isInteger(aParam) && aParam >= 1 ? aParam : undefined,
          });
        }
        setTab('القرآن');
      } else if (tabParam === 'library') {
        setShowNotificationSettings(false);
        setTab('المكتبة');
      } else if (tabParam === 'favorites') {
        setShowNotificationSettings(false);
        setTab('المفضلة');
      } else if (tabParam === 'notifications') {
        setShowNotificationSettings(false);
        setTab('الإشعارات');
      } else if (tabParam === 'notification-settings') {
        setTab('الإشعارات');
        setShowNotificationSettings(true);
      } else if (tabParam === 'account') {
        setShowNotificationSettings(false);
        setTab('حسابي');
      } else if (tabParam === 'home') {
        setShowNotificationSettings(false);
        setTab('الرئيسية');
      }
    } catch {
      // Ignore malformed deep link
    }
  }, []);

  useEffect(() => {
    if (window.location.search) {
      applyDeepLinkUrl(window.location.href);
    }

    if (!('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; url?: string } | undefined;
      if (data?.type === 'ZAD_NOTIFICATION_CLICK' && data.url) {
        applyDeepLinkUrl(data.url);
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, [applyDeepLinkUrl]);

  const publishedPosts = useMemo(
    () => posts.filter((p) => p.is_published !== false),
    [posts]
  );

  const visiblePosts = useMemo(() => {
    const q = query.trim().toLowerCase();
    return publishedPosts.filter((p) => {
      const matchesCat = category === 'الكل' || p.category === category;
      const matchesQuery =
        !q ||
        `${p.title} ${p.body} ${p.reference ?? ''} ${p.category}`
          .toLowerCase()
          .includes(q);
      const matchesFav = tab !== 'المفضلة' || favorites.includes(p.id);
      return matchesCat && matchesQuery && matchesFav;
    });
  }, [publishedPosts, category, query, tab, favorites]);

  const favoritePosts = useMemo(
    () => publishedPosts.filter((p) => favorites.includes(p.id)),
    [publishedPosts, favorites]
  );

  function toggleFavorite(id: string) {
    setFavorites((prev) => {
      const exists = prev.includes(id);
      const next = exists ? prev.filter((x) => x !== id) : [...prev, id];
      const userKey = sessionUser?.id ?? 'guest';
      try {
        localStorage.setItem(`zad_favorites_${userKey}`, JSON.stringify(next));
      } catch {
        // Ignore storage errors
      }
      showToast(exists ? 'تمت الإزالة من المفضلة' : 'تم الحفظ في المفضلة');
      return next;
    });
  }

  async function copyPost(post: Post) {
    const text = `${post.title}\n\n${post.body}${
      post.reference ? `\n\n(${post.reference})` : ''
    }`;
    try {
      await navigator.clipboard.writeText(text);
      showToast('تم نسخ النص بنجاح');
    } catch {
      showToast('تعذر النسخ التلقائي على هذا المتصفح');
    }
  }

  function incrementTasbih() {
    const nextCount = tasbihCount + 1;
    setTasbihCount(nextCount);
    const userKey = sessionUser?.id ?? 'guest';
    try {
      localStorage.setItem(
        `zad_tasbih_${userKey}`,
        JSON.stringify({ count: nextCount, index: tasbihIndex })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function resetTasbih() {
    setTasbihCount(0);
    const userKey = sessionUser?.id ?? 'guest';
    try {
      localStorage.setItem(
        `zad_tasbih_${userKey}`,
        JSON.stringify({ count: 0, index: tasbihIndex })
      );
    } catch {
      // Ignore storage errors
    }
  }

  function switchTasbihPhrase() {
    const nextIdx = (tasbihIndex + 1) % TASBIH_PHRASES.length;
    setTasbihIndex(nextIdx);
    const userKey = sessionUser?.id ?? 'guest';
    try {
      localStorage.setItem(
        `zad_tasbih_${userKey}`,
        JSON.stringify({ count: tasbihCount, index: nextIdx })
      );
    } catch {
      // Ignore storage errors
    }
  }

  async function handleAdminPasscodeAuthenticated(token: string) {
    setMemberToken(null);
    setAdminToken(token);
    setSessionUser({ id: 'passcode-admin', email: 'إدارة زاد المسلم' });
    setProfile({
      id: 'passcode-admin',
      email: 'إدارة زاد المسلم',
      full_name: 'مدير المنصة',
      role: 'admin',
    });
    await loadContent(token);
    setTab('لوحة الإدارة');
    showToast('تم تسجيل دخول الأدمن بنجاح.');
  }

  async function handleSignOut() {
    if (supabase && !isPasscodeAdmin && !memberToken) {
      await supabase.auth.signOut();
    }
    setAdminToken(null);
    setMemberToken(null);
    setSessionUser(null);
    setProfile(null);
    setTab('الرئيسية');
  }

  async function handleUpdateName(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionUser || isPasscodeAdmin) return;
    if (memberToken) {
      setSavingName(true);
      try {
        const res = await fetch('/api/member/profile', {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${memberToken}`,
          },
          body: JSON.stringify({ fullName: editingName.trim() }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          user?: Profile;
          error?: string;
        };
        if (!res.ok || !data.user) {
          showToast(data.error || 'تعذر تحديث الاسم.');
        } else {
          setProfile(data.user);
          showToast('تم تحديث اسمك بنجاح.');
        }
      } finally {
        setSavingName(false);
      }
      return;
    }
    if (!supabase) return;
    setSavingName(true);
    const { error } = await supabase
      .from('profiles')
      .update({ full_name: editingName.trim() })
      .eq('id', sessionUser.id);
    setSavingName(false);
    if (error) {
      showToast('تعذر تحديث الاسم: ' + error.message);
    } else {
      await loadProfile(sessionUser.id);
      showToast('تم تحديث اسمك بنجاح.');
    }
  }

  const getAdminHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    if (adminToken) {
      return { Authorization: `Bearer ${adminToken}` };
    }
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        return { Authorization: `Bearer ${accessToken}` };
      }
    }
    return {};
  }, [adminToken]);

  const getUserAuthHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    if (memberToken) {
      return { Authorization: `Bearer ${memberToken}` };
    }
    if (adminToken) {
      return { Authorization: `Bearer ${adminToken}` };
    }
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        return { Authorization: `Bearer ${accessToken}` };
      }
    }
    return {};
  }, [memberToken, adminToken]);

  async function adminFetch(url: string, init: RequestInit = {}) {
    const res = await fetch(url, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(init.headers || {}),
        Authorization: `Bearer ${adminToken}`,
      },
    });
    if (res.status === 401) {
      setAdminToken(null);
      setSessionUser(null);
      setProfile(null);
      showToast('انتهت جلسة الإدارة، يرجى إعادة إدخال رمز المرور.');
    }
    return res;
  }

  async function handleSavePost(
    payload: {
      title: string;
      body: string;
      category: ContentCategory;
      reference: string;
      is_published: boolean;
    },
    editingId: string | null
  ): Promise<boolean> {
    if (!isAdmin) return false;

    if (adminToken) {
      const url = editingId
        ? `/api/admin/posts/${encodeURIComponent(editingId)}`
        : '/api/admin/posts';
      const method = editingId ? 'PUT' : 'POST';
      const res = await adminFetch(url, {
        method,
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        showToast(data.error || 'تعذر حفظ المنشور.');
        return false;
      }
      await loadContent(adminToken);
      showToast(
        payload.is_published
          ? 'تم حفظ ونشر المنشور بنجاح.'
          : 'تم حفظ المنشور كمسودة.'
      );
      return true;
    }

    if (!supabase) return false;
    const dbPayload = {
      title: payload.title,
      body: payload.body,
      category: payload.category,
      reference: payload.reference || null,
      is_published: payload.is_published,
    };

    const result = editingId
      ? await supabase.from('posts').update(dbPayload).eq('id', editingId)
      : await supabase.from('posts').insert(dbPayload);

    if (result.error) {
      showToast('تعذر حفظ المنشور: ' + result.error.message);
      return false;
    }
    await loadContent();
    showToast(
      payload.is_published
        ? 'تم حفظ ونشر المنشور بنجاح.'
        : 'تم حفظ المنشور كمسودة.'
    );
    return true;
  }

  async function handleTogglePublish(post: Post) {
    if (!isAdmin || post.isSample) return;
    const nextPublished = !(post.is_published !== false);

    if (adminToken) {
      const res = await adminFetch(
        `/api/admin/posts/${encodeURIComponent(post.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify({ is_published: nextPublished }),
        }
      );
      if (!res.ok) {
        showToast('تعذر تحديث حالة النشر.');
        return;
      }
      await loadContent(adminToken);
      showToast(nextPublished ? 'تم نشر المنشور.' : 'تم إخفاء المنشور كمسودة.');
      return;
    }

    if (!supabase) return;
    const { error } = await supabase
      .from('posts')
      .update({ is_published: nextPublished })
      .eq('id', post.id);
    if (error) {
      showToast('تعذر تحديث حالة النشر.');
    } else {
      await loadContent();
      showToast(nextPublished ? 'تم نشر المنشور.' : 'تم إخفاء المنشور كمسودة.');
    }
  }

  async function handleDeletePost(id: string) {
    if (!isAdmin) return;
    if (adminToken) {
      const res = await adminFetch(
        `/api/admin/posts/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        showToast('تعذر حذف المنشور.');
        return;
      }
      await loadContent(adminToken);
      showToast('تم حذف المنشور بنجاح.');
      return;
    }

    if (!supabase) return;
    const { error } = await supabase.from('posts').delete().eq('id', id);
    if (error) {
      showToast('تعذر حذف المنشور.');
    } else {
      await loadContent();
      showToast('تم حذف المنشور بنجاح.');
    }
  }

  async function handleSeedInitialPosts() {
    if (!isAdmin) return;
    if (adminToken) {
      const res = await adminFetch('/api/admin/posts/seed', {
        method: 'POST',
      });
      if (!res.ok) {
        showToast('تعذر حفظ المحتوى المبدئي.');
        return;
      }
      await loadContent(adminToken);
      showToast('تم حفظ المحتوى المبدئي في قاعدة البيانات.');
      return;
    }

    if (!supabase) return;
    try {
      const contentRes = await fetch('/api/content');
      const data = (await contentRes.json()) as { posts?: Post[] };
      const starter = data.posts ?? [];
      if (starter.length === 0) return;
      const rows = starter.map(({ title, body, category: cat, reference }) => ({
        title,
        body,
        category: cat,
        reference: reference ?? null,
        is_published: true,
      }));
      const { error } = await supabase.from('posts').insert(rows);
      if (error) {
        showToast('تعذر استيراد المحتوى المبدئي: ' + error.message);
      } else {
        await loadContent();
        showToast('تم حفظ المحتوى المبدئي في قاعدة البيانات.');
      }
    } catch {
      showToast('تعذر استيراد المحتوى المبدئي.');
    }
  }

  async function handlePublishNotice(title: string, body: string): Promise<boolean> {
    if (!isAdmin) return false;
    if (adminToken) {
      const res = await adminFetch('/api/admin/notifications', {
        method: 'POST',
        body: JSON.stringify({ title, body }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        showToast(data.error || 'تعذر إرسال الإشعار.');
        return false;
      }
      await loadContent(adminToken);
      showToast('تم نشر الإشعار لجميع الأعضاء.');
      return true;
    }

    if (!supabase) return false;
    const { error } = await supabase
      .from('notifications')
      .insert({ title, body });
    if (error) {
      showToast('تعذر إرسال الإشعار: ' + error.message);
      return false;
    }
    await loadContent();
    showToast('تم نشر الإشعار لجميع الأعضاء.');
    return true;
  }

  async function handleDeleteNotice(id: string) {
    if (!isAdmin) return;
    if (adminToken) {
      const res = await adminFetch(
        `/api/admin/notifications/${encodeURIComponent(id)}`,
        { method: 'DELETE' }
      );
      if (!res.ok) {
        showToast('تعذر حذف الإشعار.');
        return;
      }
      await loadContent(adminToken);
      showToast('تم حذف الإشعار.');
      return;
    }

    if (!supabase) return;
    const { error } = await supabase.from('notifications').delete().eq('id', id);
    if (error) {
      showToast('تعذر حذف الإشعار.');
    } else {
      await loadContent();
      showToast('تم حذف الإشعار.');
    }
  }

  if (loading) {
    return (
      <main className="min-h-[100dvh] flex flex-col items-center justify-center gap-3.5 bg-[#080a0c] text-[#55c69a]">
        <div className="w-16 h-16 rounded-[22px] grid place-items-center text-[#c9ad72] bg-gradient-to-br from-[#193d30] to-[#0f1915] border border-[#2f5b47]">
          <Moon size={28} />
        </div>
        <p className="font-bold text-[15px] text-[#f1f2ec]">زاد المسلم</p>
        <LoaderCircle size={22} className="animate-spin" />
      </main>
    );
  }

  if (!sessionUser) {
    return (
      <AuthScreen
        onMemberAuthenticated={async (user, loadedProfile, token) => {
          setAdminToken(null);
          setMemberToken(token ?? null);
          setSessionUser(user);
          setProfile(loadedProfile);
          setEditingName(loadedProfile?.full_name ?? '');
          await loadContent(null);
          setTab('الرئيسية');
        }}
        onAdminAuthenticated={handleAdminPasscodeAuthenticated}
      />
    );
  }

  const quickCards = [
    {
      title: 'القرآن الكريم',
      sub: 'المصحف والتفسير',
      category: 'آيات قرآنية',
      targetTab: 'القرآن' as AppTab,
      icon: <BookText size={18} />,
    },
    {
      title: 'الأذكار',
      sub: 'حصّن يومك',
      category: 'أذكار',
      targetTab: 'المكتبة' as AppTab,
      icon: <Sparkles size={18} />,
    },
    {
      title: 'الأدعية',
      sub: 'دعاء من القلب',
      category: 'أدعية',
      targetTab: 'المكتبة' as AppTab,
      icon: <Heart size={18} />,
    },
    {
      title: 'قصص الأنبياء',
      sub: 'عبر ونور',
      category: 'قصص الأنبياء',
      targetTab: 'المكتبة' as AppTab,
      icon: <BookMarked size={18} />,
    },
  ];

  const bottomNavItems: Array<{
    name: AppTab;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { name: 'الرئيسية', icon: <House size={19} /> },
    { name: 'القرآن', icon: <BookText size={19} /> },
    { name: 'المكتبة', icon: <BookOpen size={19} /> },
    { name: 'المفضلة', icon: <Heart size={19} /> },
    {
      name: 'الإشعارات',
      icon: <Bell size={19} />,
      badge: unreadNoticesCount > 0 ? unreadNoticesCount : undefined,
    },
    { name: 'حسابي', icon: <UserRound size={19} /> },
  ];

  return (
    <div className="min-h-[100dvh] bg-[#060809] text-[#f1f2ec]">
      <main className="relative w-full max-w-[480px] min-h-[100dvh] mx-auto pb-24 bg-[radial-gradient(ellipse_at_85%_0%,rgba(33,105,77,0.14),transparent_36%)] bg-[#080a0c] sm:border-x sm:border-[#1a241e]">
        <header className="sticky top-0 z-30 h-14 px-4 flex items-center justify-between bg-[#080a0c]/88 backdrop-blur-md border-b border-[#18221d]">
          <button
            type="button"
            onClick={() => setTab('الرئيسية')}
            className="flex items-center gap-2.5 text-right min-h-[44px]"
          >
            <div className="w-9 h-9 rounded-[12px] grid place-items-center text-[#c9ad72] bg-gradient-to-br from-[#193d30] to-[#0f1915] border border-[#2f5b47]">
              <Moon size={17} />
            </div>
            <span className="text-[15px] font-bold text-[#f1f2ec] whitespace-nowrap">
              زاد المسلم
            </span>
          </button>

          <div className="flex items-center gap-1.5">
            <PWAInstallButton compact />

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setShowNotificationSettings(false);
                  setTab('لوحة الإدارة');
                }}
                className={`min-h-[36px] px-3 rounded-full border text-[11px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap ${
                  tab === 'لوحة الإدارة'
                    ? 'border-[#c9ad72] bg-[#2a2315] text-[#f0d89d]'
                    : 'border-[#54472a] bg-[#1b1811] text-[#c9ad72]'
                }`}
              >
                <ShieldCheck size={13} />
                <span>الإدارة</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowNotificationSettings(false);
                setTab('الإشعارات');
              }}
              aria-label="الإشعارات"
              className="relative min-w-[44px] min-h-[44px] rounded-[12px] border border-[#1d2822] bg-[#101613] text-[#b7c5bb] grid place-items-center"
            >
              <Bell size={18} />
              {unreadNoticesCount > 0 && (
                <span className="absolute top-2 left-2 min-w-[16px] h-4 px-1 rounded-full bg-[#c9ad72] text-[#080a0c] text-[9px] font-bold grid place-items-center tabular-nums">
                  {unreadNoticesCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <OfflineIndicator />

        <div className="px-4 pt-4 space-y-5">
          {tab === 'الرئيسية' && (
            <>
              <PrayerAndDateBanner onNotifyToast={showToast} />

              <section className="relative overflow-hidden rounded-[24px] border border-[#28543f] p-5 bg-[radial-gradient(circle_at_12%_20%,rgba(45,110,76,0.34),transparent_48%),linear-gradient(135deg,#12251c,#0c1411_72%)]">
                <div className="text-[#c9ad72] text-[13px] tracking-[8px] mb-3">
                  ✦ ✧ ✦
                </div>
                <span className="block text-[11px] text-[#a8c8b3] mb-1.5">
                  مساحتك اليومية للسكينة
                </span>
                <h1 className="text-[26px] font-bold leading-[1.48] text-[#f1f2ec] mb-2">
                  اقترب من الله،
                  <br />
                  <em className="not-italic text-[#83d2a7]">يطمئن قلبك.</em>
                </h1>
                <p className="text-[11px] text-[#a8b7ac]">
                  كلمات تضيء يومك، وذكرٌ يحيي قلبك.
                </p>
                <div className="border-t border-white/10 mt-4 pt-3 text-[#d8c28f] font-amiri text-[16px]">
                  ﴿ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ ﴾
                </div>
              </section>

              <section className="grid grid-cols-2 gap-2.5">
                {quickCards.map((item) => (
                  <button
                    key={item.title}
                    type="button"
                    onClick={() => {
                      if (item.targetTab === 'القرآن') {
                        setTab('القرآن');
                      } else {
                        setCategory(item.category);
                        setTab(item.targetTab);
                      }
                    }}
                    className="relative text-right rounded-[18px] border border-[#202c26] bg-gradient-to-br from-[#131b17] to-[#0d1210] p-4 min-h-[112px] hover:border-[#315443] transition-colors"
                  >
                    <span className="w-9 h-9 rounded-[11px] grid place-items-center bg-[#1b3b2d] text-[#55c69a] mb-2.5">
                      {item.icon}
                    </span>
                    <b className="block text-[13px] font-bold text-[#f1f2ec]">
                      {item.title}
                    </b>
                    <small className="block text-[11px] text-[#8d9b92] mt-0.5">
                      {item.sub}
                    </small>
                    <ChevronLeft
                      size={15}
                      className="absolute left-3 bottom-3.5 text-[#64786c]"
                    />
                  </button>
                ))}
              </section>

              <section className="rounded-[20px] border border-[#24332b] bg-gradient-to-b from-[#111915] to-[#0c110f] p-4">
                <div className="flex items-center justify-between gap-2 mb-3">
                  <div>
                    <span className="text-[10px] text-[#c9ad72] font-semibold">
                      المسبحة اليومية
                    </span>
                    <p className="font-amiri text-[18px] text-[#f1f2ec] mt-0.5">
                      {TASBIH_PHRASES[tasbihIndex]}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={switchTasbihPhrase}
                      className="min-h-[38px] px-2.5 rounded-[10px] border border-[#26352d] bg-[#131c18] text-[11px] text-[#a8c8b3]"
                    >
                      تبديل الذكر
                    </button>
                    <button
                      type="button"
                      onClick={resetTasbih}
                      aria-label="تصفير العداد"
                      className="min-w-[38px] min-h-[38px] rounded-[10px] border border-[#26352d] bg-[#131c18] text-[#93a098] grid place-items-center"
                    >
                      <RotateCcw size={14} />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={incrementTasbih}
                  className="w-full min-h-[52px] rounded-[14px] bg-[#162d22] border border-[#2e5e47] hover:bg-[#1b382a] active:scale-[0.99] transition-transform flex items-center justify-between px-4"
                >
                  <span className="text-[12px] font-semibold text-[#a5e1bd]">
                    اضغط للتسبيح
                  </span>
                  <span className="text-[22px] font-bold text-[#c9ad72] tabular-nums">
                    {tasbihCount}
                  </span>
                </button>
              </section>

              {!webPush.loading && !webPush.isSubscribed && (
                <section className="rounded-[20px] border border-[#28503c] bg-gradient-to-l from-[#12261d] to-[#0d1411] p-4 space-y-3">
                  <div className="flex items-start gap-3">
                    <span className="w-10 h-10 rounded-[12px] bg-[#1a3e2e] border border-[#2f664b] text-[#55c69a] grid place-items-center shrink-0">
                      <BellRing size={19} />
                    </span>
                    <div className="min-w-0 flex-1">
                      <b className="block text-[13px] font-bold text-[#f1f2ec]">
                        تذكيرات زاد المسلم اليومية
                      </b>
                      <p className="text-[11px] text-[#9eb2a6] leading-[1.7] mt-0.5">
                        فعّل الإشعارات ليصلك يومياً أذكار الصباح والمساء وآيات
                        وأحاديث وتذكير بالصلاة.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={webPush.busy}
                      onClick={async () => {
                        const res = await webPush.enablePush();
                        showToast(res.message);
                      }}
                      className="flex-1 min-h-[44px] rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center justify-center gap-2"
                    >
                      {webPush.busy ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : (
                        <BellRing size={15} />
                      )}
                      <span>تفعيل الإشعارات</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setTab('الإشعارات');
                        setShowNotificationSettings(true);
                      }}
                      className="min-h-[44px] px-3.5 rounded-[12px] border border-[#273830] bg-[#101714] text-[#c3d0c8] text-[11px] font-semibold"
                    >
                      الإعدادات
                    </button>
                  </div>
                </section>
              )}

              <PWAInstallButton />

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setTab('لوحة الإدارة')}
                  className="w-full flex items-center gap-3 text-right p-4 rounded-[16px] border border-[#51452a] bg-[#1b1811] text-[#c9ad72]"
                >
                  <ShieldCheck size={20} className="shrink-0" />
                  <div className="flex-1 min-w-0">
                    <b className="block text-[13px] font-bold">لوحة الإدارة</b>
                    <small className="block text-[11px] text-[#b4a682] mt-0.5">
                      إضافة ونشر الأدعية والأذكار وإرسال الإشعارات
                    </small>
                  </div>
                  <ChevronLeft size={18} />
                </button>
              )}

              <section className="space-y-3">
                <div className="flex items-end justify-between">
                  <div>
                    <span className="text-[11px] text-[#55c69a] font-semibold">
                      مختارات لك
                    </span>
                    <h2 className="text-[18px] font-bold text-[#f1f2ec] mt-0.5">
                      زاد يومك
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setCategory('الكل');
                      setTab('المكتبة');
                    }}
                    className="text-[11px] text-[#c9ad72] font-semibold py-1.5 px-2"
                  >
                    عرض الكل ({publishedPosts.length})
                  </button>
                </div>

                <div className="space-y-3">
                  {publishedPosts.slice(0, 4).map((post) => (
                    <PostCard
                      key={post.id}
                      post={post}
                      isFavorite={favorites.includes(post.id)}
                      onToggleFavorite={toggleFavorite}
                      onOpen={setSelectedPost}
                      onCopy={copyPost}
                    />
                  ))}
                </div>
              </section>
            </>
          )}

          {tab === 'المكتبة' && (
            <section className="space-y-4">
              <div className="flex items-end justify-between">
                <div>
                  <span className="text-[11px] text-[#55c69a] font-semibold">
                    محتوى ينتظرك
                  </span>
                  <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                    المكتبة الإيمانية
                  </h1>
                </div>
                <span className="text-[11px] text-[#93a098] tabular-nums">
                  {visiblePosts.length} منشور
                </span>
              </div>

              <div className="flex items-center gap-2.5 bg-[#101613] border border-[#223029] rounded-[14px] px-3.5 h-12 focus-within:border-[#55c69a]">
                <Search size={17} className="text-[#839188] shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث عن دعاء، ذكر، آية، حديث، أو قصة..."
                  className="flex-1 min-w-0 bg-transparent text-[12px] text-[#f1f2ec] placeholder:text-[#65756c] focus:outline-none"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery('')}
                    aria-label="مسح البحث"
                    className="min-w-[36px] min-h-[36px] grid place-items-center text-[#93a098]"
                  >
                    <X size={16} />
                  </button>
                )}
              </div>

              <div className="flex gap-1.5 overflow-x-auto no-scrollbar pb-1">
                {CATEGORIES.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCategory(c)}
                    className={`min-h-[40px] px-3.5 rounded-full text-[11px] font-medium whitespace-nowrap border transition-colors ${
                      category === c
                        ? 'bg-[#1b3c2d] border-[#32664b] text-[#a5e1bd]'
                        : 'bg-[#101613] border-[#202c26] text-[#93a098] hover:text-[#e3ebe5]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>

              <div className="space-y-3">
                {visiblePosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    isFavorite={favorites.includes(post.id)}
                    onToggleFavorite={toggleFavorite}
                    onOpen={setSelectedPost}
                    onCopy={copyPost}
                  />
                ))}

                {visiblePosts.length === 0 && (
                  <div className="min-h-[200px] flex flex-col items-center justify-center gap-2 rounded-[18px] border border-[#1d2722] bg-[#0d1210] p-6 text-center">
                    <BookOpen size={26} className="text-[#64746a]" />
                    <b className="text-[13px] text-[#c2ccc4]">
                      لا يوجد محتوى مطابق للبحث
                    </b>
                    <small className="text-[11px] text-[#7f8e84]">
                      جرّب قسماً آخر أو كلمة بحث مختلفة.
                    </small>
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === 'المفضلة' && (
            <section className="space-y-4">
              <div className="flex items-end justify-between">
                <div>
                  <span className="text-[11px] text-[#55c69a] font-semibold">
                    محفوظاتك الخاصة
                  </span>
                  <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                    المفضلة
                  </h1>
                </div>
                <span className="text-[11px] text-[#93a098] tabular-nums">
                  {favoritePosts.length} محفوظ
                </span>
              </div>

              <div className="space-y-3">
                {favoritePosts.map((post) => (
                  <PostCard
                    key={post.id}
                    post={post}
                    isFavorite
                    onToggleFavorite={toggleFavorite}
                    onOpen={setSelectedPost}
                    onCopy={copyPost}
                  />
                ))}

                {favoritePosts.length === 0 && (
                  <div className="min-h-[240px] flex flex-col items-center justify-center gap-3 rounded-[20px] border border-[#1d2722] bg-[#0d1210] p-6 text-center">
                    <Heart size={28} className="text-[#64746a]" />
                    <div>
                      <b className="block text-[13px] text-[#d5ded6]">
                        مفضلتك فارغة حالياً
                      </b>
                      <small className="block text-[11px] text-[#839188] mt-1">
                        اضغط على أيقونة القلب في أي دعاء أو ذكر لحفظه هنا.
                      </small>
                    </div>
                    <button
                      type="button"
                      onClick={() => setTab('المكتبة')}
                      className="min-h-[44px] px-5 rounded-[12px] bg-[#1b3c2d] border border-[#32664b] text-[#a5e1bd] text-[12px] font-semibold"
                    >
                      تصفح المكتبة
                    </button>
                  </div>
                )}
              </div>
            </section>
          )}

          {tab === 'الإشعارات' && (
            <section className="space-y-4">
              {showNotificationSettings ? (
                <NotificationSettingsView
                  supported={webPush.supported}
                  isIOSNeedsInstall={webPush.isIOSNeedsInstall}
                  permission={webPush.permission}
                  vapidConfigured={webPush.vapidConfigured}
                  isSubscribed={webPush.isSubscribed}
                  preferences={webPush.preferences}
                  busy={webPush.busy}
                  error={webPush.error}
                  onEnable={webPush.enablePush}
                  onDisable={webPush.disablePush}
                  onUpdatePreferences={webPush.updatePreferences}
                  onNotifyToast={showToast}
                  onBack={() => setShowNotificationSettings(false)}
                />
              ) : (
                <>
                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-[#55c69a] font-semibold">
                        رسائل الإدارة والتنبيهات
                      </span>
                      <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                        الإشعارات
                      </h1>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowNotificationSettings(true)}
                      className="min-h-[38px] px-3 rounded-[11px] border border-[#2a4537] bg-[#122019] text-[#9be0bc] text-[11px] font-semibold flex items-center gap-1.5"
                    >
                      <Settings size={14} />
                      <span>إعدادات الإشعارات</span>
                    </button>
                  </div>

                  {!webPush.loading && !webPush.isSubscribed && (
                    <div className="rounded-[18px] border border-[#2a4e3c] bg-[#112019] p-3.5 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <b className="block text-[12px] text-[#f1f2ec]">
                          إشعارات الجهاز غير مفعلة
                        </b>
                        <small className="block text-[11px] text-[#94a89c] mt-0.5">
                          فعّلها لاستلام التذكيرات حتى عند إغلاق الموقع
                        </small>
                      </div>
                      <button
                        type="button"
                        disabled={webPush.busy}
                        onClick={async () => {
                          const res = await webPush.enablePush();
                          showToast(res.message);
                        }}
                        className="shrink-0 min-h-[40px] px-3.5 rounded-[11px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[11px] font-bold flex items-center gap-1.5"
                      >
                        {webPush.busy ? (
                          <LoaderCircle size={14} className="animate-spin" />
                        ) : (
                          <BellRing size={14} />
                        )}
                        <span>تفعيل الإشعارات</span>
                      </button>
                    </div>
                  )}

                  <div className="space-y-2.5">
                    {notices.map((notice) => (
                      <article
                        key={notice.id}
                        className="flex gap-3 rounded-[18px] border border-[#202c26] bg-gradient-to-b from-[#131a16] to-[#0e1210] p-4"
                      >
                        <span className="w-10 h-10 rounded-[12px] bg-[#1b3b2d] text-[#55c69a] grid place-items-center shrink-0">
                          <Bell size={18} />
                        </span>
                        <div className="min-w-0 flex-1">
                          <b className="block text-[13px] text-[#f1f2ec]">
                            {notice.title}
                          </b>
                          <p className="text-[12px] text-[#c3cec6] leading-[1.8] mt-1">
                            {notice.body}
                          </p>
                          <small className="block text-[10px] text-[#7f8e84] mt-2 tabular-nums">
                            {new Date(notice.created_at).toLocaleDateString(
                              'ar-EG',
                              {
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                              }
                            )}
                          </small>
                        </div>
                      </article>
                    ))}

                    {notices.length === 0 && (
                      <div className="min-h-[220px] flex flex-col items-center justify-center gap-2 rounded-[20px] border border-[#1d2722] bg-[#0d1210] p-6 text-center">
                        <Bell size={28} className="text-[#64746a]" />
                        <b className="text-[13px] text-[#d5ded6]">
                          لا توجد إشعارات جديدة
                        </b>
                        <small className="text-[11px] text-[#839188]">
                          ستظهر هنا التنبيهات والرسائل المرسلة من الإدارة.
                        </small>
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {tab === 'حسابي' && (
            <section className="space-y-4">
              <div>
                <span className="text-[11px] text-[#55c69a] font-semibold">
                  ملفك الشخصي
                </span>
                <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                  حسابي
                </h1>
              </div>

              <div className="rounded-[22px] border border-[#223029] bg-gradient-to-b from-[#131b17] to-[#0e1210] p-5 flex flex-col items-center text-center">
                <div className="w-16 h-16 rounded-[20px] bg-[#1b3b2d] border border-[#32664b] text-[#55c69a] grid place-items-center mb-3">
                  {isAdmin ? <ShieldCheck size={28} /> : <UserRound size={28} />}
                </div>
                <b className="text-[15px] font-bold text-[#f1f2ec]">
                  {profile?.full_name || 'مستخدم زاد المسلم'}
                </b>
                <span
                  dir={isPasscodeAdmin ? 'rtl' : 'ltr'}
                  className="text-[12px] text-[#93a098] mt-1"
                >
                  {profile?.phone || sessionUser.phone || sessionUser.email}
                </span>
                <div className="mt-2.5 flex items-center gap-1.5 text-[11px]">
                  <span
                    className={
                      isAdmin ? 'text-[#c9ad72] font-semibold' : 'text-[#55c69a]'
                    }
                  >
                    {isPasscodeAdmin
                      ? 'مدير المنصة (دخول برمز المرور)'
                      : isAdmin
                      ? 'مدير المنصة'
                      : 'عضو في زاد المسلم'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-[16px] border border-[#202c26] bg-[#101613] p-4 text-center">
                  <span className="block text-[20px] font-bold text-[#f1f2ec] tabular-nums">
                    {favoritePosts.length}
                  </span>
                  <small className="text-[11px] text-[#93a098]">في المفضلة</small>
                </div>
                <div className="rounded-[16px] border border-[#202c26] bg-[#101613] p-4 text-center">
                  <span className="block text-[20px] font-bold text-[#c9ad72] tabular-nums">
                    {tasbihCount}
                  </span>
                  <small className="text-[11px] text-[#93a098]">تسبيحات اليوم</small>
                </div>
              </div>

              {!isPasscodeAdmin && (
                <form
                  onSubmit={handleUpdateName}
                  className="rounded-[18px] border border-[#202c26] bg-[#101613] p-4 space-y-3"
                >
                  <label className="block text-[11px] text-[#c9d1cb]">
                    <span className="block mb-1.5">الاسم المعروض</span>
                    <input
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      placeholder="اكتب اسمك الكريم"
                      className="w-full min-h-[44px] bg-[#080d0b] border border-[#26342c] rounded-[12px] px-3 text-[12px] text-[#f1f2ec] focus:outline-none focus:border-[#55c69a]"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={savingName}
                    className="w-full min-h-[44px] rounded-[12px] border border-[#2d5843] bg-[#163024] text-[#a5e1bd] text-[12px] font-semibold flex items-center justify-center gap-2"
                  >
                    {savingName && (
                      <LoaderCircle size={14} className="animate-spin" />
                    )}
                    <span>حفظ الاسم</span>
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={() => {
                  setTab('الإشعارات');
                  setShowNotificationSettings(true);
                }}
                className="w-full flex items-center justify-between gap-3 text-right p-4 rounded-[18px] border border-[#22342b] bg-[#101613] hover:border-[#355a48] transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[12px] bg-[#183327] text-[#55c69a] grid place-items-center shrink-0">
                    <BellRing size={18} />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[13px] font-bold text-[#f1f2ec]">
                      إعدادات الإشعارات
                    </b>
                    <small className="block text-[11px] text-[#93a098] mt-0.5">
                      {webPush.isSubscribed
                        ? 'مفعّلة على هذا الجهاز — اضغط للتخصيص أو الإيقاف'
                        : 'غير مفعّلة — اضغط لتفعيل التذكيرات اليومية'}
                    </small>
                  </div>
                </div>
                <ChevronLeft size={18} className="text-[#6d8075] shrink-0" />
              </button>

              <PWAInstallButton />

              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setTab('لوحة الإدارة')}
                  className="w-full min-h-[48px] rounded-[14px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2"
                >
                  <ShieldCheck size={18} />
                  <span>فتح لوحة الإدارة</span>
                </button>
              )}

              <button
                type="button"
                onClick={handleSignOut}
                className="w-full min-h-[48px] rounded-[14px] border border-[#3a2225] bg-[#191113] text-[#e08989] text-[13px] font-semibold flex items-center justify-center gap-2"
              >
                <LogOut size={17} />
                <span>تسجيل الخروج</span>
              </button>
            </section>
          )}

          {tab === 'القرآن' && (
            <QuranSection
              userKey={sessionUser.id}
              getAuthHeaders={getUserAuthHeaders}
              initialJump={quranInitialJump}
              onNotifyToast={showToast}
            />
          )}

          {tab === 'لوحة الإدارة' && isAdmin && (
            <AdminDashboard
              posts={posts}
              notices={notices}
              hasDatabasePosts={hasDatabasePosts}
              isDemoMode={false}
              getAdminHeaders={getAdminHeaders}
              onNotifyToast={showToast}
              onRefreshContent={() => loadContent()}
              onSavePost={handleSavePost}
              onTogglePublish={handleTogglePublish}
              onDeletePost={handleDeletePost}
              onSeedInitialPosts={handleSeedInitialPosts}
              onPublishNotice={handlePublishNotice}
              onDeleteNotice={handleDeleteNotice}
            />
          )}
        </div>

        {toast && (
          <button
            type="button"
            onClick={() => setToast(null)}
            className="fixed z-40 bottom-20 left-1/2 -translate-x-1/2 max-w-[90%] rounded-[13px] bg-[#1d3629] border border-[#3f6f54] px-4 py-2.5 text-[#dbf3e3] text-[12px] flex items-center gap-2 shadow-[0_12px_32px_rgba(0,0,0,0.65)]"
          >
            <Check size={15} className="text-[#55c69a] shrink-0" />
            <span>{toast}</span>
          </button>
        )}

        <nav
          aria-label="التنقل الرئيسي"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-[480px] h-16 pb-safe px-1.5 grid grid-cols-6 items-center bg-[#0b0f0d]/92 backdrop-blur-lg border-t border-[#1e2a23]"
        >
          {bottomNavItems.map((item) => {
            const active = tab === item.name;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  setShowNotificationSettings(false);
                  setTab(item.name);
                }}
                className={`relative min-h-[48px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-[#55c69a]' : 'text-[#7b8980] hover:text-[#c7d3cb]'
                }`}
              >
                <span className="relative">
                  {item.icon}
                  {item.badge !== undefined && (
                    <span className="absolute -top-1 -left-2 min-w-[15px] h-[15px] px-1 rounded-full bg-[#c9ad72] text-[#080a0c] text-[9px] font-bold grid place-items-center tabular-nums">
                      {item.badge}
                    </span>
                  )}
                </span>
                <span className="text-[10px] font-medium whitespace-nowrap">
                  {item.name}
                </span>
              </button>
            );
          })}
        </nav>

        <PostReaderModal
          post={selectedPost}
          isFavorite={selectedPost ? favorites.includes(selectedPost.id) : false}
          onClose={() => setSelectedPost(null)}
          onToggleFavorite={toggleFavorite}
          onCopy={copyPost}
        />
      </main>
    </div>
  );
}
