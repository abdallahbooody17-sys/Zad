import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export type ContentCategory =
  | 'أدعية'
  | 'أذكار'
  | 'آيات قرآنية'
  | 'أحاديث'
  | 'قصص الأنبياء'
  | 'خواطر إيمانية';

const ALLOWED_CATEGORIES: ContentCategory[] = [
  'أدعية',
  'أذكار',
  'آيات قرآنية',
  'أحاديث',
  'قصص الأنبياء',
  'خواطر إيمانية',
];

export interface StoredPost {
  id: string;
  title: string;
  body: string;
  category: ContentCategory;
  reference: string | null;
  is_published: boolean;
  created_at: string;
  updated_at: string;
}

export interface StoredNotice {
  id: string;
  title: string;
  body: string;
  created_at: string;
}

interface ContentStore {
  posts: StoredPost[];
  notices: StoredNotice[];
}

interface AdminAuthStore {
  passcodeHash: string | null;
}

export interface StoredMember {
  id: string;
  phone: string;
  email: string;
  full_name: string;
  role: 'member';
  passwordHash: string;
  created_at: string;
}

function normalizePhone(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, '').trim();
}

function isValidPhone(phone: string): boolean {
  return /^(010|011|012|015)\d{8}$/.test(phone);
}

function phoneToInternalEmail(phone: string): string {
  return `p${phone}@phone.zadalmuslim.app`;
}

interface MembersStore {
  members: StoredMember[];
}

const SESSION_SECRET =
  process.env.ADMIN_SESSION_SECRET?.trim() ||
  crypto.randomBytes(32).toString('hex');

const DEFAULT_POSTS: StoredPost[] = [
  {
    id: 'starter-1',
    title: 'دعاء راحة القلب وانشراح الصدر',
    body: 'اللهم إني أسألك راحةً في القلب، وسكينةً في النفس، وطمأنينةً لا تزول، وقرباً منك يا أرحم الراحمين. اللهم اهدِ قلوبنا وسدّد خطانا واجعل القرآن ربيع قلوبنا ونور صدورنا.',
    category: 'أدعية',
    reference: 'أدعية مأثورة',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'starter-2',
    title: 'ألا بذكر الله تطمئن القلوب',
    body: '﴿ الَّذِينَ آمَنُوا وَتَطْمَئِنُّ قُلُوبُهُم بِذِكْرِ اللَّهِ ۗ أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ ﴾',
    category: 'آيات قرآنية',
    reference: 'سورة الرعد — الآية ٢٨',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'starter-3',
    title: 'سيد الاستغفار',
    body: 'اللهم أنت ربي لا إله إلا أنت، خلقتني وأنا عبدك، وأنا على عهدك ووعدك ما استطعت، أعوذ بك من شر ما صنعت، أبوء لك بنعمتك عليّ، وأبوء بذنبي فاغفر لي فإنه لا يغفر الذنوب إلا أنت.',
    category: 'أذكار',
    reference: 'صحيح البخاري',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'starter-4',
    title: 'أحب الأعمال إلى الله أدومها',
    body: 'قال رسول الله ﷺ: «أَحَبُّ الأَعْمَالِ إِلَى اللَّهِ تَعَالَى أَدْوَمُهَا وَإِنْ قَلَّ».',
    category: 'أحاديث',
    reference: 'متفق عليه — رواه البخاري ومسلم',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'starter-5',
    title: 'من قصة نبي الله يونس عليه السلام في الظلمات',
    body: 'حين ابتلع الحوت نبي الله يونس عليه السلام في ظلمات البحر والليل والبطن، لم ينقطع أمله بالله، بل نادى من أعماق قلبه: ﴿ لَّا إِلَٰهَ إِلَّا أَنتَ سُبْحَانَكَ إِنِّي كُنتُ مِنَ الظَّالِمِينَ ﴾. فاستجاب الله له ونجّاه من الغمّ، ليعلمنا أن التوحيد والاعتراف والتسبيح مفاتيح الفرج مهما اشتدت الكروب.',
    category: 'قصص الأنبياء',
    reference: 'سورة الأنبياء — عبرة قرآنية',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
  {
    id: 'starter-6',
    title: 'السكينة تبدأ بالرضا',
    body: 'كلما سار العبد إلى ربه بقلبٍ راضٍ بما قسمه الله له، أبدله الله سعةً في الصدر وبركةً في الوقت ونوراً في البصيرة لا يشتريه مال الدنيا.',
    category: 'خواطر إيمانية',
    reference: 'تأملات يومية',
    is_published: true,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  },
];

const DEFAULT_NOTICES: StoredNotice[] = [
  {
    id: 'notice-starter-1',
    title: 'مرحباً بك في منصة زاد المسلم',
    body: 'تذكّر وردك اليومي من أذكار الصباح والمساء، واحفظ ما يلامس قلبك في المفضلة للعودة إليه في أي وقت.',
    created_at: new Date().toISOString(),
  },
];

let memoryAuthStore: AdminAuthStore = { passcodeHash: null };
let memoryMembersStore: MembersStore = { members: [] };
let memoryContentStore: ContentStore = {
  posts: [...DEFAULT_POSTS],
  notices: [...DEFAULT_NOTICES],
};

function resolveStorePath(filename: string): string {
  const localDir = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(localDir)) {
      fs.mkdirSync(localDir, { recursive: true });
    }
    const testPath = path.join(localDir, filename);
    return testPath;
  } catch {
    return path.join('/tmp', `zad_${filename}`);
  }
}

function readJsonStore<T>(filename: string, fallback: T): T {
  const primary = resolveStorePath(filename);
  const tmpPath = path.join('/tmp', `zad_${filename}`);
  for (const candidate of [primary, tmpPath]) {
    try {
      if (fs.existsSync(candidate)) {
        return JSON.parse(fs.readFileSync(candidate, 'utf8')) as T;
      }
    } catch {
      // Try fallback
    }
  }
  return fallback;
}

function writeJsonStore<T>(filename: string, data: T): void {
  const primary = resolveStorePath(filename);
  try {
    fs.writeFileSync(primary, JSON.stringify(data, null, 2), 'utf8');
    return;
  } catch {
    // Fallback to /tmp for read-only serverless environments
  }
  try {
    fs.writeFileSync(
      path.join('/tmp', `zad_${filename}`),
      JSON.stringify(data, null, 2),
      'utf8'
    );
  } catch {
    // Keep in-memory state if filesystem is completely read-only
  }
}

function getAuthStore(): AdminAuthStore {
  const loaded = readJsonStore<AdminAuthStore>('admin-auth.json', memoryAuthStore);
  memoryAuthStore = loaded;
  return loaded;
}

function saveAuthStore(next: AdminAuthStore): void {
  memoryAuthStore = next;
  writeJsonStore('admin-auth.json', next);
}

function getMembersStore(): MembersStore {
  const loaded = readJsonStore<MembersStore>('members-store.json', memoryMembersStore);
  memoryMembersStore = loaded;
  return loaded;
}

function saveMembersStore(next: MembersStore): void {
  memoryMembersStore = next;
  writeJsonStore('members-store.json', next);
}

function getContentStore(): ContentStore {
  const loaded = readJsonStore<ContentStore>('content-store.json', memoryContentStore);
  memoryContentStore = loaded;
  return loaded;
}

function saveContentStore(next: ContentStore): void {
  memoryContentStore = next;
  writeJsonStore('content-store.json', next);
}

function getEnvPasscode(): string {
  return (process.env.ADMIN_PASSCODE || '').trim();
}

function hashSecret(secret: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(secret, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function timingSafeTextMatch(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

function verifyScryptHash(secret: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(secret, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

function verifyAdminPasscode(passcode: string): boolean {
  const envPasscode = getEnvPasscode();
  if (envPasscode) {
    return timingSafeTextMatch(passcode, envPasscode);
  }
  const authStore = getAuthStore();
  if (authStore.passcodeHash) {
    return verifyScryptHash(passcode, authStore.passcodeHash);
  }
  return false;
}

function signSessionToken(payloadData: {
  role: 'admin' | 'member';
  sub?: string;
  email?: string;
}): string {
  const payload = {
    ...payloadData,
    iat: Date.now(),
    exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    jti: crypto.randomBytes(12).toString('hex'),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  return `${payloadB64}.${sigB64}`;
}

function verifySessionToken(
  token: string
): { role: 'admin' | 'member'; sub?: string; email?: string } | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');

  const sigBuf = Buffer.from(sigB64);
  const expectedBuf = Buffer.from(expectedSig);
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

  try {
    const parsed = JSON.parse(
      Buffer.from(payloadB64, 'base64url').toString('utf8')
    ) as { role?: string; sub?: string; email?: string; exp?: number };
    if (
      (parsed.role !== 'admin' && parsed.role !== 'member') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return {
      role: parsed.role,
      sub: parsed.sub,
      email: parsed.email,
    };
  } catch {
    return null;
  }
}

function requireAdmin(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'مطلوب تسجيل دخول الأدمن أولاً.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const verified = verifySessionToken(token);
  if (!verified || verified.role !== 'admin') {
    res.status(401).json({ error: 'انتهت صلاحية جلسة الأدمن أو الرمز غير صالح.' });
    return;
  }
  next();
}

function requireMember(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يرجى تسجيل الدخول أولاً.' });
    return;
  }
  const token = header.slice('Bearer '.length).trim();
  const verified = verifySessionToken(token);
  if (!verified || verified.role !== 'member' || !verified.sub) {
    res.status(401).json({ error: 'انتهت صلاحية الجلسة، يرجى تسجيل الدخول مجدداً.' });
    return;
  }
  (req as Request & { memberId?: string }).memberId = verified.sub;
  next();
}

function normalizeSupabaseUrl(raw?: string): string | null {
  if (!raw) return null;
  let trimmed = raw.trim();
  if (!trimmed || trimmed.includes('YOUR_PROJECT')) return null;
  if (!/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  try {
    const parsed = new URL(trimmed);
    if (
      parsed.hostname === 'supabase.com' ||
      parsed.hostname === 'app.supabase.com'
    ) {
      const match = parsed.pathname.match(
        /\/(?:dashboard\/)?project\/([a-z0-9]{10,30})/i
      );
      if (match) {
        return `https://${match[1]}.supabase.co`;
      }
      return null;
    }
    return parsed.origin;
  } catch {
    return null;
  }
}

function getSupabaseAdminClient(): SupabaseClient | null {
  const url = normalizeSupabaseUrl(
    process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  );
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  if (
    !url ||
    !serviceKey ||
    serviceKey.includes('YOUR_SUPABASE')
  ) {
    return null;
  }
  return createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

function validatePostBody(raw: unknown): {
  title: string;
  body: string;
  category: ContentCategory;
  reference: string | null;
  is_published: boolean;
} | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  const body = typeof obj.body === 'string' ? obj.body.trim() : '';
  const category = typeof obj.category === 'string' ? obj.category.trim() : '';
  const reference =
    typeof obj.reference === 'string' && obj.reference.trim()
      ? obj.reference.trim().slice(0, 140)
      : null;
  const is_published =
    typeof obj.is_published === 'boolean' ? obj.is_published : true;

  if (!title || title.length > 200 || !body || body.length > 15000) {
    return null;
  }
  if (!ALLOWED_CATEGORIES.includes(category as ContentCategory)) {
    return null;
  }

  return {
    title,
    body,
    category: category as ContentCategory,
    reference,
    is_published,
  };
}

export function createApiRouter(): express.Router {
  const router = express.Router();
  router.use(express.json({ limit: '1mb' }));

  // Public content read (used when Supabase client is not configured)
  router.get('/content', async (_req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const [{ data: posts }, { data: notices }] = await Promise.all([
        sb
          .from('posts')
          .select('*')
          .eq('is_published', true)
          .order('created_at', { ascending: false }),
        sb
          .from('notifications')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(30),
      ]);
      res.json({
        source: 'supabase',
        posts: posts ?? [],
        notices: notices ?? [],
      });
      return;
    }

    const store = getContentStore();
    res.json({
      source: 'server-store',
      posts: store.posts.filter((p) => p.is_published !== false),
      notices: store.notices,
    });
  });

  // Admin passcode status
  router.get('/admin/status', (_req: Request, res: Response) => {
    const envPasscode = getEnvPasscode();
    if (envPasscode) {
      res.json({ configured: true, mode: 'env' });
      return;
    }
    const authStore = getAuthStore();
    if (authStore.passcodeHash) {
      res.json({ configured: true, mode: 'claimed' });
      return;
    }
    res.json({ configured: false, mode: 'unclaimed' });
  });

  // One-time first-run admin passcode setup (locks automatically once claimed or when env is set)
  router.post('/admin/setup', (req: Request, res: Response) => {
    if (getEnvPasscode()) {
      res.status(409).json({
        error: 'تم تعيين رمز مرور الأدمن عبر متغير البيئة ADMIN_PASSCODE.',
      });
      return;
    }
    const existing = getAuthStore();
    if (existing.passcodeHash) {
      res.status(409).json({
        error: 'تم إعداد رمز مرور الأدمن مسبقاً. استخدم تسجيل الدخول برمز المرور.',
      });
      return;
    }

    const rawPasscode =
      req.body && typeof req.body.passcode === 'string'
        ? req.body.passcode.trim()
        : '';
    if (rawPasscode.length < 4 || rawPasscode.length > 128) {
      res.status(400).json({
        error: 'يجب أن يتكون رمز المرور من 4 خانات على الأقل.',
      });
      return;
    }

    saveAuthStore({ passcodeHash: hashSecret(rawPasscode) });
    const token = signSessionToken({ role: 'admin' });
    res.status(201).json({ token });
  });

  // Admin passcode login
  router.post('/admin/login', (req: Request, res: Response) => {
    const envPasscode = getEnvPasscode();
    const authStore = getAuthStore();
    if (!envPasscode && !authStore.passcodeHash) {
      res.status(409).json({
        error: 'لم يتم إعداد رمز مرور الأدمن بعد. يرجى تعيين الرمز أولاً.',
      });
      return;
    }

    const rawPasscode =
      req.body && typeof req.body.passcode === 'string'
        ? req.body.passcode.trim()
        : '';
    if (!rawPasscode) {
      res.status(400).json({ error: 'يرجى إدخال رمز مرور الأدمن.' });
      return;
    }

    if (!verifyAdminPasscode(rawPasscode)) {
      res.status(401).json({ error: 'رمز مرور الأدمن غير صحيح.' });
      return;
    }

    const token = signSessionToken({ role: 'admin' });
    res.json({ token });
  });

  router.get('/admin/verify', requireAdmin, (_req: Request, res: Response) => {
    res.json({ valid: true });
  });

  // Member registration by name + 11-digit phone + password (always role = 'member')
  router.post('/member/register', (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    const phone = normalizePhone(obj.phone);
    const password = typeof obj.password === 'string' ? obj.password : '';
    const fullName =
      typeof obj.fullName === 'string' ? obj.fullName.trim().slice(0, 100) : '';

    if (fullName.length < 2) {
      res.status(400).json({ error: 'يرجى إدخال اسمك (حرفين على الأقل).' });
      return;
    }
    if (!isValidPhone(phone)) {
      res.status(400).json({
        error:
          'يرجى إدخال رقم هاتف مكون من 11 رقماً بالإنجليزية يبدأ بـ 010 أو 011 أو 012 أو 015.',
      });
      return;
    }
    if (password.length < 6 || password.length > 128) {
      res
        .status(400)
        .json({ error: 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل.' });
      return;
    }

    const store = getMembersStore();
    if (store.members.some((m) => m.phone === phone)) {
      res.status(409).json({
        error: 'رقم الهاتف مسجل بالفعل. سجّل الدخول مباشرة.',
        code: 'PHONE_EXISTS',
      });
      return;
    }

    const created: StoredMember = {
      id: crypto.randomUUID(),
      phone,
      email: phone,
      full_name: fullName,
      role: 'member',
      passwordHash: hashSecret(password),
      created_at: new Date().toISOString(),
    };

    saveMembersStore({ members: [created, ...store.members] });
    const token = signSessionToken({
      role: 'member',
      sub: created.id,
      email: created.phone,
    });

    res.status(201).json({
      token,
      user: {
        id: created.id,
        phone: created.phone,
        email: created.phone,
        full_name: created.full_name,
        role: 'member',
      },
    });
  });

  // Member login by 11-digit phone + password
  router.post('/member/login', (req: Request, res: Response) => {
    const obj = (req.body || {}) as Record<string, unknown>;
    const phone = normalizePhone(obj.phone);
    const password = typeof obj.password === 'string' ? obj.password : '';

    if (!isValidPhone(phone)) {
      res.status(400).json({
        error:
          'يرجى إدخال رقم هاتف مكون من 11 رقماً بالإنجليزية يبدأ بـ 010 أو 011 أو 012 أو 015.',
      });
      return;
    }
    if (!password) {
      res.status(400).json({ error: 'يرجى إدخال كلمة المرور.' });
      return;
    }

    const store = getMembersStore();
    const member = store.members.find((m) => m.phone === phone);
    if (!member) {
      res.status(404).json({
        error: 'رقم الهاتف غير مسجل بعد. اختر «أنشئ حساباً» وأدخل اسمك للدخول فوراً.',
        code: 'USER_NOT_FOUND',
      });
      return;
    }

    if (!verifyScryptHash(password, member.passwordHash)) {
      res.status(401).json({ error: 'كلمة المرور غير صحيحة.' });
      return;
    }

    const token = signSessionToken({
      role: 'member',
      sub: member.id,
      email: member.phone,
    });

    res.json({
      token,
      user: {
        id: member.id,
        phone: member.phone,
        email: member.phone,
        full_name: member.full_name || null,
        role: 'member',
      },
    });
  });

  // Member profile update (name only; role cannot be changed)
  router.patch('/member/profile', requireMember, (req: Request, res: Response) => {
    const memberId = (req as Request & { memberId?: string }).memberId;
    const fullName =
      req.body && typeof req.body.fullName === 'string'
        ? req.body.fullName.trim().slice(0, 100)
        : '';

    const store = getMembersStore();
    const idx = store.members.findIndex((m) => m.id === memberId);
    if (idx === -1) {
      res.status(404).json({ error: 'الحساب غير موجود.' });
      return;
    }

    store.members[idx] = {
      ...store.members[idx],
      full_name: fullName,
    };
    saveMembersStore(store);

    res.json({
      user: {
        id: store.members[idx].id,
        phone: store.members[idx].phone,
        email: store.members[idx].phone,
        full_name: store.members[idx].full_name || null,
        role: 'member',
      },
    });
  });

  // Optional Supabase instant-confirm signup helper when SUPABASE_SERVICE_ROLE_KEY is configured
  router.post('/member/supabase-signup', async (req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    if (!sb) {
      res.status(501).json({ error: 'خدمة التسجيل المباشر لـ Supabase غير مفعلة على الخادم.' });
      return;
    }

    const obj = (req.body || {}) as Record<string, unknown>;
    const phone = normalizePhone(obj.phone);
    const password = typeof obj.password === 'string' ? obj.password : '';
    const fullName =
      typeof obj.fullName === 'string' ? obj.fullName.trim().slice(0, 100) : '';

    if (!isValidPhone(phone) || password.length < 6) {
      res
        .status(400)
        .json({ error: 'يرجى إدخال رقم هاتف صحيح وكلمة مرور من 6 أحرف على الأقل.' });
      return;
    }

    const { data, error } = await sb.auth.admin.createUser({
      email: phoneToInternalEmail(phone),
      password,
      email_confirm: true,
      user_metadata: { phone, full_name: fullName },
    });

    if (error || !data.user) {
      res.status(400).json({ error: error?.message || 'تعذر إنشاء الحساب.' });
      return;
    }

    res.status(201).json({ ok: true });
  });

  // Admin: list all posts (including drafts) & notifications
  router.get('/admin/posts', requireAdmin, async (_req: Request, res: Response) => {
    const sb = getSupabaseAdminClient();
    if (sb) {
      const [{ data: posts, error: pErr }, { data: notices, error: nErr }] =
        await Promise.all([
          sb.from('posts').select('*').order('created_at', { ascending: false }),
          sb
            .from('notifications')
            .select('*')
            .order('created_at', { ascending: false })
            .limit(30),
        ]);
      if (pErr || nErr) {
        res.status(500).json({ error: (pErr || nErr)?.message });
        return;
      }
      res.json({
        source: 'supabase',
        posts: posts ?? [],
        notices: notices ?? [],
      });
      return;
    }

    const store = getContentStore();
    res.json({
      source: 'server-store',
      posts: store.posts,
      notices: store.notices,
    });
  });

  // Admin: create post
  router.post('/admin/posts', requireAdmin, async (req: Request, res: Response) => {
    const parsed = validatePostBody(req.body);
    if (!parsed) {
      res.status(400).json({ error: 'بيانات المنشور غير مكتملة أو غير صالحة.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    if (sb) {
      const { data, error } = await sb
        .from('posts')
        .insert(parsed)
        .select('*')
        .single();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.status(201).json({ post: data });
      return;
    }

    const now = new Date().toISOString();
    const created: StoredPost = {
      id: crypto.randomUUID(),
      ...parsed,
      created_at: now,
      updated_at: now,
    };
    const store = getContentStore();
    saveContentStore({
      ...store,
      posts: [created, ...store.posts],
    });
    res.status(201).json({ post: created });
  });

  // Admin: seed starter posts into Supabase
  router.post(
    '/admin/posts/seed',
    requireAdmin,
    async (_req: Request, res: Response) => {
      const sb = getSupabaseAdminClient();
      if (sb) {
        const rows = DEFAULT_POSTS.map(
          ({ title, body, category, reference, is_published }) => ({
            title,
            body,
            category,
            reference,
            is_published,
          })
        );
        const { error } = await sb.from('posts').insert(rows);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.status(201).json({ ok: true });
        return;
      }

      const store = getContentStore();
      if (store.posts.length === 0) {
        saveContentStore({ ...store, posts: [...DEFAULT_POSTS] });
      }
      res.status(201).json({ ok: true });
    }
  );

  // Admin: update post
  router.put('/admin/posts/:id', requireAdmin, async (req: Request, res: Response) => {
    const id = String(req.params.id || '').trim();
    if (!id || id.length > 100) {
      res.status(400).json({ error: 'معرف المنشور غير صالح.' });
      return;
    }

    const sb = getSupabaseAdminClient();
    const obj = (req.body || {}) as Record<string, unknown>;

    // Allow partial toggle of is_published OR full post update
    if (
      Object.keys(obj).length === 1 &&
      typeof obj.is_published === 'boolean'
    ) {
      if (sb) {
        const { data, error } = await sb
          .from('posts')
          .update({ is_published: obj.is_published })
          .eq('id', id)
          .select('*')
          .single();
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.json({ post: data });
        return;
      }

      const store = getContentStore();
      const idx = store.posts.findIndex((p) => p.id === id);
      if (idx === -1) {
        res.status(404).json({ error: 'المنشور غير موجود.' });
        return;
      }
      store.posts[idx] = {
        ...store.posts[idx],
        is_published: obj.is_published,
        updated_at: new Date().toISOString(),
      };
      saveContentStore(store);
      res.json({ post: store.posts[idx] });
      return;
    }

    const parsed = validatePostBody(req.body);
    if (!parsed) {
      res.status(400).json({ error: 'بيانات المنشور غير صالحة.' });
      return;
    }

    if (sb) {
      const { data, error } = await sb
        .from('posts')
        .update(parsed)
        .eq('id', id)
        .select('*')
        .single();
      if (error) {
        res.status(500).json({ error: error.message });
        return;
      }
      res.json({ post: data });
      return;
    }

    const store = getContentStore();
    const idx = store.posts.findIndex((p) => p.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'المنشور غير موجود.' });
      return;
    }
    store.posts[idx] = {
      ...store.posts[idx],
      ...parsed,
      updated_at: new Date().toISOString(),
    };
    saveContentStore(store);
    res.json({ post: store.posts[idx] });
  });

  // Admin: delete post
  router.delete(
    '/admin/posts/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف المنشور غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminClient();
      if (sb) {
        const { error } = await sb.from('posts').delete().eq('id', id);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.json({ ok: true });
        return;
      }

      const store = getContentStore();
      saveContentStore({
        ...store,
        posts: store.posts.filter((p) => p.id !== id),
      });
      res.json({ ok: true });
    }
  );

  // Admin: publish notification
  router.post(
    '/admin/notifications',
    requireAdmin,
    async (req: Request, res: Response) => {
      const obj = (req.body || {}) as Record<string, unknown>;
      const title = typeof obj.title === 'string' ? obj.title.trim() : '';
      const body = typeof obj.body === 'string' ? obj.body.trim() : '';

      if (!title || title.length > 200 || !body || body.length > 4000) {
        res.status(400).json({ error: 'يرجى إدخال عنوان ونص الإشعار.' });
        return;
      }

      const sb = getSupabaseAdminClient();
      if (sb) {
        const { data, error } = await sb
          .from('notifications')
          .insert({ title, body })
          .select('*')
          .single();
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.status(201).json({ notification: data });
        return;
      }

      const created: StoredNotice = {
        id: crypto.randomUUID(),
        title,
        body,
        created_at: new Date().toISOString(),
      };
      const store = getContentStore();
      saveContentStore({
        ...store,
        notices: [created, ...store.notices],
      });
      res.status(201).json({ notification: created });
    }
  );

  // Admin: delete notification
  router.delete(
    '/admin/notifications/:id',
    requireAdmin,
    async (req: Request, res: Response) => {
      const id = String(req.params.id || '').trim();
      if (!id || id.length > 100) {
        res.status(400).json({ error: 'معرف الإشعار غير صالح.' });
        return;
      }

      const sb = getSupabaseAdminClient();
      if (sb) {
        const { error } = await sb.from('notifications').delete().eq('id', id);
        if (error) {
          res.status(500).json({ error: error.message });
          return;
        }
        res.json({ ok: true });
        return;
      }

      const store = getContentStore();
      saveContentStore({
        ...store,
        notices: store.notices.filter((n) => n.id !== id),
      });
      res.json({ ok: true });
    }
  );

  return router;
}
