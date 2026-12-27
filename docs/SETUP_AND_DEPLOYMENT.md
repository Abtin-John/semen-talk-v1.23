# SEMEN — Free-Tier Setup & Deployment Guide (Supabase + Netlify)

This guide walks through configuring your free-tier Supabase backend and deploying SEMEN to Netlify without Docker, a VPS, or paid dependencies.

---

## 1. Create Your Free Supabase Project

1. Sign in to [Supabase](https://supabase.com/) and create a new project (Free Tier).
2. Note your **Project URL** (`https://<project-ref>.supabase.co`) and **Anon Public Key** from **Project Settings → API**.

---

## 2. Run the PostgreSQL Migrations

Open **SQL Editor** in your Supabase Dashboard (or use the Supabase CLI):

```bash
supabase link --project-ref YOUR_PROJECT_REF
supabase db push
```

Or paste and execute the files in order inside the Supabase SQL Editor:
1. `supabase/migrations/0001_initial_schema.sql`
2. `supabase/migrations/0002_rls_and_storage.sql`

This creates all normalized tables, username uniqueness indexes, atomic `change_my_username` RPC, Row Level Security (RLS) policies, and private/public Storage buckets (`avatars`, `covers`, `chat-media`, `party-media`, `voice-notes`).

---

## 3. Deploy the `auth-username` Edge Function & Configure Owner Bootstrap

SEMEN never asks users for emails or phone numbers. All registration, login, password changes, and Owner-only password resets run securely through `supabase/functions/auth-username/index.ts`.

Set the Edge Function secrets and deploy:

```bash
supabase secrets set \
  OWNER_BOOTSTRAP_USERNAME="your_chosen_owner_username" \
  USERNAME_AUTH_PEPPER="$(openssl rand -hex 32)" \
  ALLOWED_ORIGINS="http://localhost:3000,https://your-site.netlify.app"

supabase functions deploy auth-username --no-verify-jwt
```

> **Disable Open Email Signup**: In **Supabase Dashboard → Authentication → Providers → Email** (or **Sign In / Providers**), turn **Allow new users to sign up** to **OFF**. This blocks direct `/auth/v1/signup` calls while `auth-username` continues to create Username-Only accounts securely via `auth.admin.createUser`.

> **Owner Bootstrap**: When the first account registers with the exact username configured in `OWNER_BOOTSTRAP_USERNAME`, the Edge Function automatically assigns the `owner` role (only if no Owner exists yet). Never hardcode passwords in source code.

---

## 4. Configure Local Environment Variables

Create a `.env` file locally (never commit it):

```env
VITE_SUPABASE_URL="https://YOUR_PROJECT_REF.supabase.co"
VITE_SUPABASE_ANON_KEY="YOUR_SUPABASE_ANON_KEY"
VITE_APP_URL="http://localhost:3000"
```

Start the development server:

```bash
npm install
npm run dev
```

---

## 5. Deploy to Netlify (Free Tier)

1. Push your repository to GitHub/GitLab.
2. Connect the repository in **Netlify → Add new site**.
3. Build command: `npm run build` · Publish directory: `dist` (already configured in `netlify.toml`).
4. Add environment variables in Netlify **Site settings → Environment variables**:
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_APP_URL` (your `https://...netlify.app` URL)
5. Deploy! `netlify.toml` handles SPA fallback, `X-Robots-Tag: noindex` on `/app/*`, `/login`, and `/register`, while keeping `/` and `/install` search-engine discoverable.

---

## 6. PWA Verification Checklist

- Visit the deployed HTTPS site on Chrome/Edge (Desktop or Android) or Safari (iOS).
- Use the in-app **Install App** button (or Safari **Share → Add to Home Screen**).
- Launch from home screen / desktop launcher to verify **standalone** mode with the official SEMEN icon.
