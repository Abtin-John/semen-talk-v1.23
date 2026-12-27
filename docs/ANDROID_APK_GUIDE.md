# راهنمای تبدیل و ساخت Android APK پروژه SEMEN (Capacitor)

پروژه **SEMEN** اکنون با **Capacitor 7** برای اندروید آماده شده است. از آنجا که محیط ابری فعلی فاقد Java/Android SDK است، می‌توانید فایل `.apk` را به یکی از دو روش زیر بسازید.

---

## پیش‌نیازهای اتصال (قبل از گرفتن APK)

### ۱. تنظیم `ALLOWED_ORIGINS` در Supabase
هر ۴ Edge Function پروژه (`auth-username`، `web-push-send`، `webrtc-ice-config` و `media-retention-cleanup`) دارای محدودیت CORS هستند.  
این مقدار را در سکرت **`ALLOWED_ORIGINS`** پروژه Supabase اضافه کنید تا درخواست‌های داخل APK مسدود نشوند:

```
https://localhost,https://your-production-domain.netlify.app
```

### ۲. تنظیم متغیرهای فرانت‌اند برای Build
برای اینکه نسخه APK به سرور واقعی Supabase وصل شود، این متغیرها باید هنگام `npm run build` وجود داشته باشند:
- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`
- `VITE_VAPID_PUBLIC_KEY` *(اختیاری — برای Web Push)*

### ۳. تماس صوتی/تصویری پایدار روی اینترنت موبایل (اختیاری اما پیشنهادی)
در سکرت‌های Supabase یکی از گزینه‌های TURN را برای `webrtc-ice-config` فعال کنید:
- **Cloudflare Realtime TURN**: `CLOUDFLARE_TURN_TOKEN_ID` و `CLOUDFLARE_TURN_API_TOKEN`
- یا سرور **coturn**: `TURN_URLS` و `TURN_SHARED_SECRET`

### ۴. نوتیفیکیشن پس‌زمینه وقتی اپ کاملاً بسته است (FCM — کد آماده شده)
پلاگین `@capacitor/push-notifications`، جدول `public.fcm_push_tokens` (مایگریشن `0012_fcm_push_tokens.sql`)، رجیستر خودکار در کلاینت (`src/lib/nativePush.ts`) و ارسال‌کننده **FCM HTTP v1** در `supabase/functions/web-push-send` پیاده‌سازی شده‌اند. فقط این ۳ اتصال باقی مانده است:
1. مایگریشن **`supabase/migrations/0012_fcm_push_tokens.sql`** را روی دیتابیس Supabase اجرا کنید و تابع **`web-push-send`** را دوباره دیپلوی کنید.
2. در **Firebase Console** یک پروژه بسازید، اپ اندروید با package name برابر **`app.semen.social`** اضافه کنید و فایل **`google-services.json`** را دانلود کنید:
   - برای بیلد محلی: فایل را در مسیر `android/app/google-services.json` بگذارید (در `.gitignore` ثبت شده).
   - برای بیلد خودکار GitHub Actions: محتوای Base64 فایل را در سکرت **`GOOGLE_SERVICES_JSON_BASE64`** قرار دهید.
3. از بخش **Firebase Project Settings → Service Accounts → Generate new private key** فایل JSON را بگیرید و محتوای آن را در سکرت **`FCM_SERVICE_ACCOUNT_JSON`** سوپابیس ذخیره کنید (هرگز با پیشوند `VITE_` یا داخل گیت قرار ندهید).

---

## روش ۱: ساخت خودکار APK بدون نصب Android Studio (GitHub Actions)

فایل `.github/workflows/build-android-apk.yml` آماده شده است:

1. پروژه را به مخزن **GitHub** خود Push کنید.
2. در GitHub به مسیر **Settings → Secrets and variables → Actions** بروید و این سکرت‌ها را بسازید:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_VAPID_PUBLIC_KEY` *(اختیاری — برای Web Push)*
   - `GOOGLE_SERVICES_JSON_BASE64` *(اختیاری — محتوای Base64 فایل `google-services.json` برای نوتیفیکیشن FCM)*
3. از تب **Actions** روی **Build Android APK** بزنید و **Run workflow** را انتخاب کنید.
4. پس از اتمام بیلد، فایل **`SEMEN-debug-apk`** (`app-debug.apk`) را دانلود و روی گوشی نصب کنید.

---

## روش ۲: ساخت محلی با Android Studio

1. **Android Studio** (همراه با Android SDK 35 و JDK 21) را نصب کنید.
2. در ریشه پروژه، فایل `.env` خود را با `VITE_SUPABASE_URL` و `VITE_SUPABASE_ANON_KEY` بسازید.
3. دستورات زیر را اجرا کنید:
   ```bash
   npm install
   npm run android:sync
   npm run android:open
   ```
4. در Android Studio از منوی **Build → Build Bundle(s) / APK(s) → Build APK(s)** خروجی APK را بگیرید.
5. برای انتشار نهایی (Release)، فایل Keystore (`.jks`) را بسازید و امضا کنید (در `.gitignore` ثبت شده تا هیچ‌وقت روی Git نرود).

---

## مجوزهای تنظیم‌شده در `AndroidManifest.xml`
- `INTERNET` و `ACCESS_NETWORK_STATE`
- `CAMERA` (تماس تصویری و ویدیو مسیج دایره‌ای)
- `RECORD_AUDIO` و `MODIFY_AUDIO_SETTINGS` (ویس و تماس صوتی)
- `ACCESS_FINE_LOCATION` و `ACCESS_COARSE_LOCATION` (موقعیت مکانی و لایو لوکیشن)
- `POST_NOTIFICATIONS`، `VIBRATE` و `WAKE_LOCK`
- ویژگی‌های سخت‌افزاری دوربین/فلش/GPS با `android:required="false"` تنظیم شده‌اند تا نصب روی همه دستگاه‌ها امکان‌پذیر باشد.

## تغییر نام پکیج یا آیکون اپ
- **نام و آیدی اپ**: در `capacitor.config.json` (`appId`, `appName`) و `android/app/build.gradle`.
- **آیکون‌های لانچر اندروید**: می‌توانید فایل‌های `android/app/src/main/res/mipmap-*` را با آیکون نهایی SEMEN جایگزین کنید (مثلاً با ابزار Image Asset Studio در Android Studio).
