# زاد المسلم — نسخة ويب موبايل

منصة إيمانية عربية RTL بتصميم داكن فاخر (أسود مع أخضر زمردي ولمسات ذهبية)، مبنية بـ React + Vite + TypeScript + Express + Supabase. المشروع مخصص للويب على الهواتف فقط (لا يوجد تطبيق Android أو APK).

## المميزات الأساسية
- **دخول الأعضاء**: تسجيل حساب جديد وتسجيل الدخول بالبريد الإلكتروني وكلمة المرور عبر Supabase Auth (حسابات الأعضاء تصبح `member` دائماً ولا يمكن لأي عضو ترقية نفسه).
- **دخول الأدمن برمز المرور**: شاشة مخصصة للأدمن تطلب **رمز مرور الأدمن** فقط، ويتم التحقق منه على الخادم بأمان عبر `ADMIN_PASSCODE` أو التعيين الأولي المشفر (`scrypt`)، مع إصدار جلسة موقّعة في الذاكرة فقط.
- **لوحة إدارة متكاملة للأدمن**: إضافة الأدعية والأذكار والآيات القرآنية والأحاديث وقصص الأنبياء والخواطر الإيمانية وتعديلها ونشرها أو حفظها كمسودة وحذفها.
- **نظام إشعارات للأعضاء**: إرسال وحذف الإشعارات من لوحة الإدارة مع عداد للإشعارات غير المقروءة.
- **المكتبة والمفضلة**: بحث فوري، تصفية حسب القسم، نافذة قراءة مريحة مع تكبير/تصغير الخط ونسخ النص، ومفضلة محفوظة، ومسبحة إلكترونية يومية.

## 1) إعداد قاعدة بيانات Supabase
1. افتح https://supabase.com وأنشئ مشروعاً جديداً.
2. من **SQL Editor** افتح ملف `supabase/schema.sql` والصق محتواه كاملاً ثم اضغط **Run**.
3. من **Project Settings > API** انسخ:
   - **Project URL** -> `VITE_SUPABASE_URL`
   - **anon public key** -> `VITE_SUPABASE_ANON_KEY`
   - **service_role secret key** -> `SUPABASE_SERVICE_ROLE_KEY` (يُستخدم على الخادم فقط لإدارة المنشورات والإشعارات عند دخول الأدمن برمز المرور).
4. أنشئ ملف `.env.local` (انسخه من `.env.example`) وضع القيم، مع تحديد `ADMIN_PASSCODE` برمز مرور الأدمن الخاص بك.
5. **تنبيه أمان**: لا تضع أبداً `SUPABASE_SERVICE_ROLE_KEY` أو `ADMIN_PASSCODE` ببادئة `VITE_` ولا ترفعهما إلى GitHub.

## 2) التشغيل محلياً
يتطلب Node.js 20 أو أحدث:
```bash
npm install
npm run dev
```

## 3) النشر على Vercel والربط مع GitHub
1. ارفع المشروع إلى مستودع GitHub (ملف `.env.local` مستثنى تلقائياً عبر `.gitignore`).
2. في لوحة **Vercel** اختر **Add New Project** واربط مستودع GitHub.
3. في **Environment Variables** أضف:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
   - `ADMIN_PASSCODE`
   - `VAPID_PUBLIC_KEY` و `VITE_VAPID_PUBLIC_KEY` (نفس المفتاح العام)
   - `VAPID_PRIVATE_KEY` (سري على الخادم فقط)
   - `VAPID_SUBJECT` (مثل `mailto:admin@yourdomain.com`)
   - `CRON_SECRET` (نص عشوائي لحماية مسار `/api/cron/daily-reminders`)
4. لتوليد مفاتيح VAPID مرة واحدة من جهازك:
   ```bash
   npx web-push generate-vapid-keys
   ```
5. اضغط **Deploy** (ملف `vercel.json` و`api/index.ts` مهيئان تلقائياً للعمل مع الواجهة والخادم وCron التذكيرات اليومية).
6. ملاحظة مهمة حول جدول Cron في `vercel.json`: الجدولة الحالية `0 5 * * *` (مرة يومياً) متوافقة مع خطة Vercel المجانية (Hobby). إذا كنت على خطة **Vercel Pro** وتريد تشغيل التذكيرات بدقة كل 15 دقيقة حسب الوقت المحدد لكل تذكير، غيّر `schedule` في `vercel.json` إلى `*/15 * * * *`.
7. بعد النشر، أضف رابط Vercel في **Supabase > Authentication > URL Configuration**.

