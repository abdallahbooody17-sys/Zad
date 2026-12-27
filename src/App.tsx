import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Bell,
  BellRing,
  BookMarked,
  BookOpen,
  BookText,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  Compass,
  Feather,
  Flame,
  Headphones,
  Heart,
  HeartHandshake,
  HelpCircle,
  House,
  LoaderCircle,
  LogOut,
  Moon,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ScrollText,
  Search,
  Settings,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  Trophy,
  UserRound,
  X,
} from 'lucide-react';
import { AuthScreen } from './components/AuthScreen';
import { AvatarCropModal } from './components/AvatarCropModal';
import {
  ConnectionStatusBadge,
  OfflineIndicator,
} from './components/OfflineIndicator';
import { PointsAndReferralCard } from './components/PointsAndReferralCard';
import { PostCard } from './components/PostCard';
import { PostReaderModal } from './components/PostReaderModal';
import { PrayerAndDateBanner } from './components/PrayerAndDateBanner';
import { PWAInstallButton } from './components/PWAInstallButton';
import { HomeBrandFooter } from './components/HomeBrandFooter';
import { OnboardingTourModal } from './components/OnboardingTourModal';
import { OpenInExternalBrowserBanner } from './components/OpenInExternalBrowserBanner';
import { PushPermissionPromptModal } from './components/PushPermissionPromptModal';
import { WelcomeModal } from './components/WelcomeModal';
import type { QuranSectionView } from './components/quran/QuranSection';
import { startFullQuranOfflineDownload } from './utils/quranOfflineDownload';

const AdminDashboard = lazy(() =>
  import('./components/AdminDashboard').then((m) => ({
    default: m.AdminDashboard,
  }))
);
const IslamicRemindersView = lazy(() =>
  import('./components/IslamicRemindersView').then((m) => ({
    default: m.IslamicRemindersView,
  }))
);
const NotificationSettingsView = lazy(() =>
  import('./components/NotificationSettingsView').then((m) => ({
    default: m.NotificationSettingsView,
  }))
);
const RareRecitationsView = lazy(() =>
  import('./components/RareRecitationsView').then((m) => ({
    default: m.RareRecitationsView,
  }))
);
const QuranSection = lazy(() =>
  import('./components/quran/QuranSection').then((m) => ({
    default: m.QuranSection,
  }))
);
const QuizSection = lazy(() =>
  import('./components/quiz/QuizSection').then((m) => ({
    default: m.QuizSection,
  }))
);
import { GuestUpgradeCard } from './components/GuestUpgradeCard';
import { RARE_RECITATIONS } from './utils/rareRecitations';
import { useOnboarding } from './hooks/useOnboarding';
import { useWebPush } from './hooks/useWebPush';
import { isSupabaseConfigured, supabase } from './lib/supabase';
import { useSurahAudioPlayer } from './utils/quranSurahPlayer';
import {
  initNotificationSoundUnlock,
  playCalmNotificationSound,
} from './utils/notificationSound';
import {
  clearOfflineSession,
  idbCountSyncItems,
  idbGetKV,
  idbSetKV,
  loadOfflineContent,
  loadOfflineDailyQuiz,
  loadOfflineGamification,
  loadOfflineQuizPack,
  loadOfflineSession,
  saveOfflineContent,
  saveOfflineDailyQuiz,
  saveOfflineGamification,
  saveOfflineQuizPack,
  saveOfflineSession,
  type QuizOfflinePack,
} from './utils/offlineDb';
import {
  applyOptimisticOfflinePoints,
  enqueueOfflineMutation,
  triggerOfflineSync,
} from './utils/offlineSync';
import {
  getGamificationStorageKey,
  getVisualProgressPercent,
  loadSavedGamificationSnapshot,
  reconcileGamificationSummary,
  saveGamificationSnapshot,
} from './utils/gamificationHelpers';
import {
  getLastPostReading,
  getLastQuranReading,
  type LastPostReadingProgress,
} from './utils/readingProgress';
import {
  getClientCairoDateString,
  loadSavedQuizSnapshot,
  mergeDailyQuizStates,
  saveQuizSnapshot,
} from './utils/quizStorage';
import {
  CATEGORIES,
  CONTENT_CATEGORIES,
  type AppTab,
  type ClientDailyQuizState,
  type ContentCategory,
  type GamificationSummary,
  type Notice,
  type Post,
  type Profile,
  type QuranReadingProgress,
  type SeedPostsResult,
} from './types';

const TASBIH_PHRASES = [
  'سبحان الله وبحمده',
  'أستغفر الله العظيم وأتوب إليه',
  'لا إله إلا الله وحده لا شريك له',
  'اللهم صلِّ وسلم على نبينا محمد',
];

const LIBRARY_PAGE_SIZE = 6;
const RARE_RECITATIONS_CATEGORY = 'تلاوات نادرة';

const lazySectionFallback = (
  <div className="min-h-[240px] rounded-[20px] border border-[#1d2722] bg-[#0d1210] flex flex-col items-center justify-center gap-2.5 p-6 text-center">
    <LoaderCircle size={24} className="animate-spin text-[#55c69a]" />
    <span className="text-[12px] text-[#9eb0a5]">جارٍ تحميل القسم...</span>
  </div>
);

const ARABIC_DIGITS = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
function toArDigits(n: number): string {
  return String(n).replace(/\d/g, (d) => ARABIC_DIGITS[Number(d)] ?? d);
}

function dedupeSortNotices(list: Notice[]): Notice[] {
  const map = new Map<string, Notice>();
  for (const item of list) {
    if (!item || typeof item.id !== 'string' || !item.id.trim()) continue;
    const existing = map.get(item.id);
    if (!existing || (!item.isSample && existing.isSample)) {
      map.set(item.id, item);
    }
  }
  return Array.from(map.values()).sort((a, b) => {
    const ta = new Date(a.created_at || 0).getTime();
    const tb = new Date(b.created_at || 0).getTime();
    if (tb !== ta) return tb - ta;
    return b.id.localeCompare(a.id);
  });
}

function getLibraryCategoryMeta(cat: ContentCategory): {
  icon: React.ReactNode;
  iconBoxClass: string;
} {
  switch (cat) {
    case 'أدعية':
      return {
        icon: <HeartHandshake size={21} />,
        iconBoxClass: 'bg-[#173326] border-[#2e634a] text-[#55c69a]',
      };
    case 'أذكار':
      return {
        icon: <Sparkles size={21} />,
        iconBoxClass: 'bg-[#221d12] border-[#544626] text-[#d9bd7e]',
      };
    case 'استغفار':
      return {
        icon: <RotateCcw size={21} />,
        iconBoxClass: 'bg-[#162d24] border-[#2b5846] text-[#7ad4ac]',
      };
    case 'آيات قرآنية':
      return {
        icon: <BookText size={21} />,
        iconBoxClass: 'bg-[#231d11] border-[#5b4b28] text-[#e7ca88]',
      };
    case 'أحاديث':
      return {
        icon: <ScrollText size={21} />,
        iconBoxClass: 'bg-[#182e24] border-[#315d49] text-[#8be0b8]',
      };
    case 'قصص الأنبياء':
      return {
        icon: <Compass size={21} />,
        iconBoxClass: 'bg-[#211b10] border-[#524323] text-[#d6ba78]',
      };
    case 'قصص القرآن والعبر':
      return {
        icon: <BookMarked size={21} />,
        iconBoxClass: 'bg-[#183026] border-[#2f5b47] text-[#66cf9e]',
      };
    case 'خواطر إيمانية':
    default:
      return {
        icon: <Feather size={21} />,
        iconBoxClass: 'bg-[#1f1b13] border-[#4b3e24] text-[#cbb075]',
      };
  }
}

const PUSH_PROMPT_DISMISSED_KEY = 'zad_push_prompt_dismissed_v1';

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
  const [libraryPage, setLibraryPage] = useState(1);

  const [favorites, setFavorites] = useState<string[]>([]);
  const [readNoticeIds, setReadNoticeIds] = useState<string[]>([]);
  const [selectedPost, setSelectedPost] = useState<Post | null>(null);
  const [lastPostRead, setLastPostRead] =
    useState<LastPostReadingProgress | null>(null);
  const [lastQuranRead, setLastQuranRead] =
    useState<QuranReadingProgress | null>(null);

  const [tasbihIndex, setTasbihIndex] = useState(0);
  const [tasbihCount, setTasbihCount] = useState(0);

  const [editingName, setEditingName] = useState('');
  const [savingName, setSavingName] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [pendingAvatarFile, setPendingAvatarFile] = useState<File | null>(null);

  const [gamification, setGamification] = useState<GamificationSummary | null>(
    null
  );
  const [gamificationLoading, setGamificationLoading] = useState(false);
  const [dailyQuiz, setDailyQuiz] = useState<ClientDailyQuizState | null>(null);
  const [dailyQuizLoading, setDailyQuizLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<string | null>(null);
  const [showWelcomeModal, setShowWelcomeModal] = useState(false);
  const [showPushPromptModal, setShowPushPromptModal] = useState(false);
  const [showNotificationSettings, setShowNotificationSettings] =
    useState(false);
  const [quranInitialJump, setQuranInitialJump] = useState<{
    surah: number;
    ayah?: number;
  } | null>(null);
  const [quranOpenAudioNonce, setQuranOpenAudioNonce] = useState(0);
  const [quranActiveView, setQuranActiveView] = useState<QuranSectionView>('home');
  const surahPlayer = useSurahAudioPlayer();

  const authSourceRef = useRef<
    'none' | 'supabase' | 'member-cookie' | 'admin-cookie' | 'guest-cookie'
  >('none');
  const explicitSignOutRef = useRef(false);
  const avatarInputRef = useRef<HTMLInputElement>(null);
  const knownNoticeIdsRef = useRef<Set<string>>(new Set());
  const noticesInitializedRef = useRef(false);
  const deletedNoticeIdsRef = useRef<Set<string>>(new Set());
  const contentReqSeqRef = useRef(0);
  const contentEtagRef = useRef<string | null>(null);
  const contentEtagScopeRef = useRef<string | null>(null);
  const lastContentSyncAtRef = useRef<number>(0);
  const contentInFlightRef = useRef<{
    key: string;
    promise: Promise<{
      ok: boolean;
      posts: Post[];
      notices: Notice[];
      source?: string;
      error?: string;
    }>;
  } | null>(null);
  const realtimeSubscribedRef = useRef<boolean>(false);
  const realtimeContentTimerRef = useRef<number | null>(null);
  const lastTrackedUserIdRef = useRef<string | null>(null);
  const knownPostIdsRef = useRef<Set<string>>(new Set());
  const postsInitializedRef = useRef(false);
  const quizReqSeqRef = useRef(0);
  const quizMutationEpochRef = useRef(0);
  const gamificationReqSeqRef = useRef(0);
  const dailyQuizLoadedKeyRef = useRef<string | null>(null);
  const dailyQuizInFlightRef = useRef<{ key: string; promise: Promise<void> } | null>(null);
  const lastFocusSyncAtRef = useRef<number>(0);

  const adminTokenRef = useRef<string | null>(adminToken);
  adminTokenRef.current = adminToken;
  const memberTokenRef = useRef<string | null>(memberToken);
  memberTokenRef.current = memberToken;
  const sessionUserIdRef = useRef<string | null>(sessionUser?.id ?? null);
  sessionUserIdRef.current = sessionUser?.id ?? null;
  const profileRoleRef = useRef<Profile['role'] | undefined>(profile?.role);
  profileRoleRef.current = profile?.role;
  const dailyQuizRef = useRef<ClientDailyQuizState | null>(dailyQuiz);
  dailyQuizRef.current = dailyQuiz;
  const postsRef = useRef<Post[]>(posts);
  postsRef.current = posts;
  const hasDatabasePostsRef = useRef<boolean>(hasDatabasePosts);
  hasDatabasePostsRef.current = hasDatabasePosts;
  const postsLengthRef = useRef<number>(posts.length);
  postsLengthRef.current = posts.length;
  const noticesRef = useRef<Notice[]>(notices);
  noticesRef.current = notices;

  const getUserAuthHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    const activeMemberToken = memberTokenRef.current;
    if (activeMemberToken) {
      return {
        Authorization: `Bearer ${activeMemberToken}`,
        'X-Requested-With': 'XMLHttpRequest',
      };
    }
    const activeAdminToken = adminTokenRef.current;
    if (activeAdminToken) {
      return {
        Authorization: `Bearer ${activeAdminToken}`,
        'X-Requested-With': 'XMLHttpRequest',
      };
    }
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        return {
          Authorization: `Bearer ${accessToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        };
      }
    }
    return { 'X-Requested-With': 'XMLHttpRequest' };
  }, []);

  const webPush = useWebPush(
    sessionUser?.phone || sessionUser?.id || null,
    getUserAuthHeaders
  );

  const onboarding = useOnboarding({
    userId: sessionUser?.id ?? null,
    getAuthHeaders: getUserAuthHeaders,
    showWelcomeModal,
    isModalBlocked: Boolean(
      selectedPost || pendingAvatarFile || showPushPromptModal
    ),
  });

  const isGuest = profile?.role === 'guest';
  const isPasscodeAdmin = Boolean(adminToken) && !isGuest;
  const isAdmin = !isGuest && (isPasscodeAdmin || profile?.role === 'admin');

  const showToast = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    try {
      if (sessionStorage.getItem('zad_pwa_updated_notice') === '1') {
        sessionStorage.removeItem('zad_pwa_updated_notice');
        showToast('تم تحديث منصة زاد المسلم إلى أحدث إصدار تلقائياً');
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }, [showToast]);

  useEffect(() => {
    return initNotificationSoundUnlock();
  }, []);

  // Warm the full 604-page Quran & Uthmani fonts into IndexedDB/Cache Storage in the background
  useEffect(() => {
    const triggerWarmup = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void startFullQuranOfflineDownload({ silentIfOffline: true });
    };
    const timer = window.setTimeout(triggerWarmup, 3500);
    window.addEventListener('online', triggerWarmup);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('online', triggerWarmup);
    };
  }, []);

  const dismissPushPrompt = useCallback(() => {
    try {
      window.localStorage.setItem(PUSH_PROMPT_DISMISSED_KEY, '1');
    } catch {
      // Ignore localStorage write errors
    }
    setShowPushPromptModal(false);
  }, []);

  useEffect(() => {
    if (!sessionUser || loading) return;
    if (
      showWelcomeModal ||
      onboarding.isOpen ||
      selectedPost ||
      pendingAvatarFile ||
      showNotificationSettings
    ) {
      return;
    }
    if (webPush.loading || webPush.isSubscribed) return;
    if (webPush.permission !== 'default') return;
    if (!webPush.supported && !webPush.isIOSNeedsInstall) return;

    let dismissed = false;
    try {
      dismissed = window.localStorage.getItem(PUSH_PROMPT_DISMISSED_KEY) === '1';
    } catch {
      dismissed = false;
    }
    if (dismissed) return;

    const timer = window.setTimeout(() => {
      setShowPushPromptModal(true);
    }, 2200);
    return () => window.clearTimeout(timer);
  }, [
    sessionUser,
    loading,
    showWelcomeModal,
    onboarding.isOpen,
    selectedPost,
    pendingAvatarFile,
    showNotificationSettings,
    webPush.loading,
    webPush.isSubscribed,
    webPush.permission,
    webPush.supported,
    webPush.isIOSNeedsInstall,
  ]);

  const refreshContinueReading = useCallback((userKey: string) => {
    setLastPostRead(getLastPostReading(userKey));
    setLastQuranRead(getLastQuranReading(userKey));
  }, []);

  useEffect(() => {
    const userKey = sessionUser?.id ?? 'guest';
    if (lastTrackedUserIdRef.current !== userKey) {
      lastTrackedUserIdRef.current = userKey;
      noticesInitializedRef.current = false;
      knownNoticeIdsRef.current = new Set();
      deletedNoticeIdsRef.current = new Set();
      postsInitializedRef.current = false;
      knownPostIdsRef.current = new Set();
    }

    let active = true;
    try {
      const savedFavs = localStorage.getItem(`zad_favorites_${userKey}`);
      if (savedFavs) {
        setFavorites(JSON.parse(savedFavs));
      } else {
        setFavorites([]);
      }

      const savedRead = localStorage.getItem(`zad_read_notices_${userKey}`);
      if (savedRead) {
        setReadNoticeIds(JSON.parse(savedRead));
      } else {
        setReadNoticeIds([]);
      }

      const savedTasbih = localStorage.getItem(`zad_tasbih_${userKey}`);
      if (savedTasbih) {
        const parsed = JSON.parse(savedTasbih);
        setTasbihCount(Number(parsed.count) || 0);
        setTasbihIndex(Number(parsed.index) || 0);
      }
    } catch {
      // Ignore storage parsing issues
    }

    // Hydrate from IndexedDB as well so offline cold starts always retain state
    void (async () => {
      const [idbFavs, idbRead, idbTasbih] = await Promise.all([
        idbGetKV<string[]>(`favorites:${userKey}`),
        idbGetKV<string[]>(`read_notices:${userKey}`),
        idbGetKV<{ count: number; index: number }>(`tasbih:${userKey}`),
      ]);
      if (!active) return;
      if (Array.isArray(idbFavs) && idbFavs.length > 0) {
        setFavorites((prev) => Array.from(new Set([...prev, ...idbFavs])));
      }
      if (Array.isArray(idbRead) && idbRead.length > 0) {
        setReadNoticeIds((prev) => Array.from(new Set([...prev, ...idbRead])));
      }
      if (idbTasbih && typeof idbTasbih.count === 'number') {
        setTasbihCount((prev) => (prev > 0 ? prev : idbTasbih.count));
        setTasbihIndex((prev) => (prev > 0 ? prev : Number(idbTasbih.index) || 0));
      }
    })();

    refreshContinueReading(userKey);
    return () => {
      active = false;
    };
  }, [sessionUser?.id, refreshContinueReading]);

  const loadProfile = useCallback(
    async (userId: string) => {
      let profileData: Profile | null = null;
      let metaFullName: string | null = null;
      let metaAvatar: string | null = null;
      let metaPhone: string | undefined;
      let metaEmail = '';

      if (supabase) {
        const { data, error } = await supabase
          .from('profiles')
          .select('id, email, phone, full_name, avatar_url, role, created_at')
          .eq('id', userId)
          .maybeSingle();

        if (!error && data) {
          profileData = data as Profile;
        } else if (error) {
          const { data: legacyData } = await supabase
            .from('profiles')
            .select('id, email, phone, full_name, role, created_at')
            .eq('id', userId)
            .maybeSingle();
          if (legacyData) {
            profileData = legacyData as Profile;
          }
        }

        const missingName =
          !profileData?.full_name ||
          !profileData.full_name.trim() ||
          profileData.full_name.trim() === 'عضو زاد المسلم' ||
          profileData.full_name.trim() === 'مستخدم زاد المسلم';
        const missingAvatar = !profileData?.avatar_url;

        if (!profileData || missingName || missingAvatar) {
          try {
            const { data: userRes } = await supabase.auth.getUser();
            const meta = (userRes.user?.user_metadata || {}) as Record<
              string,
              unknown
            >;
            if (typeof meta.full_name === 'string' && meta.full_name.trim()) {
              metaFullName = meta.full_name.trim();
            }
            if (typeof meta.avatar_url === 'string' && meta.avatar_url) {
              metaAvatar = meta.avatar_url;
            }
            if (typeof meta.phone === 'string' && meta.phone.trim()) {
              metaPhone = meta.phone.trim();
            }
            metaEmail = metaPhone || userRes.user?.email || '';
          } catch {
            // Non-fatal
          }
        }
      }

      // Also check server /api/auth/session or offline cache so real name & avatar are never lost
      const needsServerFallback =
        !profileData ||
        !profileData.full_name?.trim() ||
        !profileData.avatar_url;
      if (needsServerFallback) {
        try {
          const headers = await getUserAuthHeaders();
          const res = await fetch('/api/auth/session', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
          });
          if (res.ok) {
            const sData = (await res.json()) as {
              authenticated?: boolean;
              user?: Profile;
            };
            if (sData.authenticated && sData.user) {
              if (!profileData) {
                profileData = sData.user;
              } else {
                if (
                  (!profileData.full_name || !profileData.full_name.trim()) &&
                  sData.user.full_name?.trim()
                ) {
                  profileData = {
                    ...profileData,
                    full_name: sData.user.full_name.trim(),
                  };
                }
                if (!profileData.avatar_url && sData.user.avatar_url) {
                  profileData = {
                    ...profileData,
                    avatar_url: sData.user.avatar_url,
                  };
                }
              }
            }
          }
        } catch {
          // Ignore network failure during fallback
        }
      }

      if (!profileData && (metaFullName || metaAvatar || metaEmail)) {
        profileData = {
          id: userId,
          email: metaEmail,
          phone: metaPhone,
          full_name: metaFullName,
          avatar_url: metaAvatar,
          role: 'member',
        };
      } else if (profileData) {
        if (
          (!profileData.full_name || !profileData.full_name.trim()) &&
          metaFullName
        ) {
          profileData = { ...profileData, full_name: metaFullName };
        }
        if (!profileData.avatar_url && metaAvatar) {
          profileData = { ...profileData, avatar_url: metaAvatar };
        }
      }

      const offlineSnap = await loadOfflineSession().catch(() => null);
      if (offlineSnap?.user?.id === userId && offlineSnap.profile) {
        if (!profileData) {
          profileData = offlineSnap.profile;
        } else {
          if (
            (!profileData.full_name || !profileData.full_name.trim()) &&
            offlineSnap.profile.full_name?.trim()
          ) {
            profileData = {
              ...profileData,
              full_name: offlineSnap.profile.full_name.trim(),
            };
          }
          if (!profileData.avatar_url && offlineSnap.profile.avatar_url) {
            profileData = {
              ...profileData,
              avatar_url: offlineSnap.profile.avatar_url,
            };
          }
        }
      }

      if (profileData) {
        setProfile((prev) => {
          if (!prev || prev.id !== profileData!.id) return profileData;
          return {
            ...prev,
            ...profileData,
            full_name:
              profileData!.full_name?.trim() || prev.full_name || null,
            avatar_url: profileData!.avatar_url || prev.avatar_url || null,
          };
        });
        setEditingName(profileData.full_name ?? '');
      }
      return profileData;
    },
    [getUserAuthHeaders]
  );

  const applyFetchedNotices = useCallback(
    (
      incomingNotices: Notice[],
      options?: { authoritative?: boolean; isCache?: boolean; merge?: boolean }
    ): { alerted: boolean; resolved: Notice[] } => {
      const deletedSet = deletedNoticeIdsRef.current;
      const cleanedIncoming = dedupeSortNotices(
        incomingNotices.filter((n) => n && n.id && !deletedSet.has(n.id))
      );
      const isSampleNotice = (n: Notice) =>
        Boolean(n.isSample) || n.id === 'notice-starter-1';

      const prevReal = noticesRef.current.filter(
        (n) => !isSampleNotice(n) && !deletedSet.has(n.id)
      );
      const incomingReal = cleanedIncoming.filter((n) => !isSampleNotice(n));

      let nextNotices: Notice[];
      if (options?.merge) {
        const merged = dedupeSortNotices([...incomingReal, ...prevReal]);
        nextNotices = merged.length > 0 ? merged : cleanedIncoming;
      } else if (!options?.authoritative) {
        // Non-authoritative or cache/fallback response must never wipe existing real notices
        if (incomingReal.length === 0 && prevReal.length > 0) {
          nextNotices = prevReal;
        } else if (prevReal.length > 0 && incomingReal.length > 0) {
          nextNotices = dedupeSortNotices([...incomingReal, ...prevReal]);
        } else {
          nextNotices = cleanedIncoming;
        }
      } else {
        // Authoritative backend read: keep clean DB/store notices (or starter if DB truly empty)
        nextNotices = incomingReal.length > 0 ? incomingReal : cleanedIncoming;
      }

      let alerted = false;
      const nextReal = nextNotices.filter((n) => !isSampleNotice(n));
      if (noticesInitializedRef.current && !options?.isCache) {
        const fresh = nextReal.filter(
          (n) => !knownNoticeIdsRef.current.has(n.id)
        );
        if (fresh.length > 0) {
          showToast(`إشعار جديد: ${fresh[0].title}`);
          playCalmNotificationSound();
          alerted = true;
        }
      }

      if (nextNotices.length > 0 || options?.authoritative) {
        noticesInitializedRef.current = true;
      }

      if (options?.authoritative) {
        knownNoticeIdsRef.current = new Set(nextReal.map((n) => n.id));
      } else {
        const unionSet = new Set(knownNoticeIdsRef.current);
        for (const n of nextReal) {
          if (!deletedSet.has(n.id)) unionSet.add(n.id);
        }
        knownNoticeIdsRef.current = unionSet;
      }

      noticesRef.current = nextNotices;
      setNotices(nextNotices);
      return { alerted, resolved: nextNotices };
    },
    [showToast]
  );

  const applyFetchedPosts = useCallback(
    (incomingPosts: Post[], hasDb: boolean, alertIfNew: boolean) => {
      const publishedCustom = incomingPosts.filter(
        (p) => p.is_published !== false && !p.isSample
      );
      if (postsInitializedRef.current) {
        if (alertIfNew) {
          const fresh = publishedCustom.filter(
            (p) => !knownPostIdsRef.current.has(p.id)
          );
          if (fresh.length > 0) {
            showToast(`منشور جديد في ${fresh[0].category}: ${fresh[0].title}`);
            playCalmNotificationSound();
          }
        }
      } else if (incomingPosts.length > 0) {
        postsInitializedRef.current = true;
      }
      knownPostIdsRef.current = new Set(publishedCustom.map((p) => p.id));
      postsRef.current = incomingPosts;
      hasDatabasePostsRef.current = hasDb;
      postsLengthRef.current = incomingPosts.length;
      setPosts(incomingPosts);
      setHasDatabasePosts(hasDb);
    },
    [showToast]
  );

  const getContentScopeKey = useCallback(() => {
    const role = profileRoleRef.current;
    const roleBucket =
      role === 'guest' ? 'guest' : role === 'admin' ? 'admin' : 'member';
    return `${roleBucket}:${sessionUserIdRef.current || 'anon'}`;
  }, []);

  const loadContent = useCallback(
    async (
      overrideToken?: string | null,
      options?: { silent?: boolean; force?: boolean }
    ): Promise<{
      ok: boolean;
      posts: Post[];
      notices: Notice[];
      source?: string;
      error?: string;
    }> => {
      const silent = Boolean(options?.silent);
      const isForced = Boolean(options?.force) || !silent || overrideToken !== undefined;
      const scopeKey = getContentScopeKey();

      // Never reuse an ETag across different user/role scopes (guest vs member vs admin)
      if (contentEtagScopeRef.current !== scopeKey) {
        contentEtagScopeRef.current = scopeKey;
        contentEtagRef.current = null;
      }

      const inFlightKey = `${scopeKey}:${overrideToken !== undefined ? 'override' : 'default'}`;
      if (!isForced && contentInFlightRef.current?.key === inFlightKey) {
        return contentInFlightRef.current.promise;
      }

      const runLoad = async (): Promise<{
        ok: boolean;
        posts: Post[];
        notices: Notice[];
        source?: string;
        error?: string;
      }> => {
      const reqSeq = ++contentReqSeqRef.current;

      // Hydrate from IndexedDB first if posts or notices are currently empty
      if (postsLengthRef.current === 0 || noticesRef.current.length === 0) {
        const cached = await loadOfflineContent();
        if (reqSeq !== contentReqSeqRef.current) {
          return { ok: false, posts: [], notices: [] };
        }
        if (cached && cached.posts.length > 0) {
          if (postsLengthRef.current === 0) {
            applyFetchedPosts(cached.posts, cached.hasDatabasePosts, false);
          }
          if (
            !contentEtagRef.current &&
            cached.etag &&
            cached.etagScope === scopeKey
          ) {
            contentEtagRef.current = cached.etag;
          }
          if (Array.isArray(cached.notices) && cached.notices.length > 0) {
            applyFetchedNotices(cached.notices, { isCache: true, authoritative: false });
          }
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        const cached = await loadOfflineContent();
        if (reqSeq !== contentReqSeqRef.current) {
          return { ok: false, posts: [], notices: [] };
        }
        if (cached && cached.posts.length > 0) {
          applyFetchedPosts(cached.posts, cached.hasDatabasePosts, false);
          const { resolved } = applyFetchedNotices(cached.notices || [], {
            isCache: true,
            authoritative: false,
          });
          return {
            ok: true,
            posts: cached.posts,
            notices: resolved,
            source: 'offline-idb',
          };
        }
      }

      const tokenToUse =
        overrideToken !== undefined ? overrideToken : adminTokenRef.current;

      let adminHeadersToUse: Record<string, string> | null = null;
      if (tokenToUse) {
        adminHeadersToUse = {
          Authorization: `Bearer ${tokenToUse}`,
          'X-Requested-With': 'XMLHttpRequest',
        };
      } else if (profileRoleRef.current === 'admin' && supabase) {
        const { data } = await supabase.auth.getSession();
        if (reqSeq !== contentReqSeqRef.current) {
          return { ok: false, posts: [], notices: [] };
        }
        if (data.session?.access_token) {
          adminHeadersToUse = {
            Authorization: `Bearer ${data.session.access_token}`,
            'X-Requested-With': 'XMLHttpRequest',
          };
        }
      }

      if (adminHeadersToUse) {
        try {
          let res = await fetch('/api/admin/posts', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: adminHeadersToUse,
          });
          if (reqSeq !== contentReqSeqRef.current) {
            return { ok: false, posts: [], notices: [] };
          }
          if (res.status === 401 && tokenToUse) {
            const sessionRes = await fetch('/api/auth/session', {
              credentials: 'same-origin',
              cache: 'no-store',
              headers: { 'X-Requested-With': 'XMLHttpRequest' },
            }).catch(() => null);
            if (reqSeq !== contentReqSeqRef.current) {
              return { ok: false, posts: [], notices: [] };
            }
            const sessionData = sessionRes?.ok
              ? ((await sessionRes.json().catch(() => ({}))) as {
                  authenticated?: boolean;
                  role?: string;
                  token?: string;
                })
              : null;
            if (
              sessionData?.authenticated &&
              sessionData.role === 'admin' &&
              sessionData.token &&
              sessionData.token !== tokenToUse
            ) {
              setAdminToken(sessionData.token);
              res = await fetch('/api/admin/posts', {
                credentials: 'same-origin',
                cache: 'no-store',
                headers: {
                  Authorization: `Bearer ${sessionData.token}`,
                  'X-Requested-With': 'XMLHttpRequest',
                },
              });
              if (reqSeq !== contentReqSeqRef.current) {
                return { ok: false, posts: [], notices: [] };
              }
            } else {
              setAdminToken(null);
              setSessionUser(null);
              setProfile(null);
              const errMsg = 'انتهت جلسة الإدارة، يرجى إعادة إدخال رمز المرور.';
              if (!silent) showToast(errMsg);
              return { ok: false, posts: [], notices: [], error: errMsg };
            }
          }
          if (res.ok) {
            const payload = (await res.json()) as {
              posts?: Post[];
              notices?: Notice[];
              hasDatabasePosts?: boolean;
              noticesAuthoritative?: boolean;
              source?: string;
            };
            if (reqSeq !== contentReqSeqRef.current) {
              return { ok: false, posts: [], notices: [] };
            }
            const list = payload.posts ?? [];
            const noticeList = payload.notices ?? [];
            const hasDb =
              typeof payload.hasDatabasePosts === 'boolean'
                ? payload.hasDatabasePosts
                : list.some((p) => !p.isSample);
            const { alerted: alertedNotice, resolved: resolvedNotices } =
              applyFetchedNotices(noticeList, {
                authoritative: payload.noticesAuthoritative !== false,
              });
            if (list.length > 0 || postsLengthRef.current === 0) {
              applyFetchedPosts(list, hasDb, !alertedNotice && silent);
            }
            if (list.length > 0) {
              void saveOfflineContent({
                posts: list,
                notices: resolvedNotices,
                hasDatabasePosts: hasDb,
                savedAt: new Date().toISOString(),
              });
            }
            return {
              ok: true,
              posts: list,
              notices: resolvedNotices,
              source: payload.source,
            };
          }
          // Fall through cleanly to /api/content so public Library, Adhkar & Prophet Stories stay intact
        } catch {
          // Fall through to /api/content on network interruption
        }
      }

      if (reqSeq !== contentReqSeqRef.current) {
        return { ok: false, posts: [], notices: [] };
      }

      // Unified public/member server feed (passes Supabase JWT if available so notifications RLS succeeds)
      let publicHeaders: Record<string, string> = {
        'X-Requested-With': 'XMLHttpRequest',
      };
      let hasSupabaseJwt = false;
      if (supabase) {
        const { data } = await supabase.auth
          .getSession()
          .catch(() => ({ data: { session: null } }));
        if (reqSeq !== contentReqSeqRef.current) {
          return { ok: false, posts: [], notices: [] };
        }
        if (data.session?.access_token) {
          hasSupabaseJwt = true;
          publicHeaders = {
            ...publicHeaders,
            Authorization: `Bearer ${data.session.access_token}`,
          };
        }
      }

      try {
        const canSendEtag =
          !isForced &&
          Boolean(contentEtagRef.current) &&
          contentEtagScopeRef.current === scopeKey &&
          postsRef.current.length > 0;
        if (canSendEtag && contentEtagRef.current) {
          publicHeaders = {
            ...publicHeaders,
            'If-None-Match': contentEtagRef.current,
          };
        }

        const res = await fetch('/api/content', {
          credentials: 'same-origin',
          cache: 'no-cache',
          headers: publicHeaders,
        });
        if (reqSeq !== contentReqSeqRef.current) {
          return { ok: false, posts: [], notices: [] };
        }
        if (res.status === 304 && postsRef.current.length > 0) {
          const freshEtag = res.headers.get('ETag');
          if (freshEtag) {
            contentEtagRef.current = freshEtag;
            contentEtagScopeRef.current = scopeKey;
          }
          lastContentSyncAtRef.current = Date.now();
          // Do NOT overwrite posts, notices, or IndexedDB on 304
          return {
            ok: true,
            posts: postsRef.current,
            notices: noticesRef.current,
            source: 'not-modified',
          };
        }
        if (res.ok) {
          const payload = (await res.json()) as {
            posts?: Post[];
            notices?: Notice[];
            hasDatabasePosts?: boolean;
            noticesAuthoritative?: boolean;
            source?: string;
          };
          if (reqSeq !== contentReqSeqRef.current) {
            return { ok: false, posts: [], notices: [] };
          }
          const list = payload.posts ?? [];
          const noticeList = payload.notices ?? [];
          const hasDb =
            typeof payload.hasDatabasePosts === 'boolean'
              ? payload.hasDatabasePosts
              : list.some((p) => !p.isSample);
          const { alerted: alertedNotice, resolved: resolvedNotices } =
            applyFetchedNotices(noticeList, {
              authoritative: Boolean(payload.noticesAuthoritative),
            });
          applyFetchedPosts(list, hasDb, !alertedNotice);
          const responseEtag = res.headers.get('ETag');
          contentEtagRef.current = responseEtag || null;
          contentEtagScopeRef.current = scopeKey;
          lastContentSyncAtRef.current = Date.now();
          if (list.length > 0) {
            void saveOfflineContent({
              posts: list,
              notices: resolvedNotices,
              hasDatabasePosts: hasDb,
              savedAt: new Date().toISOString(),
              etag: responseEtag || null,
              etagScope: responseEtag ? scopeKey : null,
            });
          }
          return {
            ok: true,
            posts: list,
            notices: resolvedNotices,
            source: payload.source,
          };
        }
      } catch {
        // Fall through to direct Supabase client or IndexedDB offline cache
      }

      if (reqSeq !== contentReqSeqRef.current) {
        return { ok: false, posts: [], notices: [] };
      }

      if (isSupabaseConfigured && supabase) {
        try {
          if (!hasSupabaseJwt) {
            const { data: sessCheck } = await supabase.auth
              .getSession()
              .catch(() => ({ data: { session: null } }));
            hasSupabaseJwt = Boolean(sessCheck.session?.access_token);
          }
          const [{ data: postsData, error: pErr }, noticesRes] =
            await Promise.all([
              supabase
                .from('posts')
                .select('*')
                .eq('is_published', true)
                .order('created_at', { ascending: false }),
              hasSupabaseJwt
                ? supabase
                    .from('notifications')
                    .select('*')
                    .order('created_at', { ascending: false })
                    .limit(50)
                : Promise.resolve({ data: null, error: { message: 'anon_skip_rls' } }),
            ]);

          if (reqSeq !== contentReqSeqRef.current) {
            return { ok: false, posts: [], notices: [] };
          }

          if (!pErr) {
            const list = (postsData ?? []) as Post[];
            const canApplyNotices =
              hasSupabaseJwt && !noticesRes.error && Array.isArray(noticesRes.data);
            const rawNotices = canApplyNotices
              ? (noticesRes.data as Notice[])
              : [];
            const noticeOutcome = canApplyNotices
              ? applyFetchedNotices(rawNotices, { authoritative: true })
              : { alerted: false, resolved: noticesRef.current };
            applyFetchedPosts(list, list.length > 0, !noticeOutcome.alerted);
            if (list.length > 0) {
              const cachedExisting = canApplyNotices
                ? null
                : await loadOfflineContent().catch(() => null);
              const noticesToSave = canApplyNotices
                ? noticeOutcome.resolved
                : noticesRef.current.length > 0
                ? noticesRef.current
                : cachedExisting?.notices ?? [];
              void saveOfflineContent({
                posts: list,
                notices: noticesToSave,
                hasDatabasePosts: list.length > 0,
                savedAt: new Date().toISOString(),
              });
            }
            return {
              ok: true,
              posts: list,
              notices: noticeOutcome.resolved,
              source: 'supabase-client',
            };
          }
        } catch {
          // Fall back to IndexedDB
        }
      }

      if (reqSeq !== contentReqSeqRef.current) {
        return { ok: false, posts: [], notices: [] };
      }

      const offlineFallback = await loadOfflineContent();
      if (reqSeq !== contentReqSeqRef.current) {
        return { ok: false, posts: [], notices: [] };
      }
      if (offlineFallback && offlineFallback.posts.length > 0) {
        applyFetchedPosts(offlineFallback.posts, offlineFallback.hasDatabasePosts, false);
        const { resolved } = applyFetchedNotices(offlineFallback.notices || [], {
          isCache: true,
          authoritative: false,
        });
        return {
          ok: true,
          posts: offlineFallback.posts,
          notices: resolved,
          source: 'offline-idb',
        };
      }

      return {
        ok: false,
        posts: [],
        notices: [],
        error: 'تعذر الاتصال بالخادم لتحديث المحتوى.',
      };
      };

      const task = runLoad();
      if (!isForced) {
        contentInFlightRef.current = { key: inFlightKey, promise: task };
      }
      try {
        return await task;
      } finally {
        if (contentInFlightRef.current?.promise === task) {
          contentInFlightRef.current = null;
        }
      }
    },
    [applyFetchedNotices, applyFetchedPosts, getContentScopeKey, showToast]
  );

  useEffect(() => {
    let active = true;

    async function restoreSession() {
      let restored = false;
      let sessionCheckHadNetworkFailure =
        typeof navigator !== 'undefined' && !navigator.onLine;

      if (isSupabaseConfigured && supabase) {
        try {
          const { data } = await supabase.auth.getSession();
          if (!active) return;
          const user = data.session?.user;
          if (user) {
            authSourceRef.current = 'supabase';
            const meta = (user.user_metadata || {}) as Record<string, unknown>;
            const phone =
              typeof meta.phone === 'string' ? meta.phone : user.phone || undefined;
            const fullName =
              typeof meta.full_name === 'string' ? meta.full_name : null;
            const metaAvatar =
              typeof meta.avatar_url === 'string' ? meta.avatar_url : null;

            const userSnap = { id: user.id, email: phone || user.email || '', phone };
            setSessionUser(userSnap);
            const loadedProfile = await loadProfile(user.id).catch(() => null);
            let finalProfile = loadedProfile;
            if (!finalProfile && active) {
              const offlineSnap = await loadOfflineSession();
              if (offlineSnap?.user?.id === user.id && offlineSnap.profile) {
                finalProfile = offlineSnap.profile;
              } else {
                finalProfile = {
                  id: user.id,
                  email: phone || user.email || '',
                  phone,
                  full_name: fullName,
                  avatar_url: metaAvatar,
                  role: 'member',
                };
              }
              setProfile(finalProfile);
              setEditingName(finalProfile.full_name ?? '');
            }
            void saveOfflineSession({
              user: userSnap,
              profile: finalProfile,
              authSource: 'supabase',
              savedAt: new Date().toISOString(),
            });
            await loadContent(null);
            restored = true;
          }
        } catch {
          sessionCheckHadNetworkFailure = true;
        }
      }

      if (!restored && !sessionCheckHadNetworkFailure) {
        try {
          const res = await fetch('/api/auth/session', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers: { 'X-Requested-With': 'XMLHttpRequest' },
          });
          if (res.ok && active) {
            const data = (await res.json()) as {
              authenticated?: boolean;
              role?: 'admin' | 'member' | 'guest';
              token?: string;
              user?: Profile;
            };
            if (data.authenticated && data.role === 'admin' && data.token) {
              authSourceRef.current = 'admin-cookie';
              memberTokenRef.current = null;
              adminTokenRef.current = data.token;
              profileRoleRef.current = 'admin';
              const adminUser = { id: 'passcode-admin', email: 'إدارة زاد المسلم' };
              const adminProfile: Profile = {
                id: 'passcode-admin',
                email: 'إدارة زاد المسلم',
                full_name: 'مدير المنصة',
                role: 'admin',
              };
              setMemberToken(null);
              setAdminToken(data.token);
              setSessionUser(adminUser);
              setProfile(adminProfile);
              void saveOfflineSession({
                user: adminUser,
                profile: adminProfile,
                authSource: 'admin-cookie',
                savedAt: new Date().toISOString(),
              });
              await loadContent(data.token);
              restored = true;
            } else if (
              data.authenticated &&
              data.role === 'guest' &&
              data.user &&
              data.token
            ) {
              authSourceRef.current = 'guest-cookie';
              adminTokenRef.current = null;
              memberTokenRef.current = data.token;
              profileRoleRef.current = 'guest';
              const guestUser = {
                id: data.user.id,
                email: data.user.email,
              };
              setAdminToken(null);
              setMemberToken(data.token);
              setSessionUser(guestUser);
              setProfile(data.user);
              setEditingName(data.user.full_name ?? 'زائر');
              void saveOfflineSession({
                user: guestUser,
                profile: data.user,
                authSource: 'guest-cookie',
                savedAt: new Date().toISOString(),
              });
              await loadContent(null);
              restored = true;
            } else if (
              data.authenticated &&
              data.role === 'member' &&
              data.user &&
              data.token
            ) {
              authSourceRef.current = 'member-cookie';
              adminTokenRef.current = null;
              memberTokenRef.current = data.token;
              profileRoleRef.current = data.user.role;
              const memberUser = {
                id: data.user.id,
                email: data.user.email,
                phone: data.user.phone ?? undefined,
              };
              setAdminToken(null);
              setMemberToken(data.token);
              setSessionUser(memberUser);
              setProfile(data.user);
              setEditingName(data.user.full_name ?? '');
              void saveOfflineSession({
                user: memberUser,
                profile: data.user,
                authSource: 'member-cookie',
                savedAt: new Date().toISOString(),
              });
              await loadContent(null);
              restored = true;
            }
          } else if (res.status >= 500) {
            sessionCheckHadNetworkFailure = true;
          }
        } catch {
          sessionCheckHadNetworkFailure = true;
        }
      }

      if (!restored && sessionCheckHadNetworkFailure && active) {
        const offlineSnap = await loadOfflineSession();
        if (offlineSnap?.user?.id && active) {
          authSourceRef.current = offlineSnap.authSource;
          profileRoleRef.current = offlineSnap.profile?.role;
          setSessionUser(offlineSnap.user);
          setProfile(offlineSnap.profile);
          setEditingName(offlineSnap.profile?.full_name ?? '');
          await loadContent(null);
          restored = true;
        }
      }

      if (active) setLoading(false);
    }

    void restoreSession();

    let unsubscribeSupabase: (() => void) | null = null;
    if (isSupabaseConfigured && supabase) {
      const { data: listener } = supabase.auth.onAuthStateChange(
        async (event, session) => {
          if (!active) return;
          const user = session?.user;
          if (user && (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' || event === 'USER_UPDATED')) {
            if (authSourceRef.current === 'none') {
              authSourceRef.current = 'supabase';
            }
            const meta = (user.user_metadata || {}) as Record<string, unknown>;
            const phone =
              typeof meta.phone === 'string' ? meta.phone : user.phone || undefined;
            setSessionUser((prev) =>
              prev && prev.id === user.id
                ? prev
                : { id: user.id, email: phone || user.email || '', phone }
            );
            if (
              authSourceRef.current === 'supabase' &&
              (event === 'SIGNED_IN' || event === 'USER_UPDATED')
            ) {
              await loadProfile(user.id);
              await loadContent(null, { silent: true });
            }
          } else if (
            event === 'SIGNED_OUT' &&
            (explicitSignOutRef.current || authSourceRef.current === 'supabase')
          ) {
            explicitSignOutRef.current = false;
            authSourceRef.current = 'none';
            setSessionUser(null);
            setProfile(null);
          }
        }
      );
      unsubscribeSupabase = () => listener.subscription.unsubscribe();
    }

    return () => {
      active = false;
      if (unsubscribeSupabase) unsubscribeSupabase();
    };
  }, [loadContent, loadProfile]);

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
      void idbSetKV(`read_notices:${userKey}`, allIds);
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

      if (
        catParam &&
        (CATEGORIES.includes(catParam as 'الكل' | ContentCategory) ||
          catParam === RARE_RECITATIONS_CATEGORY)
      ) {
        setCategory(catParam);
      }

      if (tabParam === 'rare-recitations') {
        setShowNotificationSettings(false);
        setCategory(RARE_RECITATIONS_CATEGORY);
        setTab('المكتبة');
      } else if (tabParam === 'quran') {
        setShowNotificationSettings(false);
        const sParam = Number(parsed.searchParams.get('surah') || 0);
        const aParam = Number(parsed.searchParams.get('ayah') || 0);
        if (Number.isInteger(sParam) && sParam >= 1 && sParam <= 114) {
          setQuranInitialJump({
            surah: sParam,
            ayah: Number.isInteger(aParam) && aParam >= 1 ? aParam : undefined,
          });
        }
        setQuranOpenAudioNonce(0);
        setTab('القرآن');
      } else if (tabParam === 'quiz') {
        setShowNotificationSettings(false);
        setTab('اختبر دينك');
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
      } else if (tabParam === 'islamic-reminders') {
        setShowNotificationSettings(false);
        setTab('التذكيرات الإسلامية');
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

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { الكل: publishedPosts.length };
    for (const p of publishedPosts) {
      counts[p.category] = (counts[p.category] || 0) + 1;
    }
    return counts;
  }, [publishedPosts]);

  const totalLibraryPages = Math.max(
    1,
    Math.ceil(visiblePosts.length / LIBRARY_PAGE_SIZE)
  );
  const safeLibraryPage = Math.min(libraryPage, totalLibraryPages);
  const pagedLibraryPosts = useMemo(() => {
    const start = (safeLibraryPage - 1) * LIBRARY_PAGE_SIZE;
    return visiblePosts.slice(start, start + LIBRARY_PAGE_SIZE);
  }, [visiblePosts, safeLibraryPage]);

  useEffect(() => {
    setLibraryPage(1);
  }, [category, query]);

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
      void idbSetKV(`favorites:${userKey}`, next);
      showToast(exists ? 'تمت الإزالة من المفضلة' : 'تم الحفظ في المفضلة');
      return next;
    });
  }

  async function copyPost(post: Post) {
    const cleanBody = post.body
      .replace(/(?:^|\n)===\s*([^\n]+?)\s*===\s*(?:\n|$)/g, '\n\n$1\n')
      .trim();
    const text = `${post.title}\n\n${cleanBody}${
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
    void idbSetKV(`tasbih:${userKey}`, { count: nextCount, index: tasbihIndex });
    if (nextCount > 0 && nextCount % 33 === 0) {
      void triggerGamificationAction('tasbih_round');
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
    void idbSetKV(`tasbih:${userKey}`, { count: 0, index: tasbihIndex });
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
    void idbSetKV(`tasbih:${userKey}`, { count: tasbihCount, index: nextIdx });
  }

  async function handleAdminPasscodeAuthenticated(token: string) {
    explicitSignOutRef.current = false;
    authSourceRef.current = 'admin-cookie';
    memberTokenRef.current = null;
    adminTokenRef.current = token;
    profileRoleRef.current = 'admin';
    const adminUser = { id: 'passcode-admin', email: 'إدارة زاد المسلم' };
    const adminProfile: Profile = {
      id: 'passcode-admin',
      email: 'إدارة زاد المسلم',
      full_name: 'مدير المنصة',
      role: 'admin',
    };
    setMemberToken(null);
    setAdminToken(token);
    setSessionUser(adminUser);
    setProfile(adminProfile);
    void saveOfflineSession({
      user: adminUser,
      profile: adminProfile,
      authSource: 'admin-cookie',
      savedAt: new Date().toISOString(),
    });
    await loadContent(token);
    setTab('لوحة الإدارة');
    setShowWelcomeModal(true);
    showToast('تم تسجيل دخول الأدمن بنجاح.');
  }

  async function handleSignOut() {
    setShowWelcomeModal(false);
    explicitSignOutRef.current = true;
    authSourceRef.current = 'none';
    await clearOfflineSession();
    try {
      await fetch('/api/auth/logout', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      });
    } catch {
      // Ignore network errors during logout
    }
    if (supabase) {
      await supabase.auth.signOut().catch(() => undefined);
    }
    adminTokenRef.current = null;
    memberTokenRef.current = null;
    profileRoleRef.current = undefined;
    dailyQuizRef.current = null;
    surahPlayer.stop();
    contentReqSeqRef.current += 1;
    gamificationReqSeqRef.current += 1;
    quizReqSeqRef.current += 1;
    setAdminToken(null);
    setMemberToken(null);
    setSessionUser(null);
    setProfile(null);
    setGamification(null);
    setDailyQuiz(null);
    noticesRef.current = [];
    setNotices([]);
    dailyQuizLoadedKeyRef.current = null;
    dailyQuizInFlightRef.current = null;
    noticesInitializedRef.current = false;
    knownNoticeIdsRef.current = new Set();
    deletedNoticeIdsRef.current = new Set();
    postsInitializedRef.current = false;
    knownPostIdsRef.current = new Set();
    setTab('الرئيسية');
  }

  async function handleUpdateName(e: React.FormEvent) {
    e.preventDefault();
    if (!sessionUser || isPasscodeAdmin) return;
    const trimmed = editingName.trim();
    if (trimmed.length < 2) {
      showToast('يرجى إدخال اسم لا يقل عن حرفين.');
      return;
    }
    setSavingName(true);
    try {
      const headers = await getUserAuthHeaders();
      const res = await fetch('/api/member/profile', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
        body: JSON.stringify({ fullName: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        user?: Profile;
        error?: string;
      };
      if (res.ok && data.user) {
        const updatedProfile: Profile = profile
          ? {
              ...profile,
              full_name: data.user.full_name || trimmed,
              avatar_url: data.user.avatar_url ?? profile.avatar_url,
            }
          : data.user;
        setProfile(updatedProfile);
        setEditingName(updatedProfile.full_name ?? trimmed);
        void saveOfflineSession({
          user: sessionUser,
          profile: updatedProfile,
          authSource:
            authSourceRef.current === 'none'
              ? 'member-cookie'
              : authSourceRef.current,
          savedAt: new Date().toISOString(),
        });
        if (supabase && authSourceRef.current === 'supabase') {
          void supabase.auth
            .updateUser({ data: { full_name: trimmed } })
            .catch(() => undefined);
        }
        void loadGamification();
        showToast('تم تحديث اسمك بنجاح.');
        return;
      }
      if (!memberToken && supabase) {
        const { error } = await supabase
          .from('profiles')
          .update({ full_name: trimmed })
          .eq('id', sessionUser.id);
        if (error) {
          showToast('تعذر تحديث الاسم: ' + error.message);
        } else {
          await supabase.auth
            .updateUser({ data: { full_name: trimmed } })
            .catch(() => undefined);
          const refreshed = await loadProfile(sessionUser.id);
          if (refreshed) {
            void saveOfflineSession({
              user: sessionUser,
              profile: refreshed,
              authSource: 'supabase',
              savedAt: new Date().toISOString(),
            });
          }
          void loadGamification();
          showToast('تم تحديث اسمك بنجاح.');
        }
        return;
      }
      showToast(data.error || 'تعذر تحديث الاسم.');
    } finally {
      setSavingName(false);
    }
  }

  const getAdminHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    const activeAdminToken = adminTokenRef.current;
    if (activeAdminToken) {
      return {
        Authorization: `Bearer ${activeAdminToken}`,
        'X-Requested-With': 'XMLHttpRequest',
      };
    }
    if (supabase) {
      const { data } = await supabase.auth.getSession();
      const accessToken = data.session?.access_token;
      if (accessToken) {
        return {
          Authorization: `Bearer ${accessToken}`,
          'X-Requested-With': 'XMLHttpRequest',
        };
      }
    }
    return { 'X-Requested-With': 'XMLHttpRequest' };
  }, []);

  const sessionUserId = sessionUser?.id ?? null;

  const commitGamificationSummary = useCallback(
    (userId: string, rawSummary: GamificationSummary) => {
      const reconciled = reconcileGamificationSummary(rawSummary);
      setGamification(reconciled);
      saveGamificationSnapshot(userId, reconciled);
      void saveOfflineGamification(userId, reconciled);
      return reconciled;
    },
    []
  );

  const mergeGamificationSummarySafe = useCallback(
    (
      prev: GamificationSummary | null,
      incoming: GamificationSummary,
      hasPendingOfflineSync = false
    ): GamificationSummary => {
      const quizEarnedFloor = Math.max(
        0,
        Number(dailyQuizRef.current?.todayPointsEarned) || 0
      );
      const prevPoints = Math.max(0, Number(prev?.points) || 0);
      const incomingPoints = Math.max(0, Number(incoming.points) || 0);
      const floor = hasPendingOfflineSync
        ? Math.max(prevPoints, quizEarnedFloor)
        : incoming.source === 'server-store'
        ? Math.max(prevPoints, quizEarnedFloor)
        : 0;

      if (floor > incomingPoints) {
        return reconcileGamificationSummary({
          ...(prev || incoming),
          ...incoming,
          points: floor,
          transactions:
            incoming.transactions.length > 0
              ? incoming.transactions
              : prev?.transactions || [],
          leaderboard:
            incoming.leaderboard.length > 0
              ? incoming.leaderboard
              : prev?.leaderboard || [],
        });
      }

      return reconcileGamificationSummary(incoming);
    },
    []
  );

  const loadGamification = useCallback(async () => {
    if (!sessionUserId) return;
    const reqSeq = ++gamificationReqSeqRef.current;
    const epochAtStart = quizMutationEpochRef.current;

    const lsSnapshot = loadSavedGamificationSnapshot(sessionUserId);
    if (lsSnapshot) {
      setGamification((prev) => {
        if (!prev) return reconcileGamificationSummary(lsSnapshot);
        if (lsSnapshot.points > prev.points) {
          return reconcileGamificationSummary(lsSnapshot);
        }
        return prev;
      });
    }

    const [cachedSummary, pendingSyncCount] = await Promise.all([
      loadOfflineGamification(sessionUserId),
      idbCountSyncItems().catch(() => 0),
    ]);
    if (
      cachedSummary &&
      gamificationReqSeqRef.current === reqSeq &&
      quizMutationEpochRef.current === epochAtStart
    ) {
      setGamification((prev) => {
        if (!prev) return reconcileGamificationSummary(cachedSummary);
        if (cachedSummary.points > prev.points) {
          return reconcileGamificationSummary(cachedSummary);
        }
        return prev;
      });
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      setGamificationLoading(false);
      return;
    }

    setGamificationLoading(true);
    try {
      const headers = await getUserAuthHeaders();
      const res = await fetch('/api/gamification/me', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers,
      });
      if (res.ok) {
        const data = (await res.json()) as GamificationSummary;
        if (
          gamificationReqSeqRef.current === reqSeq &&
          quizMutationEpochRef.current === epochAtStart
        ) {
          let resolvedToSave: GamificationSummary = reconcileGamificationSummary(data);
          setGamification((prev) => {
            const bestLocal =
              cachedSummary && lsSnapshot
                ? cachedSummary.points >= lsSnapshot.points
                  ? cachedSummary
                  : lsSnapshot
                : cachedSummary || lsSnapshot;
            const base =
              prev && prev.points >= (bestLocal?.points ?? 0)
                ? prev
                : bestLocal ?? prev;
            const merged = mergeGamificationSummarySafe(
              base,
              data,
              pendingSyncCount > 0
            );
            resolvedToSave = merged;
            return merged;
          });
          saveGamificationSnapshot(sessionUserId, resolvedToSave);
          void saveOfflineGamification(sessionUserId, resolvedToSave);
        }
      }
    } catch {
      // Non-fatal: keep cached summary
    } finally {
      if (gamificationReqSeqRef.current === reqSeq) {
        setGamificationLoading(false);
      }
    }
  }, [sessionUserId, getUserAuthHeaders, mergeGamificationSummarySafe]);

  const loadDailyQuiz = useCallback(
    async (options?: { force?: boolean }) => {
      if (!sessionUserId) return;
      const force = Boolean(options?.force);
      const todayCairo = getClientCairoDateString();
      const loadKey = `${sessionUserId}:${todayCairo}`;

      // Load today's questions from server at most once per (userId, Cairo day)
      // unless explicitly requested (retry / midnight rollover)
      if (
        !force &&
        dailyQuizLoadedKeyRef.current === loadKey &&
        dailyQuizRef.current?.dayDate === todayCairo &&
        dailyQuizRef.current.questions.length > 0
      ) {
        return;
      }

      if (!force && dailyQuizInFlightRef.current?.key === loadKey) {
        return dailyQuizInFlightRef.current.promise;
      }

      // Immediately show cached localStorage or IndexedDB snapshot for today if state isn't populated yet
      if (
        !dailyQuizRef.current ||
        dailyQuizRef.current.dayDate !== todayCairo
      ) {
        const cached = loadSavedQuizSnapshot(sessionUserId, todayCairo);
        if (cached) {
          dailyQuizRef.current = mergeDailyQuizStates(
            dailyQuizRef.current,
            cached.daily
          );
          setDailyQuiz(dailyQuizRef.current);
        } else {
          const idbCached = await loadOfflineDailyQuiz(sessionUserId, todayCairo);
          if (idbCached) {
            dailyQuizRef.current = mergeDailyQuizStates(
              dailyQuizRef.current,
              idbCached
            );
            setDailyQuiz(dailyQuizRef.current);
          }
        }
      }

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        setDailyQuizLoading(false);
        return;
      }

      const reqSeq = ++quizReqSeqRef.current;
      const epochAtStart = quizMutationEpochRef.current;
      const hasCurrentDayView =
        dailyQuizRef.current?.dayDate === todayCairo &&
        dailyQuizRef.current.questions.length > 0;
      if (!hasCurrentDayView) {
        setDailyQuizLoading(true);
      }

      const task = (async () => {
        try {
          const headers = await getUserAuthHeaders();
          const res = await fetch('/api/quiz/daily', {
            credentials: 'same-origin',
            cache: 'no-store',
            headers,
          });
          if (res.ok) {
            const data = (await res.json()) as {
              daily?: ClientDailyQuizState;
              summary?: GamificationSummary;
            };
            if (
              quizReqSeqRef.current === reqSeq &&
              quizMutationEpochRef.current === epochAtStart &&
              data.daily
            ) {
              const incomingDaily = data.daily;
              const merged = mergeDailyQuizStates(
                dailyQuizRef.current,
                incomingDaily
              );
              dailyQuizRef.current = merged;
              setDailyQuiz(merged);
              dailyQuizLoadedKeyRef.current = `${sessionUserId}:${merged.dayDate}`;
              saveQuizSnapshot(sessionUserId, merged);
              void saveOfflineDailyQuiz(sessionUserId, merged);
              if (data.summary) {
                let resolvedSummary = reconcileGamificationSummary(data.summary);
                setGamification((prev) => {
                  const mergedSummary = mergeGamificationSummarySafe(
                    prev,
                    data.summary!
                  );
                  resolvedSummary = mergedSummary;
                  return mergedSummary;
                });
                saveGamificationSnapshot(sessionUserId, resolvedSummary);
                void saveOfflineGamification(sessionUserId, resolvedSummary);
              }

              // Pre-cache daily answer pack in IndexedDB for offline grading
              const existingPack = await loadOfflineQuizPack(
                sessionUserId,
                merged.dayDate
              );
              if (!existingPack) {
                fetch('/api/quiz/offline-pack', {
                  credentials: 'same-origin',
                  headers,
                })
                  .then(async (packRes) => {
                    if (!packRes.ok) return;
                    const pack = (await packRes.json()) as QuizOfflinePack;
                    if (pack?.dayDate && pack?.items) {
                      await saveOfflineQuizPack(sessionUserId, pack);
                    }
                  })
                  .catch(() => undefined);
              }
            }
          }
        } catch {
          // Non-fatal: preserve cached snapshot on transient error
        } finally {
          if (dailyQuizInFlightRef.current?.key === loadKey) {
            dailyQuizInFlightRef.current = null;
          }
          if (quizReqSeqRef.current === reqSeq) {
            setDailyQuizLoading(false);
          }
        }
      })();

      dailyQuizInFlightRef.current = { key: loadKey, promise: task };
      return task;
    },
    [sessionUserId, getUserAuthHeaders, mergeGamificationSummarySafe]
  );

  const triggerGamificationAction = useCallback(
    async (
      action: 'daily_checkin' | 'tasbih_round' | 'quran_read' | 'enable_push',
      opts?: { silentIfNoAward?: boolean }
    ) => {
      if (!sessionUser) return;
      const userId = sessionUser.id;
      const todayCairo = getClientCairoDateString();

      const enqueueOfflineAction = async () => {
        const dedupeKey =
          action === 'tasbih_round'
            ? `gam:${action}:${userId}:${todayCairo}:${Date.now()}`
            : action === 'enable_push'
            ? `gam:${action}:${userId}`
            : `gam:${action}:${userId}:${todayCairo}`;
        await enqueueOfflineMutation({
          dedupeKey,
          userId,
          type: 'gamification_action',
          payload: { action },
        });
        const pointsMap: Record<typeof action, { pts: number; label: string }> = {
          daily_checkin: { pts: 0, label: 'تسجيل الحضور اليومي' },
          tasbih_round: { pts: 5, label: 'إتمام ٣٣ تسبيحة' },
          quran_read: { pts: 10, label: 'قراءة ورد القرآن اليومي' },
          enable_push: { pts: 20, label: 'تفعيل الإشعارات اليومية' },
        };
        const info = pointsMap[action];
        const nextSummary = await applyOptimisticOfflinePoints(
          userId,
          info.pts,
          info.label,
          action
        );
        commitGamificationSummary(userId, nextSummary);
        if (!opts?.silentIfNoAward && action === 'tasbih_round') {
          showToast(`+${toArDigits(info.pts)} نقاط للتسبيح (محفوظة محلياً)`);
        }
      };

      if (typeof navigator !== 'undefined' && !navigator.onLine) {
        await enqueueOfflineAction();
        return;
      }

      try {
        const headers = await getUserAuthHeaders();
        const res = await fetch('/api/gamification/action', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ action }),
        });
        if (!res.ok) {
          if (res.status >= 500) {
            await enqueueOfflineAction();
          }
          return;
        }
        const data = (await res.json()) as {
          awarded?: boolean;
          message?: string;
          summary?: GamificationSummary;
        };
        if (data.summary) {
          commitGamificationSummary(userId, data.summary);
        }
        if (data.awarded && data.message) {
          showToast(data.message);
        } else if (!opts?.silentIfNoAward && data.message && action === 'daily_checkin') {
          showToast(data.message);
        }
      } catch {
        await enqueueOfflineAction();
      }
    },
    [sessionUser, getUserAuthHeaders, showToast, commitGamificationSummary]
  );

  const handleClaimReferralCode = useCallback(
    async (code: string): Promise<boolean> => {
      if (!sessionUser) return false;
      try {
        const headers = await getUserAuthHeaders();
        const res = await fetch('/api/gamification/claim-referral', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ referralCode: code }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          message?: string;
          error?: string;
          summary?: GamificationSummary;
        };
        if (!res.ok || !data.ok) {
          showToast(data.error || 'تعذر تفعيل كود الدعوة.');
          return false;
        }
        if (data.summary) {
          commitGamificationSummary(sessionUser.id, data.summary);
        }
        showToast(data.message || 'تم تفعيل كود الدعوة وإضافة النقاط بنجاح!');
        return true;
      } catch {
        showToast('تعذر الاتصال بالخادم لتفعيل كود الدعوة.');
        return false;
      }
    },
    [sessionUser, getUserAuthHeaders, showToast, commitGamificationSummary]
  );

  const handleEnablePushWithPoints = useCallback(async () => {
    const res = await webPush.enablePush();
    if (res.ok) {
      await triggerGamificationAction('enable_push', { silentIfNoAward: true });
    }
    return res;
  }, [webPush, triggerGamificationAction]);

  const handleAvatarSelected = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (!file || !sessionUser) return;
      setPendingAvatarFile(file);
    },
    [sessionUser]
  );

  const uploadCroppedAvatar = useCallback(
    async (avatarDataUrl: string) => {
      if (!sessionUser) return;
      setUploadingAvatar(true);
      try {
        const headers = await getUserAuthHeaders();
        const res = await fetch('/api/user/avatar', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            ...headers,
          },
          body: JSON.stringify({ avatarDataUrl }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          avatar_url?: string;
          error?: string;
        };
        if (!res.ok || !data.ok || !data.avatar_url) {
          showToast(data.error || 'تعذر حفظ الصورة الشخصية.');
          return;
        }
        const updatedProfile: Profile = profile
          ? { ...profile, avatar_url: data.avatar_url }
          : {
              id: sessionUser.id,
              email: sessionUser.email,
              phone: sessionUser.phone ?? null,
              full_name: null,
              avatar_url: data.avatar_url,
              role: isAdmin ? 'admin' : 'member',
            };
        setProfile(updatedProfile);
        void saveOfflineSession({
          user: sessionUser,
          profile: updatedProfile,
          authSource:
            authSourceRef.current === 'none'
              ? 'member-cookie'
              : authSourceRef.current,
          savedAt: new Date().toISOString(),
        });
        if (supabase && authSourceRef.current === 'supabase') {
          void supabase.auth
            .updateUser({ data: { avatar_url: data.avatar_url } })
            .catch(() => undefined);
        }
        void loadGamification();
        showToast('تم قص وحفظ صورتك الشخصية بنجاح.');
      } catch (err: unknown) {
        showToast(
          err instanceof Error ? err.message : 'تعذر حفظ الصورة المقصوصة.'
        );
      } finally {
        setUploadingAvatar(false);
      }
    },
    [
      sessionUser,
      profile,
      isAdmin,
      getUserAuthHeaders,
      loadGamification,
      showToast,
    ]
  );

  const handleRemoveAvatar = useCallback(async () => {
    if (!sessionUser || uploadingAvatar) return;
    setUploadingAvatar(true);
    try {
      const headers = await getUserAuthHeaders();
      const res = await fetch('/api/user/avatar', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers,
      });
      if (!res.ok) {
        showToast('تعذر إزالة الصورة الشخصية.');
        return;
      }
      const updatedProfile = profile ? { ...profile, avatar_url: null } : null;
      setProfile(updatedProfile);
      void saveOfflineSession({
        user: sessionUser,
        profile: updatedProfile,
        authSource:
          authSourceRef.current === 'none'
            ? 'member-cookie'
            : authSourceRef.current,
        savedAt: new Date().toISOString(),
      });
      if (supabase && authSourceRef.current === 'supabase') {
        void supabase.auth
          .updateUser({ data: { avatar_url: null } })
          .catch(() => undefined);
      }
      void loadGamification();
      showToast('تمت إزالة الصورة الشخصية.');
    } catch {
      showToast('تعذر الاتصال بالخادم لإزالة الصورة.');
    } finally {
      setUploadingAvatar(false);
    }
  }, [
    sessionUser,
    profile,
    uploadingAvatar,
    getUserAuthHeaders,
    loadGamification,
    showToast,
  ]);

  useEffect(() => {
    if (!sessionUserId || loading) return;
    const todayCairo = getClientCairoDateString();
    const cached = loadSavedQuizSnapshot(sessionUserId, todayCairo);
    if (cached) {
      setDailyQuiz((prev) => mergeDailyQuizStates(prev, cached.daily));
    }
    void loadGamification();
    void loadDailyQuiz();
  }, [sessionUserId, loading, loadGamification, loadDailyQuiz]);

  // Auto-sync queued offline changes when connection returns or app resumes online
  useEffect(() => {
    if (!sessionUserId || loading) return;

    const runSync = () => {
      if (typeof navigator !== 'undefined' && !navigator.onLine) return;
      void triggerOfflineSync(getUserAuthHeaders, {
        onQuizSynced: (mergedDaily, syncedSummary) => {
          quizMutationEpochRef.current += 1;
          const merged = mergeDailyQuizStates(dailyQuizRef.current, mergedDaily);
          dailyQuizRef.current = merged;
          dailyQuizLoadedKeyRef.current = `${sessionUserId}:${merged.dayDate}`;
          setDailyQuiz(merged);
          saveQuizSnapshot(sessionUserId, merged);
          void saveOfflineDailyQuiz(sessionUserId, merged);
          commitGamificationSummary(sessionUserId, syncedSummary);
        },
        onGamificationSynced: (syncedSummary) => {
          commitGamificationSummary(sessionUserId, syncedSummary);
        },
        onSyncCompleted: (count) => {
          if (count > 0) {
            void loadGamification();
            void loadDailyQuiz({ force: true });
            void loadContent(undefined, { silent: true });
            showToast('تمت مزامنة تقدمك ونقاطك بنجاح بعد عودة الاتصال.');
          }
        },
      });
    };

    runSync();
    window.addEventListener('online', runSync);

    const handleStorageSync = (e: StorageEvent) => {
      if (e.key !== getGamificationStorageKey(sessionUserId) || !e.newValue) return;
      const snap = loadSavedGamificationSnapshot(sessionUserId);
      if (snap) {
        setGamification((prev) => {
          const reconciled = reconcileGamificationSummary(snap);
          if (!prev || reconciled.points >= prev.points) return reconciled;
          return prev;
        });
      }
    };
    window.addEventListener('storage', handleStorageSync);

    const handleSwSyncMsg = (event: MessageEvent) => {
      const data = event.data as { type?: string } | undefined;
      if (data?.type === 'ZAD_TRIGGER_OFFLINE_SYNC') {
        runSync();
      } else if (data?.type === 'ZAD_PUSH_RECEIVED') {
        playCalmNotificationSound();
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', handleSwSyncMsg);
    }

    return () => {
      window.removeEventListener('online', runSync);
      window.removeEventListener('storage', handleStorageSync);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', handleSwSyncMsg);
      }
    };
  }, [
    sessionUserId,
    loading,
    getUserAuthHeaders,
    commitGamificationSummary,
    loadGamification,
    loadDailyQuiz,
    loadContent,
    showToast,
  ]);

  // Keep posts & admin updates/duas/notices live across all users using Realtime + safe fallback
  useEffect(() => {
    if (!sessionUserId) return;

    const CONTENT_STALE_MS = 10 * 60 * 1000;
    const REALTIME_FALLBACK_POLL_MS = 5 * 60 * 1000;
    const NO_REALTIME_POLL_MS = 60 * 1000;

    let fallbackIntervalId: number | null = null;
    let wasDisconnected = false;

    const scheduleRealtimeRefresh = () => {
      if (realtimeContentTimerRef.current !== null) {
        window.clearTimeout(realtimeContentTimerRef.current);
      }
      realtimeContentTimerRef.current = window.setTimeout(() => {
        realtimeContentTimerRef.current = null;
        void loadContent(undefined, { silent: true, force: true });
      }, 350);
    };

    const stopFallbackPolling = () => {
      if (fallbackIntervalId !== null) {
        window.clearInterval(fallbackIntervalId);
        fallbackIntervalId = null;
      }
    };

    const startFallbackPolling = (intervalMs: number) => {
      stopFallbackPolling();
      fallbackIntervalId = window.setInterval(() => {
        if (document.visibilityState === 'visible') {
          void loadContent(undefined, { silent: true });
          const todayKey = `${sessionUserId}:${getClientCairoDateString()}`;
          if (dailyQuizLoadedKeyRef.current !== todayKey) {
            void loadDailyQuiz();
          }
        }
      }, intervalMs);
    };

    const persistPostsSnapshot = (nextPosts: Post[], hasDb: boolean) => {
      // Clear cached ETag so the next conditional check confirms the authoritative server state
      contentEtagRef.current = null;
      void saveOfflineContent({
        posts: nextPosts,
        notices: noticesRef.current,
        hasDatabasePosts: hasDb,
        savedAt: new Date().toISOString(),
        etag: null,
        etagScope: null,
      });
    };

    const syncOnActive = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (now - lastFocusSyncAtRef.current < 5000) return;
      lastFocusSyncAtRef.current = now;
      const isContentStale =
        postsRef.current.length === 0 ||
        now - lastContentSyncAtRef.current >= CONTENT_STALE_MS;
      if (isContentStale || !realtimeSubscribedRef.current) {
        void loadContent(undefined, { silent: true });
      }
      void loadGamification();
      const todayKey = `${sessionUserId}:${getClientCairoDateString()}`;
      if (dailyQuizLoadedKeyRef.current !== todayKey) {
        void loadDailyQuiz();
      }
    };

    const handleOnline = () => {
      void loadContent(undefined, { silent: true, force: true });
    };

    window.addEventListener('focus', syncOnActive);
    document.addEventListener('visibilitychange', syncOnActive);
    window.addEventListener('online', handleOnline);

    // Keep fallback polling active UNTIL Realtime actually reports SUBSCRIBED
    realtimeSubscribedRef.current = false;
    startFallbackPolling(
      isSupabaseConfigured && supabase ? REALTIME_FALLBACK_POLL_MS : NO_REALTIME_POLL_MS
    );

    let realtimeChannel: ReturnType<NonNullable<typeof supabase>['channel']> | null =
      null;
    if (isSupabaseConfigured && supabase) {
      realtimeChannel = supabase
        .channel(`zad-live-updates-${sessionUserId}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'posts' },
          (payload) => {
            if (payload.eventType === 'DELETE') {
              const oldRow = payload.old as { id?: string } | null;
              const delId = oldRow?.id;
              if (delId) {
                const nextPosts = postsRef.current.filter((p) => p.id !== delId);
                applyFetchedPosts(nextPosts, hasDatabasePostsRef.current, false);
                persistPostsSnapshot(nextPosts, hasDatabasePostsRef.current);
                return;
              }
              scheduleRealtimeRefresh();
              return;
            }

            if (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') {
              const row = payload.new as Partial<Post> | null;
              if (
                row &&
                typeof row.id === 'string' &&
                typeof row.title === 'string' &&
                typeof row.body === 'string' &&
                typeof row.category === 'string'
              ) {
                const isAdminView = profileRoleRef.current === 'admin' || Boolean(adminTokenRef.current);
                const fullPost = row as Post;
                if (fullPost.is_published === false && !isAdminView) {
                  const nextPosts = postsRef.current.filter((p) => p.id !== fullPost.id);
                  applyFetchedPosts(nextPosts, hasDatabasePostsRef.current, false);
                  persistPostsSnapshot(nextPosts, hasDatabasePostsRef.current);
                  return;
                }
                const exists = postsRef.current.some((p) => p.id === fullPost.id);
                const nextPosts = exists
                  ? postsRef.current.map((p) => (p.id === fullPost.id ? { ...p, ...fullPost } : p))
                  : [fullPost, ...postsRef.current].sort((a, b) =>
                      String(b.created_at || '').localeCompare(String(a.created_at || ''))
                    );
                applyFetchedPosts(nextPosts, true, payload.eventType === 'INSERT' && !exists);
                persistPostsSnapshot(nextPosts, true);
                return;
              }
            }
            scheduleRealtimeRefresh();
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications' },
          (payload) => {
            if (payload.eventType === 'DELETE') {
              const oldRow = payload.old as { id?: string } | null;
              const delId = oldRow?.id;
              if (delId) {
                deletedNoticeIdsRef.current.add(delId);
                knownNoticeIdsRef.current.delete(delId);
                const filtered = noticesRef.current.filter((n) => n.id !== delId);
                noticesRef.current = filtered;
                setNotices(filtered);
              }
            } else if (
              (payload.eventType === 'INSERT' || payload.eventType === 'UPDATE') &&
              payload.new &&
              typeof (payload.new as { id?: unknown }).id === 'string'
            ) {
              const row = payload.new as Notice;
              if (!deletedNoticeIdsRef.current.has(row.id)) {
                applyFetchedNotices([row], { merge: true });
              }
            }
            contentEtagRef.current = null;
          }
        )
        .subscribe((status) => {
          if (status === 'SUBSCRIBED') {
            realtimeSubscribedRef.current = true;
            stopFallbackPolling();
            if (wasDisconnected) {
              wasDisconnected = false;
              void loadContent(undefined, { silent: true, force: true });
            }
          } else if (
            status === 'CHANNEL_ERROR' ||
            status === 'TIMED_OUT' ||
            status === 'CLOSED'
          ) {
            realtimeSubscribedRef.current = false;
            wasDisconnected = true;
            startFallbackPolling(REALTIME_FALLBACK_POLL_MS);
          }
        });
    }

    return () => {
      realtimeSubscribedRef.current = false;
      if (realtimeContentTimerRef.current !== null) {
        window.clearTimeout(realtimeContentTimerRef.current);
        realtimeContentTimerRef.current = null;
      }
      window.removeEventListener('focus', syncOnActive);
      document.removeEventListener('visibilitychange', syncOnActive);
      window.removeEventListener('online', handleOnline);
      stopFallbackPolling();
      if (realtimeChannel && supabase) {
        void supabase.removeChannel(realtimeChannel);
      }
    };
  }, [
    sessionUserId,
    loadContent,
    loadGamification,
    loadDailyQuiz,
    applyFetchedNotices,
    applyFetchedPosts,
  ]);

  useEffect(() => {
    if (!sessionUserId || loading) return;
    if (
      tab === 'الرئيسية' ||
      tab === 'المكتبة' ||
      tab === 'الإشعارات' ||
      tab === 'لوحة الإدارة'
    ) {
      const CONTENT_STALE_MS = 10 * 60 * 1000;
      const isContentStale =
        postsRef.current.length === 0 ||
        Date.now() - lastContentSyncAtRef.current >= CONTENT_STALE_MS;
      if (isContentStale || !realtimeSubscribedRef.current) {
        void loadContent(undefined, { silent: true });
      }
    }
    if (tab === 'الرئيسية') {
      refreshContinueReading(sessionUserId);
    }
    if (tab === 'الرئيسية' || tab === 'اختبر دينك') {
      const todayKey = `${sessionUserId}:${getClientCairoDateString()}`;
      if (dailyQuizLoadedKeyRef.current !== todayKey) {
        void loadDailyQuiz();
      }
    }
    if (tab === 'حسابي' || tab === 'الرئيسية' || tab === 'اختبر دينك') {
      void loadGamification();
    }
  }, [
    tab,
    sessionUserId,
    loading,
    loadContent,
    loadDailyQuiz,
    loadGamification,
    refreshContinueReading,
  ]);

  async function adminFetch(url: string, init: RequestInit = {}) {
    const baseHeaders = await getAdminHeaders();
    const res = await fetch(url, {
      ...init,
      credentials: 'same-origin',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'XMLHttpRequest',
        ...baseHeaders,
        ...(init.headers || {}),
      },
    });
    if (res.status === 401 && adminToken) {
      const sessionRes = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-Requested-With': 'XMLHttpRequest' },
      }).catch(() => null);
      const sessionData = sessionRes?.ok
        ? ((await sessionRes.json().catch(() => ({}))) as {
            authenticated?: boolean;
            role?: string;
            token?: string;
          })
        : null;
      if (
        sessionData?.authenticated &&
        sessionData.role === 'admin' &&
        sessionData.token
      ) {
        setAdminToken(sessionData.token);
        return fetch(url, {
          ...init,
          credentials: 'same-origin',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
            ...(init.headers || {}),
            Authorization: `Bearer ${sessionData.token}`,
          },
        });
      }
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
      notifyUsers?: boolean;
    },
    editingId: string | null
  ): Promise<boolean> {
    if (!isAdmin) return false;

    const url = editingId
      ? `/api/admin/posts/${encodeURIComponent(editingId)}`
      : '/api/admin/posts';
    const method = editingId ? 'PUT' : 'POST';
    const res = await adminFetch(url, {
      method,
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as {
      post?: Post;
      error?: string;
      broadcast?: {
        noticeWarning?: string | null;
        pushSentCount?: number;
        pushSubscribers?: number;
        pushWarning?: string | null;
      } | null;
    };
    if (!res.ok || !data.post?.id) {
      showToast(data.error || 'تعذر حفظ المنشور في قاعدة البيانات.');
      return false;
    }

    const refreshed = await loadContent();
    const persisted = refreshed.posts.some((p) => p.id === data.post!.id);
    if (!refreshed.ok || !persisted) {
      showToast(
        refreshed.error ||
          'تعذر التحقق من ظهور المنشور بعد الحفظ. راجع اتصال قاعدة البيانات.'
      );
      return false;
    }

    if (payload.is_published && data.broadcast?.noticeWarning) {
      showToast(
        `تم حفظ المنشور ونشره، لكن تعذر حفظ الإشعار المصاحب: ${data.broadcast.noticeWarning}`
      );
    } else if (payload.is_published && data.broadcast) {
      const sent = data.broadcast.pushSentCount ?? 0;
      const total = data.broadcast.pushSubscribers ?? 0;
      showToast(
        total > 0
          ? `تم النشر للجميع وإرسال تنبيه لـ ${sent} من ${total} جهاز!`
          : 'تم النشر وإضافة تنبيه في إشعارات التطبيق لجميع المستخدمين!'
      );
    } else {
      showToast(
        payload.is_published
          ? 'تم حفظ ونشر المنشور للجميع بنجاح.'
          : 'تم حفظ المنشور كمسودة.'
      );
    }
    return true;
  }

  async function handleTogglePublish(post: Post) {
    if (!isAdmin || post.isSample) return;
    const nextPublished = !(post.is_published !== false);

    const res = await adminFetch(
      `/api/admin/posts/${encodeURIComponent(post.id)}`,
      {
        method: 'PUT',
        body: JSON.stringify({ is_published: nextPublished }),
      }
    );
    const data = (await res.json().catch(() => ({}))) as {
      post?: Post;
      error?: string;
    };
    if (!res.ok || !data.post?.id) {
      showToast(data.error || 'تعذر تحديث حالة النشر.');
      return;
    }
    await loadContent();
    showToast(nextPublished ? 'تم نشر المنشور للجميع.' : 'تم إخفاء المنشور كمسودة.');
  }

  async function handleDeletePost(id: string) {
    if (!isAdmin) return;
    const res = await adminFetch(`/api/admin/posts/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      showToast(data.error || 'تعذر حذف المنشور.');
      return;
    }
    await loadContent();
    showToast('تم حذف المنشور بنجاح.');
  }

  async function handleSeedInitialPosts(): Promise<SeedPostsResult> {
    if (!isAdmin) {
      return {
        ok: false,
        inserted: 0,
        skippedExisting: 0,
        totalInDatabase: 0,
        error: 'يلزم تسجيل الدخول بصلاحية الإدارة لتنفيذ النقل.',
      };
    }
    try {
      const res = await adminFetch('/api/admin/posts/seed', {
        method: 'POST',
      });
      const data = (await res.json().catch(() => ({}))) as Partial<SeedPostsResult> & {
        error?: string;
      };
      if (!res.ok) {
        const errorMsg =
          data.error || 'تعذر حفظ المحتوى المبدئي في قاعدة البيانات.';
        showToast(errorMsg);
        return {
          ok: false,
          source: data.source,
          inserted: Number(data.inserted ?? 0),
          skippedExisting: Number(data.skippedExisting ?? 0),
          totalInDatabase: Number(data.totalInDatabase ?? 0),
          error: errorMsg,
        };
      }
      await loadContent();
      const result: SeedPostsResult = {
        ok: true,
        source: data.source,
        inserted: Number(data.inserted ?? 0),
        skippedExisting: Number(data.skippedExisting ?? 0),
        totalInDatabase: Number(data.totalInDatabase ?? 0),
      };
      if (result.source === 'supabase') {
        showToast(
          `تم النقل: أُضيف ${result.inserted} وتُخطّي ${result.skippedExisting} — الإجمالي في Supabase: ${result.totalInDatabase}`
        );
      } else {
        showToast('تعذر التأكد من الحفظ في Supabase؛ الخادم يعمل دون مفتاح الخدمة.');
      }
      return result;
    } catch {
      const errorMsg = 'تعذر الاتصال بالخادم لتنفيذ نقل المحتوى.';
      showToast(errorMsg);
      return {
        ok: false,
        inserted: 0,
        skippedExisting: 0,
        totalInDatabase: 0,
        error: errorMsg,
      };
    }
  }

  async function handlePublishNotice(
    title: string,
    body: string,
    alsoSendPush = true
  ): Promise<boolean> {
    if (!isAdmin) return false;
    const res = await adminFetch('/api/admin/notifications', {
      method: 'POST',
      body: JSON.stringify({ title, body, alsoSendPush }),
    });
    const data = (await res.json().catch(() => ({}))) as {
      notification?: Notice;
      error?: string;
      pushSentCount?: number;
      pushSubscribers?: number;
      pushWarning?: string | null;
    };
    if (!res.ok || !data.notification?.id) {
      showToast(data.error || 'تعذر حفظ ونشر الإشعار في قاعدة البيانات.');
      return false;
    }

    deletedNoticeIdsRef.current.delete(data.notification.id);
    applyFetchedNotices([data.notification], { merge: true, isCache: true });
    const refreshed = await loadContent();
    const persisted = refreshed.notices.some(
      (n) => n.id === data.notification!.id
    );
    if (!refreshed.ok || !persisted) {
      showToast(
        refreshed.error ||
          'تعذر التحقق من ظهور الإشعار لجميع المستخدمين بعد الحفظ.'
      );
      return false;
    }

    if (alsoSendPush && data.pushWarning) {
      showToast(
        `تم نشر الإشعار داخل التطبيق، لكن تعذر إرسال تنبيه الأجهزة: ${data.pushWarning}`
      );
    } else if (alsoSendPush && (data.pushSubscribers ?? 0) > 0) {
      showToast(
        `تم نشر الإشعار للجميع وإرساله إلى ${data.pushSentCount ?? 0} من ${
          data.pushSubscribers ?? 0
        } جهاز.`
      );
    } else {
      showToast('تم نشر الإشعار لجميع الأعضاء في التطبيق.');
    }
    return true;
  }

  async function handleDeleteNotice(id: string) {
    if (!isAdmin) return;
    const res = await adminFetch(
      `/api/admin/notifications/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    );
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) {
      showToast(data.error || 'تعذر حذف الإشعار.');
      return;
    }
    deletedNoticeIdsRef.current.add(id);
    knownNoticeIdsRef.current.delete(id);
    const nextNotices = noticesRef.current.filter((n) => n.id !== id);
    noticesRef.current = nextNotices;
    setNotices(nextNotices);
    const cached = await loadOfflineContent().catch(() => null);
    if (cached) {
      void saveOfflineContent({
        ...cached,
        notices: (cached.notices || []).filter((n) => n.id !== id),
      });
    }
    await loadContent();
    showToast('تم حذف الإشعار.');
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
      <>
        <OpenInExternalBrowserBanner onNotifyToast={showToast} />
        <AuthScreen
          onMemberAuthenticated={async (
            user,
            loadedProfile,
            token,
            supabaseSession,
            referralMessage
          ) => {
            explicitSignOutRef.current = false;
            authSourceRef.current =
              supabase && supabaseSession ? 'supabase' : 'member-cookie';
            adminTokenRef.current = null;
            memberTokenRef.current = token ?? null;
            profileRoleRef.current = loadedProfile?.role;
            dailyQuizLoadedKeyRef.current = null;
            dailyQuizInFlightRef.current = null;
            setAdminToken(null);
            setMemberToken(token ?? null);
            setSessionUser(user);
            setProfile(loadedProfile);
            setEditingName(loadedProfile?.full_name ?? '');
            void saveOfflineSession({
              user,
              profile: loadedProfile,
              authSource: supabase && supabaseSession ? 'supabase' : 'member-cookie',
              savedAt: new Date().toISOString(),
            });
            if (supabase && supabaseSession) {
              await supabase.auth
                .setSession({
                  access_token: supabaseSession.access_token,
                  refresh_token: supabaseSession.refresh_token,
                })
                .catch(() => undefined);
            }
            await loadContent(null);
            setTab('الرئيسية');
            setShowWelcomeModal(true);
            if (referralMessage) {
              showToast(referralMessage);
            }
          }}
          onGuestAuthenticated={async (user, guestProfile, guestToken) => {
            explicitSignOutRef.current = false;
            authSourceRef.current = 'guest-cookie';
            adminTokenRef.current = null;
            memberTokenRef.current = guestToken;
            profileRoleRef.current = 'guest';
            dailyQuizLoadedKeyRef.current = null;
            dailyQuizInFlightRef.current = null;
            setAdminToken(null);
            setMemberToken(guestToken);
            setSessionUser(user);
            setProfile(guestProfile);
            setEditingName(guestProfile.full_name ?? 'زائر');
            void saveOfflineSession({
              user,
              profile: guestProfile,
              authSource: 'guest-cookie',
              savedAt: new Date().toISOString(),
            });
            await loadContent(null);
            setTab('الرئيسية');
            showToast('مرحباً بك كزائر! تُحفظ نقاطك وتقدمك تلقائياً على حسابك.');
          }}
          onAdminAuthenticated={handleAdminPasscodeAuthenticated}
        />
      </>
    );
  }

  const quickCards = [
    {
      title: 'القرآن الكريم',
      sub: 'قراءة صفحات المصحف والتفسير',
      category: 'آيات قرآنية',
      targetTab: 'القرآن' as AppTab,
      icon: <BookText size={18} />,
    },
    {
      title: 'الأذكار',
      sub: 'أذكار الصباح والمساء والنوم',
      category: 'أذكار',
      targetTab: 'المكتبة' as AppTab,
      icon: <Sparkles size={18} />,
    },
    {
      title: 'الأدعية',
      sub: 'أدعية صحيحة لكل حال',
      category: 'أدعية',
      targetTab: 'المكتبة' as AppTab,
      icon: <Heart size={18} />,
    },
    {
      title: 'قصص الأنبياء',
      sub: '٢٥ قصة كاملة × ٥٠ صفحة',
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
    { name: 'الرئيسية', icon: <House size={18} /> },
    { name: 'القرآن', icon: <BookText size={18} /> },
    { name: 'اختبر دينك', icon: <HelpCircle size={18} /> },
    { name: 'المكتبة', icon: <BookOpen size={18} /> },
    { name: 'المفضلة', icon: <Heart size={18} /> },
    {
      name: 'الإشعارات',
      icon: <Bell size={18} />,
      badge: unreadNoticesCount > 0 ? unreadNoticesCount : undefined,
    },
    { name: 'حسابي', icon: <UserRound size={18} /> },
  ];

  const showSurahMiniBar =
    surahPlayer.state.surahNumber !== null &&
    !(tab === 'القرآن' && (quranActiveView === 'audio' || quranActiveView === 'reader'));

  return (
    <div className="min-h-[100dvh] bg-[#060809] text-[#f1f2ec]">
      <main
        className={`relative w-full max-w-[480px] min-h-[100dvh] mx-auto bg-[radial-gradient(ellipse_at_85%_0%,rgba(33,105,77,0.14),transparent_36%)] bg-[#080a0c] sm:border-x sm:border-[#1a241e] ${
          showSurahMiniBar ? 'pb-40' : 'pb-24'
        }`}
      >
        <header className="sticky top-0 z-30 h-14 px-2 sm:px-3 flex items-center justify-between gap-1.5 bg-[#080a0c]/88 backdrop-blur-md border-b border-[#18221d]">
          <button
            type="button"
            onClick={() => setTab('الرئيسية')}
            className="flex items-center gap-1.5 sm:gap-2 text-right min-h-[44px] shrink-0"
          >
            <div
              className={`w-7 h-7 sm:w-8 sm:h-8 grid place-items-center text-[#c9ad72] bg-gradient-to-br from-[#193d30] to-[#0f1915] border border-[#2f5b47] shrink-0 overflow-hidden ${
                profile?.avatar_url ? 'rounded-full' : 'rounded-[10px]'
              }`}
            >
              {profile?.avatar_url ? (
                <img
                  src={profile.avatar_url}
                  alt=""
                  className="w-full h-full object-cover"
                />
              ) : (
                <Moon size={15} />
              )}
            </div>
            <span className="text-[12.5px] sm:text-[14px] font-bold text-[#f1f2ec] whitespace-nowrap tracking-[-0.01em]">
              زاد المسلم
            </span>
          </button>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <ConnectionStatusBadge />
            <PWAInstallButton compact />

            {isAdmin && (
              <button
                type="button"
                onClick={() => {
                  setShowNotificationSettings(false);
                  setTab('لوحة الإدارة');
                }}
                className={`min-h-[32px] px-2 rounded-full border text-[10.5px] font-medium flex items-center gap-1 transition-colors whitespace-nowrap ${
                  tab === 'لوحة الإدارة'
                    ? 'border-[#c9ad72] bg-[#2a2315] text-[#f0d89d]'
                    : 'border-[#54472a] bg-[#1b1811] text-[#c9ad72]'
                }`}
              >
                <ShieldCheck size={11} />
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
              className="relative min-w-[34px] min-h-[34px] rounded-[10px] border border-[#1d2822] bg-[#101613] text-[#b7c5bb] grid place-items-center"
            >
              <Bell size={16} />
              {unreadNoticesCount > 0 && (
                <span className="absolute top-1 left-1 min-w-[14px] h-[14px] px-1 rounded-full bg-[#c9ad72] text-[#080a0c] text-[9px] font-bold grid place-items-center tabular-nums">
                  {unreadNoticesCount}
                </span>
              )}
            </button>
          </div>
        </header>

        <OpenInExternalBrowserBanner onNotifyToast={showToast} />
        <OfflineIndicator />

        <div className="px-4 pt-4 space-y-5">
          {tab === 'الرئيسية' && (
            <>
              <button
                type="button"
                onClick={() => {
                  setShowNotificationSettings(false);
                  setTab('التذكيرات الإسلامية');
                }}
                aria-label="الإشعارات والتذكيرات الإسلامية"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-[14px] border border-[#2a4a3a] bg-gradient-to-l from-[#12241b] to-[#0d1411] hover:border-[#3e7358] flex items-center justify-between gap-2.5 text-right transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="w-7 h-7 rounded-[9px] bg-[#1a3a2b] border border-[#32674c] text-[#55c69a] grid place-items-center shrink-0">
                    <BellRing size={14} />
                  </span>
                  <span className="text-[12px] font-bold text-[#f1f2ec] truncate">
                    الإشعارات الإسلامية
                  </span>
                  <span className="text-[10px] font-medium text-[#83d2a7] truncate">
                    {webPush.isSubscribed && webPush.permission === 'granted'
                      ? '· مفعّلة'
                      : '· جدولة وتفعيل'}
                  </span>
                </div>

                <span className="shrink-0 flex items-center gap-1 text-[11px] font-semibold text-[#c9ad72] whitespace-nowrap">
                  <span>إدارة وجدولة</span>
                  <ChevronLeft size={14} />
                </span>
              </button>

              <PrayerAndDateBanner
                userId={sessionUser.id}
                getAuthHeaders={getUserAuthHeaders}
                onGamificationUpdated={(summary) =>
                  commitGamificationSummary(sessionUser.id, summary)
                }
                onNotifyToast={showToast}
              />

              {/* أكمل القراءة عند آخر موضع توقفت عنده */}
              <section
                aria-label="أكمل القراءة"
                className="rounded-[20px] border border-[#3a3320] bg-gradient-to-b from-[#17150e] to-[#0d1210] p-4 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-7 h-7 rounded-[9px] bg-[#262013] border border-[#564726] text-[#c9ad72] grid place-items-center shrink-0">
                      <BookOpen size={14} />
                    </span>
                    <h2 className="text-[14px] font-bold text-[#f4ead5]">
                      أكمل القراءة
                    </h2>
                  </div>
                  <span className="text-[10px] text-[#8ea095]">
                    آخر موضع توقفت عنده
                  </span>
                </div>

                {(() => {
                  const quranTime = lastQuranRead?.updated_at
                    ? new Date(lastQuranRead.updated_at).getTime()
                    : 0;
                  const postTime = lastPostRead?.updatedAt
                    ? new Date(lastPostRead.updatedAt).getTime()
                    : 0;
                  const matchedLastPost = lastPostRead
                    ? publishedPosts.find((p) => p.id === lastPostRead.postId) ||
                      null
                    : null;
                  const firstProphetPost =
                    publishedPosts.find((p) => p.category === 'قصص الأنبياء') ||
                    publishedPosts[0] ||
                    null;

                  const items: Array<{
                    key: string;
                    kind: string;
                    title: string;
                    subtitle: string;
                    order: number;
                    onClick: () => void;
                  }> = [];

                  if (lastQuranRead) {
                    items.push({
                      key: 'quran',
                      kind: 'القرآن الكريم',
                      title: `${lastQuranRead.surah_name} — صفحة ${toArDigits(
                        lastQuranRead.page_number
                      )}`,
                      subtitle: `الآية ${toArDigits(
                        lastQuranRead.ayah_number
                      )} · الجزء ${toArDigits(lastQuranRead.juz_number)}`,
                      order: quranTime,
                      onClick: () => {
                        setQuranOpenAudioNonce(0);
                        setQuranInitialJump({
                          surah: lastQuranRead.surah_number,
                          ayah: lastQuranRead.ayah_number,
                        });
                        setTab('القرآن');
                      },
                    });
                  }

                  if (lastPostRead && matchedLastPost) {
                    items.push({
                      key: 'post',
                      kind: lastPostRead.category,
                      title: lastPostRead.title,
                      subtitle:
                        lastPostRead.totalPages > 1
                          ? `صفحة ${toArDigits(
                              lastPostRead.pageIndex + 1
                            )} من ${toArDigits(lastPostRead.totalPages)}${
                              lastPostRead.pageHeading
                                ? ` · ${lastPostRead.pageHeading}`
                                : ''
                            }`
                          : matchedLastPost.reference || 'محتوى المكتبة',
                      order: postTime,
                      onClick: () => setSelectedPost(matchedLastPost),
                    });
                  }

                  if (items.length === 0) {
                    items.push({
                      key: 'quran-start',
                      kind: 'القرآن الكريم',
                      title: 'ابدأ وردك من المصحف الشريف',
                      subtitle: 'سورة الفاتحة · صفحة ١ من ٦٠٤',
                      order: 2,
                      onClick: () => {
                        setQuranOpenAudioNonce(0);
                        setQuranInitialJump(null);
                        setTab('القرآن');
                      },
                    });
                    if (firstProphetPost) {
                      items.push({
                        key: 'prophet-start',
                        kind: firstProphetPost.category,
                        title: firstProphetPost.title,
                        subtitle: '٥٠ صفحة موثقة بالقرآن والسنة',
                        order: 1,
                        onClick: () => setSelectedPost(firstProphetPost),
                      });
                    }
                  } else {
                    items.sort((a, b) => b.order - a.order);
                  }

                  return (
                    <div className="divide-y divide-white/[0.06]">
                      {items.map((row) => (
                        <button
                          key={row.key}
                          type="button"
                          onClick={row.onClick}
                          className="w-full py-2.5 first:pt-1 last:pb-0.5 flex items-center justify-between gap-3 text-right hover:opacity-90 transition-opacity"
                        >
                          <div className="min-w-0 flex-1">
                            <span className="block text-[10px] font-semibold text-[#55c69a]">
                              {row.kind}
                            </span>
                            <b className="block text-[13px] font-bold text-[#f1f2ec] truncate mt-0.5">
                              {row.title}
                            </b>
                            <small className="block text-[11px] text-[#9eb0a5] truncate mt-0.5">
                              {row.subtitle}
                            </small>
                          </div>
                          <span className="shrink-0 flex items-center gap-0.5 text-[11px] font-bold text-[#c9ad72]">
                            <span>متابعة</span>
                            <ChevronLeft size={15} />
                          </span>
                        </button>
                      ))}
                    </div>
                  );
                })()}
              </section>

              {/* بطاقة «اختبر دينك» وتحدي الـ 25 سؤالاً اليومي + هدف 5000 نقطة */}
              <section
                aria-label="اختبر دينك"
                className="rounded-[22px] border border-[#2f5b46] bg-gradient-to-b from-[#13261d] via-[#0f1713] to-[#0c110f] p-4 space-y-3.5"
              >
                <div className="flex items-start justify-between gap-2.5">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <span className="w-10 h-10 rounded-[13px] bg-[#1b3d2d] border border-[#3a7558] text-[#55c69a] grid place-items-center shrink-0">
                      <HelpCircle size={20} />
                    </span>
                    <div className="min-w-0">
                      <h2 className="text-[16px] font-bold text-[#f1f2ec]">
                        اختبر دينك
                      </h2>
                      <p className="text-[11px] text-[#9eb4a7] leading-[1.6] mt-0.5">
                        25 سؤالًا كل يوم.. زِد علمك وارفع رصيدك من الحسنات
                      </p>
                    </div>
                  </div>

                  <span
                    className={`shrink-0 px-2.5 py-1 rounded-[9px] border text-[10px] font-bold ${
                      dailyQuiz?.status === 'completed'
                        ? 'border-[#3e7356] bg-[#163124] text-[#83d2a7]'
                        : dailyQuiz?.status === 'in_progress'
                        ? 'border-[#614e25] bg-[#241d0f] text-[#f0d89d]'
                        : 'border-[#26352d] bg-[#111915] text-[#9cb0a4]'
                    }`}
                  >
                    {dailyQuiz?.statusArabic || 'لم تبدأ'}
                  </span>
                </div>

                {/* التقدم اليومي X / 25 */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-[#c6d3cb] font-medium">
                      تقدم اليوم:{' '}
                      <b className="text-[#f1f2ec] tabular-nums">
                        {toArDigits(dailyQuiz?.answeredCount ?? 0)} /{' '}
                        {toArDigits(dailyQuiz?.dailyTarget ?? 25)}
                      </b>
                    </span>
                    <span className="text-[#55c69a] font-bold tabular-nums">
                      صحيح: {toArDigits(dailyQuiz?.correctCount ?? 0)} · +
                      {toArDigits(dailyQuiz?.todayPointsEarned ?? 0)} نقطة
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#080c0a] border border-[#1f2d26] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-l from-[#3ca77a] to-[#55c69a] transition-all duration-300"
                      style={{
                        width: `${
                          dailyQuiz && dailyQuiz.dailyTarget > 0
                            ? Math.round(
                                (dailyQuiz.answeredCount / dailyQuiz.dailyTarget) * 100
                              )
                            : 0
                        }%`,
                      }}
                    />
                  </div>
                </div>

                {/* نقاط المستخدم + هدف 5000 نقطة */}
                {gamification &&
                  (() => {
                    const homeGam = reconcileGamificationSummary(gamification);
                    const homeBarWidth = getVisualProgressPercent(
                      homeGam.points,
                      homeGam.goal_target
                    );
                    return (
                      <div className="rounded-[14px] border border-[#2a382e] bg-[#0a100d] p-3 space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="flex items-center gap-1.5 text-[#f0d89d] font-semibold">
                            <Target size={13} className="text-[#c9ad72]" />
                            <span>هدف ٥٠٠٠ نقطة</span>
                          </span>
                          <span className="text-[#c9ad72] font-bold tabular-nums">
                            {toArDigits(homeGam.points)} /{' '}
                            {toArDigits(homeGam.goal_target)} (
                            {toArDigits(homeGam.goal_progress_percent)}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-[#060908] overflow-hidden">
                          <div
                            className="h-full rounded-full bg-gradient-to-l from-[#e0bc66] to-[#55c69a] transition-all duration-500"
                            style={{ width: `${homeBarWidth}%` }}
                          />
                        </div>
                      </div>
                    );
                  })()}

                {/* آخر إنجاز للمستخدم */}
                <div className="rounded-[12px] border border-[#223128] bg-[#0b120f] px-3 py-2 flex items-center gap-2 text-[11px] text-[#bfd2c6]">
                  <Trophy size={14} className="text-[#c9ad72] shrink-0" />
                  <span className="truncate">
                    آخر إنجاز:{' '}
                    {gamification?.last_achievement_label ||
                      (dailyQuiz?.stats.totalAnsweredEver
                        ? `أجبت على ${toArDigits(dailyQuiz.stats.totalAnsweredEver)} سؤالاً في اختبر دينك`
                        : 'ابدأ أول تحدٍ يومي واكسب +١٠ نقاط لكل إجابة صحيحة')}
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-2">
                  <button
                    type="button"
                    onClick={() => setTab('اختبر دينك')}
                    className="w-full min-h-[46px] rounded-[13px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[13px] font-bold flex items-center justify-center gap-2 shadow-[0_8px_22px_rgba(29,118,88,0.28)]"
                  >
                    <span>
                      {dailyQuiz?.status === 'in_progress'
                        ? `أكمل من حيث توقفت (${toArDigits(
                            (dailyQuiz.answeredCount || 0) + 1
                          )}/${toArDigits(dailyQuiz.dailyTarget)})`
                        : dailyQuiz?.status === 'completed'
                        ? 'عرض نتيجة ومراجعة تحدي اليوم'
                        : 'ابدأ تحدي اليوم'}
                    </span>
                    <ChevronLeft size={16} />
                  </button>
                </div>
              </section>

              {gamification &&
                (() => {
                  const cardGam = reconcileGamificationSummary(gamification);
                  return (
                    <button
                      type="button"
                      onClick={() => setTab('حسابي')}
                      className="w-full rounded-[18px] border border-[#2a3830] bg-[#0f1612] px-3.5 py-2.5 flex items-center justify-between gap-3 text-right hover:border-[#4b5f52] transition-colors"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-9 h-9 rounded-[11px] bg-[#272011] border border-[#564726] text-[#c9ad72] grid place-items-center shrink-0">
                          <Award size={17} />
                        </span>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 text-[12px] font-bold text-[#f1f2ec]">
                            <span className="tabular-nums text-[#f0d89d]">
                              {cardGam.points.toLocaleString('ar-EG')} نقطة
                            </span>
                            <span className="text-[#56645c]">·</span>
                            <span className="text-[11px] font-medium text-[#83d2a7] truncate">
                              {cardGam.badge_title}
                            </span>
                          </div>
                          <small className="flex items-center gap-1 text-[10px] text-[#9eb0a5] mt-0.5">
                            <Flame size={11} className="text-[#e09d55] shrink-0" />
                            <span>سلسلة {cardGam.streak_days} يوم</span>
                            <span>·</span>
                            <span className="text-[#c9ad72]">دعوة الأصدقاء</span>
                          </small>
                        </div>
                      </div>
                      <ChevronLeft size={16} className="text-[#c9ad72] shrink-0" />
                    </button>
                  );
                })()}

              <section className="relative overflow-hidden rounded-[24px] border border-[#28543f] p-5 bg-[radial-gradient(circle_at_12%_20%,rgba(45,110,76,0.34),transparent_48%),linear-gradient(135deg,#12251c,#0c1411_72%)]">
                <h1 className="text-[24px] font-bold leading-[1.48] text-[#f1f2ec] mb-2">
                  اقترب من الله،{' '}
                  <em className="not-italic text-[#83d2a7]">يطمئن قلبك.</em>
                </h1>
                <p className="text-[11px] text-[#a8b7ac]">
                  كلمات تضيء يومك، وذكرٌ يحيي قلبك.
                </p>
                <div className="border-t border-white/10 mt-3.5 pt-3 text-[#d8c28f] font-amiri text-[16px]">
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
                        setQuranOpenAudioNonce(0);
                        setQuranInitialJump(null);
                        setTab('القرآن');
                      } else {
                        setCategory(item.category);
                        setLibraryPage(1);
                        setTab(item.targetTab);
                      }
                    }}
                    className="relative text-right rounded-[18px] border border-[#202c26] bg-gradient-to-br from-[#131b17] to-[#0d1210] p-4 min-h-[108px] hover:border-[#315443] transition-colors"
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
                      className="min-h-[36px] px-2.5 text-[11px] text-[#a8c8b3] hover:text-[#f1f2ec]"
                    >
                      تبديل الذكر
                    </button>
                    <button
                      type="button"
                      onClick={resetTasbih}
                      aria-label="تصفير العداد"
                      className="min-w-[36px] min-h-[36px] rounded-[10px] text-[#93a098] hover:text-[#f1f2ec] grid place-items-center"
                    >
                      <RotateCcw size={14} />
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={incrementTasbih}
                  className="w-full min-h-[50px] rounded-[14px] bg-[#162d22] border border-[#2e5e47] hover:bg-[#1b382a] active:scale-[0.99] transition-transform flex items-center justify-between px-4"
                >
                  <span className="text-[12px] font-semibold text-[#a5e1bd]">
                    اضغط للتسبيح
                  </span>
                  <span className="text-[22px] font-bold text-[#c9ad72] tabular-nums">
                    {tasbihCount}
                  </span>
                </button>
              </section>

              <section className="rounded-[20px] border border-[#28503c] bg-gradient-to-l from-[#12261d] to-[#0d1411] p-4 flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <b className="block text-[13px] font-bold text-[#f1f2ec]">
                    التذكيرات الإسلامية التلقائية
                  </b>
                  <p className="text-[11px] text-[#9eb2a6] leading-[1.6] mt-0.5">
                    أذكار الصباح والمساء وورد القرآن والصلاة على النبي والاستغفار والصلوات الخمس.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setTab('التذكيرات الإسلامية')}
                  className="shrink-0 min-h-[42px] px-3.5 rounded-[12px] bg-gradient-to-l from-[#247656] to-[#3ca77a] text-white text-[12px] font-bold flex items-center gap-1.5 whitespace-nowrap"
                >
                  <BellRing size={14} />
                  <span>إدارة التذكيرات</span>
                </button>
              </section>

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

              <HomeBrandFooter />
            </>
          )}

          {tab === 'المكتبة' && (
            <section className="space-y-4">
              {category === 'الكل' ? (
                <div>
                  <span className="text-[11px] text-[#55c69a] font-semibold">
                    مكتبة شاملة ومنظمة
                  </span>
                  <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                    المكتبة الإيمانية
                  </h1>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      setCategory('الكل');
                      setQuery('');
                      setLibraryPage(1);
                    }}
                    className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 rounded-[12px] border border-[#24362c] bg-[#101713] hover:border-[#3b5d4b] text-[12px] font-semibold text-[#b8cec0] transition-colors"
                  >
                    <ChevronRight size={16} className="text-[#55c69a]" />
                    <span>العودة إلى أقسام المكتبة</span>
                  </button>

                  <div className="flex items-end justify-between gap-2">
                    <div>
                      <span className="text-[11px] text-[#55c69a] font-semibold">
                        المكتبة الإيمانية
                      </span>
                      <h1 className="text-[20px] font-bold text-[#f1f2ec] mt-0.5">
                        {category}
                      </h1>
                    </div>
                    <span className="text-[12px] text-[#8fa397] tabular-nums">
                      (
                      {toArDigits(
                        category === RARE_RECITATIONS_CATEGORY
                          ? RARE_RECITATIONS.length
                          : visiblePosts.length
                      )}
                      )
                    </span>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2.5 bg-[#101613] border border-[#223029] rounded-[14px] px-3.5 h-12 focus-within:border-[#55c69a]">
                <Search size={17} className="text-[#839188] shrink-0" />
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="ابحث عن قصة نبي، دعاء، ذكر، حديث، أو قارئ..."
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

              {category === RARE_RECITATIONS_CATEGORY ? (
                <Suspense fallback={lazySectionFallback}>
                  <RareRecitationsView
                    searchQuery={query}
                    onNotifyToast={showToast}
                  />
                </Suspense>
              ) : category === 'الكل' && query.trim() === '' ? (
                <div className="space-y-2.5">
                  {CONTENT_CATEGORIES.map((c) => {
                    const count = categoryCounts[c] ?? 0;
                    const meta = getLibraryCategoryMeta(c);
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => {
                          setCategory(c);
                          setLibraryPage(1);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="w-full flex items-center justify-between gap-3.5 text-right rounded-[18px] border border-[#1f2c25] bg-gradient-to-l from-[#121916] to-[#0c110f] hover:border-[#396851] active:scale-[0.99] px-4 py-3.5 transition-all"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <span
                            className={`w-12 h-12 rounded-[14px] border grid place-items-center shrink-0 ${meta.iconBoxClass}`}
                          >
                            {meta.icon}
                          </span>
                          <div className="min-w-0">
                            <b className="block text-[15px] font-bold text-[#f1f2ec] leading-snug">
                              {c}
                            </b>
                            <span className="block text-[12px] text-[#8fa397] mt-0.5 tabular-nums">
                              ({toArDigits(count)})
                            </span>
                          </div>
                        </div>
                        <ChevronLeft
                          size={19}
                          className="text-[#8ba094] shrink-0"
                        />
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() => {
                      setCategory(RARE_RECITATIONS_CATEGORY);
                      setLibraryPage(1);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className="w-full flex items-center justify-between gap-3.5 text-right rounded-[18px] border border-[#4a3e23] bg-gradient-to-l from-[#1d180e] via-[#131713] to-[#0c110f] hover:border-[#c9ad72]/70 active:scale-[0.99] px-4 py-3.5 transition-all"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <span className="w-12 h-12 rounded-[14px] border border-[#615029] bg-[#261f10] text-[#e7ca88] grid place-items-center shrink-0">
                        <Headphones size={21} />
                      </span>
                      <div className="min-w-0">
                        <b className="block text-[15px] font-bold text-[#f4ead5] leading-snug">
                          {RARE_RECITATIONS_CATEGORY}
                        </b>
                        <span className="block text-[11.5px] text-[#c9ad72] mt-0.5 tabular-nums">
                          حفلات نادرة وقرآن المغرب ({toArDigits(RARE_RECITATIONS.length)})
                        </span>
                      </div>
                    </div>
                    <ChevronLeft size={19} className="text-[#c9ad72] shrink-0" />
                  </button>
                </div>
              ) : (
                <>
                  {category === 'الكل' &&
                    query.trim() !== '' &&
                    (() => {
                      const qLower = query.trim().toLowerCase();
                      const matchedRecitations = RARE_RECITATIONS.filter((r) =>
                        `${r.title} ${r.reciter} ${r.surahs} ${r.occasion} ${r.type}`
                          .toLowerCase()
                          .includes(qLower)
                      );
                      if (matchedRecitations.length === 0) return null;
                      return (
                        <button
                          type="button"
                          onClick={() => setCategory(RARE_RECITATIONS_CATEGORY)}
                          className="w-full flex items-center justify-between gap-3 text-right rounded-[16px] border border-[#4a3e23] bg-gradient-to-l from-[#1c170d] to-[#0d1210] hover:border-[#c9ad72]/70 px-4 py-3 transition-colors"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="w-10 h-10 rounded-[12px] border border-[#615029] bg-[#261f10] text-[#e7ca88] grid place-items-center shrink-0">
                              <Headphones size={18} />
                            </span>
                            <div className="min-w-0">
                              <b className="block text-[13px] font-bold text-[#f4ead5]">
                                نتائج في قسم «{RARE_RECITATIONS_CATEGORY}»
                              </b>
                              <small className="block text-[11px] text-[#c9ad72] mt-0.5 tabular-nums">
                                وُجدت {toArDigits(matchedRecitations.length)} تلاوة صوتية مطابقة — اضغط للاستماع
                              </small>
                            </div>
                          </div>
                          <ChevronLeft size={17} className="text-[#c9ad72] shrink-0" />
                        </button>
                      );
                    })()}

                  <div className="space-y-3">
                    {pagedLibraryPosts.map((post) => (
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

                  {totalLibraryPages > 1 && (
                    <div className="flex items-center justify-between gap-2 rounded-[16px] border border-[#1e2a23] bg-[#0d1310] p-2.5">
                      <button
                        type="button"
                        disabled={safeLibraryPage <= 1}
                        onClick={() => {
                          setLibraryPage((p) => Math.max(1, p - 1));
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="min-h-[40px] px-3.5 rounded-[11px] border border-[#24332b] bg-[#121a16] text-[#e4ece7] text-[12px] font-bold flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
                      >
                        <ChevronRight size={15} />
                        <span>السابقة</span>
                      </button>

                      <span className="text-[11px] font-bold text-[#c9ad72] tabular-nums whitespace-nowrap">
                        صفحة {toArDigits(safeLibraryPage)} من {toArDigits(totalLibraryPages)}
                      </span>

                      <button
                        type="button"
                        disabled={safeLibraryPage >= totalLibraryPages}
                        onClick={() => {
                          setLibraryPage((p) => Math.min(totalLibraryPages, p + 1));
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="min-h-[40px] px-3.5 rounded-[11px] border border-[#4c3e24] bg-[#1e1910] text-[#f0d89d] text-[12px] font-bold flex items-center gap-1 disabled:opacity-40 whitespace-nowrap"
                      >
                        <span>التالية</span>
                        <ChevronLeft size={15} />
                      </button>
                    </div>
                  )}
                </>
              )}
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
                      onClick={() => {
                        setCategory('الكل');
                        setQuery('');
                        setLibraryPage(1);
                        setTab('المكتبة');
                      }}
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
                <Suspense fallback={lazySectionFallback}>
                  <NotificationSettingsView
                    supported={webPush.supported}
                    isIOSNeedsInstall={webPush.isIOSNeedsInstall}
                    permission={webPush.permission}
                    vapidConfigured={webPush.vapidConfigured}
                    isSubscribed={webPush.isSubscribed}
                    preferences={webPush.preferences}
                    busy={webPush.busy}
                    error={webPush.error}
                    onEnable={handleEnablePushWithPoints}
                    onDisable={webPush.disablePush}
                    onUpdatePreferences={webPush.updatePreferences}
                    onNotifyToast={showToast}
                    onBack={() => setShowNotificationSettings(false)}
                  />
                </Suspense>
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

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setTab('التذكيرات الإسلامية')}
                        className="min-h-[38px] px-3 rounded-[11px] border border-[#564726] bg-[#1c170e] text-[#f0d89d] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <BellRing size={14} />
                        <span>التذكيرات الإسلامية</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setShowNotificationSettings(true)}
                        className="min-h-[38px] px-3 rounded-[11px] border border-[#2a4537] bg-[#122019] text-[#9be0bc] text-[11px] font-semibold flex items-center gap-1.5 whitespace-nowrap"
                      >
                        <Settings size={14} />
                        <span>الإعدادات</span>
                      </button>
                    </div>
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
                          const res = await handleEnablePushWithPoints();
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
                            {new Date(notice.created_at).toLocaleString(
                              'ar-EG',
                              {
                                day: 'numeric',
                                month: 'long',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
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
                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleAvatarSelected}
                  className="hidden"
                />

                <div className="relative mb-3">
                  <div className="w-20 h-20 rounded-[24px] bg-[#1b3b2d] border-2 border-[#396e54] text-[#55c69a] grid place-items-center overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.45)]">
                    {uploadingAvatar ? (
                      <LoaderCircle size={26} className="animate-spin text-[#c9ad72]" />
                    ) : profile?.avatar_url ? (
                      <img
                        src={profile.avatar_url}
                        alt={profile.full_name || 'الصورة الشخصية'}
                        className="w-full h-full object-cover"
                      />
                    ) : isAdmin ? (
                      <ShieldCheck size={32} />
                    ) : (
                      <UserRound size={32} />
                    )}
                  </div>

                  {!isGuest && (
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      aria-label="تغيير الصورة الشخصية"
                      title="تغيير الصورة الشخصية"
                      className="absolute -bottom-1 -left-1 w-8 h-8 rounded-[10px] bg-gradient-to-l from-[#8d6e2f] to-[#c9ad72] text-[#080a0c] border-2 border-[#0e1210] grid place-items-center shadow-md active:scale-95 transition-transform disabled:opacity-60"
                    >
                      <Camera size={14} />
                    </button>
                  )}
                </div>

                <b className="text-[15px] font-bold text-[#f1f2ec]">
                  {isGuest
                    ? 'زائر زاد المسلم'
                    : (() => {
                        const pName = profile?.full_name?.trim();
                        if (
                          pName &&
                          pName !== 'عضو زاد المسلم' &&
                          pName !== 'مستخدم زاد المسلم'
                        ) {
                          return pName;
                        }
                        return (
                          pName ||
                          profile?.phone ||
                          sessionUser.phone ||
                          sessionUser.email ||
                          'عضو زاد المسلم'
                        );
                      })()}
                </b>
                <span
                  dir={isPasscodeAdmin || isGuest ? 'rtl' : 'ltr'}
                  className="text-[12px] text-[#93a098] mt-1"
                >
                  {isGuest
                    ? `معرّف الزائر: ${sessionUser.id.slice(0, 14)}…`
                    : profile?.phone || sessionUser.phone || sessionUser.email}
                </span>
                <div className="mt-2.5 flex items-center gap-2 text-[11px]">
                  <span
                    className={
                      isAdmin
                        ? 'text-[#c9ad72] font-semibold'
                        : isGuest
                        ? 'text-[#e0c892] font-semibold'
                        : 'text-[#55c69a]'
                    }
                  >
                    {isPasscodeAdmin
                      ? 'مدير المنصة (دخول برمز المرور)'
                      : isAdmin
                      ? 'مدير المنصة'
                      : isGuest
                      ? 'وضع الزائر (نقاطك وتقدمك محفوظان)'
                      : 'عضو في زاد المسلم'}
                  </span>
                </div>

                {!isGuest && (
                  <div className="mt-3 flex items-center gap-2">
                    <button
                      type="button"
                      disabled={uploadingAvatar}
                      onClick={() => avatarInputRef.current?.click()}
                      className="min-h-[36px] px-3.5 rounded-[10px] border border-[#2d5843] bg-[#14281f] text-[#a5e1bd] text-[11px] font-semibold flex items-center gap-1.5"
                    >
                      <Camera size={13} />
                      <span>{profile?.avatar_url ? 'تغيير الصورة' : 'إضافة صورة شخصية'}</span>
                    </button>
                    {profile?.avatar_url && (
                      <button
                        type="button"
                        disabled={uploadingAvatar}
                        onClick={() => void handleRemoveAvatar()}
                        aria-label="حذف الصورة الشخصية"
                        className="min-h-[36px] px-3 rounded-[10px] border border-[#3a2427] bg-[#1a1113] text-[#e08989] text-[11px] font-semibold flex items-center gap-1"
                      >
                        <Trash2 size={13} />
                        <span>إزالة</span>
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isGuest && (
                <GuestUpgradeCard
                  initialCountryCode={profile?.country_code}
                  initialTimezone={profile?.timezone}
                  getAuthHeaders={getUserAuthHeaders}
                  onUpgraded={async (
                    user,
                    upgradedProfile,
                    token,
                    supabaseSession
                  ) => {
                    authSourceRef.current =
                      supabase && supabaseSession ? 'supabase' : 'member-cookie';
                    adminTokenRef.current = null;
                    memberTokenRef.current = token;
                    profileRoleRef.current = 'member';
                    dailyQuizLoadedKeyRef.current = null;
                    dailyQuizInFlightRef.current = null;
                    setAdminToken(null);
                    setMemberToken(token);
                    setSessionUser(user);
                    setProfile(upgradedProfile);
                    setEditingName(upgradedProfile.full_name ?? '');
                    void saveOfflineSession({
                      user,
                      profile: upgradedProfile,
                      authSource:
                        supabase && supabaseSession
                          ? 'supabase'
                          : 'member-cookie',
                      savedAt: new Date().toISOString(),
                    });
                    if (supabase && supabaseSession) {
                      await supabase.auth
                        .setSession({
                          access_token: supabaseSession.access_token,
                          refresh_token: supabaseSession.refresh_token,
                        })
                        .catch(() => undefined);
                    }
                    await loadGamification();
                    await loadDailyQuiz({ force: true });
                    showToast(
                      'تمت ترقية حسابك بنجاح ونقل جميع نقاطك وتقدمك!'
                    );
                  }}
                />
              )}

              <PointsAndReferralCard
                summary={gamification}
                loading={gamificationLoading}
                onClaimReferral={handleClaimReferralCode}
                onNotifyToast={showToast}
                onRetryLoad={() => void loadGamification()}
              />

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

              {!isPasscodeAdmin && !isGuest && (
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
                onClick={() => setTab('التذكيرات الإسلامية')}
                className="w-full flex items-center justify-between gap-3 text-right p-4 rounded-[18px] border border-[#4a3e23] bg-[#14120c] hover:border-[#c9ad72]/60 transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-10 h-10 rounded-[12px] bg-[#272011] text-[#c9ad72] grid place-items-center shrink-0">
                    <Sparkles size={18} />
                  </span>
                  <div className="min-w-0">
                    <b className="block text-[13px] font-bold text-[#f4ead5]">
                      التذكيرات الإسلامية
                    </b>
                    <small className="block text-[11px] text-[#9eb0a5] mt-0.5">
                      أذكار الصباح والمساء، ورد القرآن، الاستغفار، ومواقيت الصلاة التلقائية
                    </small>
                  </div>
                </div>
                <ChevronLeft size={18} className="text-[#c9ad72] shrink-0" />
              </button>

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

          {tab === 'اختبر دينك' && (
            <Suspense fallback={lazySectionFallback}>
              <QuizSection
                userId={sessionUser.id}
                daily={dailyQuiz}
                loading={dailyQuizLoading}
                summary={gamification}
                getAuthHeaders={getUserAuthHeaders}
                onRefreshDaily={() => loadDailyQuiz({ force: true })}
                onUpdateQuizState={(nextDaily, nextSummary) => {
                  quizMutationEpochRef.current += 1;
                  const merged = mergeDailyQuizStates(dailyQuizRef.current, nextDaily);
                  dailyQuizRef.current = merged;
                  dailyQuizLoadedKeyRef.current = `${sessionUser.id}:${merged.dayDate}`;
                  setDailyQuiz(merged);
                  saveQuizSnapshot(sessionUser.id, merged);
                  void saveOfflineDailyQuiz(sessionUser.id, merged);
                  commitGamificationSummary(sessionUser.id, nextSummary);
                }}
                onNotifyToast={showToast}
              />
            </Suspense>
          )}

          {tab === 'القرآن' && (
            <Suspense fallback={lazySectionFallback}>
              <QuranSection
                userKey={sessionUser.id}
                getAuthHeaders={getUserAuthHeaders}
                initialJump={quranInitialJump}
                openAudioNonce={quranOpenAudioNonce}
                onViewChange={setQuranActiveView}
                onNotifyToast={showToast}
                onProgressSaved={() => {
                  refreshContinueReading(sessionUser.id);
                  void triggerGamificationAction('quran_read', {
                    silentIfNoAward: true,
                  });
                }}
              />
            </Suspense>
          )}

          {tab === 'التذكيرات الإسلامية' && (
            <Suspense fallback={lazySectionFallback}>
              <IslamicRemindersView
                supported={webPush.supported}
                isIOSNeedsInstall={webPush.isIOSNeedsInstall}
                permission={webPush.permission}
                isSubscribed={webPush.isSubscribed}
                currentEndpoint={webPush.currentEndpoint}
                pushBusy={webPush.busy}
                onEnablePush={handleEnablePushWithPoints}
                getAuthHeaders={getUserAuthHeaders}
                onNotifyToast={showToast}
                onBack={() => setTab('الرئيسية')}
              />
            </Suspense>
          )}

          {tab === 'لوحة الإدارة' && isAdmin && (
            <Suspense fallback={lazySectionFallback}>
              <AdminDashboard
                posts={posts}
                notices={notices}
                hasDatabasePosts={hasDatabasePosts}
                isDemoMode={false}
                currentPushEndpoint={webPush.currentEndpoint}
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
            </Suspense>
          )}
        </div>

        {toast && (
          <button
            type="button"
            onClick={() => setToast(null)}
            className={`fixed z-40 left-1/2 -translate-x-1/2 max-w-[90%] rounded-[13px] bg-[#1d3629] border border-[#3f6f54] px-4 py-2.5 text-[#dbf3e3] text-[12px] flex items-center gap-2 shadow-[0_12px_32px_rgba(0,0,0,0.65)] ${
              showSurahMiniBar ? 'bottom-36' : 'bottom-20'
            }`}
          >
            <Check size={15} className="text-[#55c69a] shrink-0" />
            <span>{toast}</span>
          </button>
        )}

        {showSurahMiniBar &&
          (() => {
            const st = surahPlayer.state;
            const pct =
              st.duration > 0
                ? Math.min(100, (st.currentTime / st.duration) * 100)
                : 0;
            return (
              <div className="fixed bottom-[66px] left-1/2 -translate-x-1/2 z-30 w-[calc(100%-16px)] max-w-[464px] rounded-[16px] border border-[#365644] bg-[#0e1813]/96 backdrop-blur-md shadow-[0_10px_28px_rgba(0,0,0,0.65)] overflow-hidden">
                <div className="w-full h-1 bg-[#080d0b]" dir="ltr">
                  <div
                    className="h-full bg-gradient-to-r from-[#3ca77a] to-[#c9ad72] transition-[width] duration-150"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <div className="px-3 py-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setQuranInitialJump(null);
                      setQuranOpenAudioNonce((n) => n + 1);
                      setTab('القرآن');
                    }}
                    className="flex items-center gap-2.5 min-w-0 flex-1 text-right"
                  >
                    <span className="w-9 h-9 rounded-[10px] bg-[#193b2c] border border-[#32674c] text-[#55c69a] grid place-items-center shrink-0">
                      <Headphones size={16} />
                    </span>
                    <div className="min-w-0">
                      <b className="block text-[12.5px] font-bold text-[#f4ead5] truncate">
                        {st.surahName}
                      </b>
                      <small className="block text-[10.5px] text-[#9eb4a7] truncate">
                        {st.reciterName}
                      </small>
                    </div>
                  </button>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => surahPlayer.seekBy(-15)}
                      aria-label="تأخير ١٥ ثانية"
                      className="w-8 h-8 rounded-[9px] border border-[#24382d] bg-[#122019] text-[#d7e4dc] grid place-items-center"
                    >
                      <RotateCcw size={13} />
                    </button>

                    <button
                      type="button"
                      onClick={() => void surahPlayer.togglePlayPause()}
                      aria-label={st.isPlaying ? 'إيقاف مؤقت' : 'تشغيل'}
                      className="w-9 h-9 rounded-[10px] bg-[#247656] text-white grid place-items-center"
                    >
                      {st.isBuffering ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : st.isPlaying ? (
                        <Pause size={15} />
                      ) : (
                        <Play size={15} />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => surahPlayer.seekBy(15)}
                      aria-label="تقديم ١٥ ثانية"
                      className="w-8 h-8 rounded-[9px] border border-[#24382d] bg-[#122019] text-[#d7e4dc] grid place-items-center"
                    >
                      <RotateCw size={13} />
                    </button>

                    <button
                      type="button"
                      onClick={surahPlayer.stop}
                      aria-label="إغلاق المشغل"
                      className="w-8 h-8 rounded-[9px] border border-[#422a2d] bg-[#1b1214] text-[#e39b9b] grid place-items-center"
                    >
                      <X size={13} />
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

        <nav
          aria-label="التنقل الرئيسي"
          className="fixed bottom-0 left-1/2 -translate-x-1/2 z-30 w-full max-w-[480px] h-16 pb-safe px-0.5 sm:px-1 grid grid-cols-7 items-center bg-[#0b0f0d]/92 backdrop-blur-lg border-t border-[#1e2a23]"
        >
          {bottomNavItems.map((item) => {
            const active = tab === item.name;
            return (
              <button
                key={item.name}
                type="button"
                onClick={() => {
                  setShowNotificationSettings(false);
                  if (item.name === 'المكتبة') {
                    setCategory('الكل');
                    setQuery('');
                    setLibraryPage(1);
                  }
                  if (item.name === 'القرآن') {
                    setQuranOpenAudioNonce(0);
                    setQuranInitialJump(null);
                  }
                  setTab(item.name);
                }}
                className={`relative min-h-[48px] min-w-0 px-0.5 flex flex-col items-center justify-center gap-0.5 sm:gap-1 transition-colors ${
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
                <span className="w-full text-center text-[8.5px] min-[390px]:text-[9.5px] leading-tight tracking-[-0.02em] min-[390px]:tracking-normal font-medium truncate">
                  {item.name}
                </span>
              </button>
            );
          })}
        </nav>

        <WelcomeModal
          open={showWelcomeModal}
          onStartJourney={() => {
            setShowWelcomeModal(false);
            setShowNotificationSettings(false);
            setTab('الرئيسية');
          }}
        />

        <PushPermissionPromptModal
          open={showPushPromptModal}
          supported={webPush.supported}
          isIOSNeedsInstall={webPush.isIOSNeedsInstall}
          permission={webPush.permission}
          busy={webPush.busy}
          onEnable={handleEnablePushWithPoints}
          onDismiss={dismissPushPrompt}
        />

        <OnboardingTourModal
          open={onboarding.isOpen}
          onStartNow={onboarding.completeOnboarding}
        />

        <PostReaderModal
          post={selectedPost}
          userKey={sessionUser.id}
          isFavorite={selectedPost ? favorites.includes(selectedPost.id) : false}
          onClose={() => setSelectedPost(null)}
          onToggleFavorite={toggleFavorite}
          onCopy={copyPost}
          onReadingProgress={setLastPostRead}
        />

        <AvatarCropModal
          file={pendingAvatarFile}
          onCancel={() => setPendingAvatarFile(null)}
          onConfirm={(croppedDataUrl) => {
            setPendingAvatarFile(null);
            void uploadCroppedAvatar(croppedDataUrl);
          }}
        />
      </main>
    </div>
  );
}
