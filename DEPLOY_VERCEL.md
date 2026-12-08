# Auto-Deploy KS BOT to Vercel via Git

This guide explains how to push **KS BOT** to GitHub and configure **Vercel** for automatic deployments on every push to `main` (Production) and on Pull Requests (Preview).

---

## Prerequisites

- **Git** installed locally ([git-scm.com](https://git-scm.com/) or `winget install Git.Git` on Windows)
- A **GitHub** account and repository ([https://github.com/nihoa009-collab/KIMSENG-AI.git](https://github.com/nihoa009-collab/KIMSENG-AI))
- A **Vercel** account ([vercel.com](https://vercel.com/)) connected to your GitHub account
- **Node.js 20+**

---

## 1. Initialize Git & Push to GitHub

`.gitignore` already excludes `.env*` (except `.env.example`), `node_modules/`, `.next/`, `.playwright-auth/`, and `data/` so local secrets, portal sessions, and queue files are not committed.

Run these commands in PowerShell from `c:\KS BOT`:

```powershell
git init
git branch -M main
git add .
git status   # verify no .env.local, .playwright-auth/, or data/ files are staged
git commit -m "Initial commit: KS BOT with Vercel auto-deploy support"
git remote add origin https://github.com/nihoa009-collab/KIMSENG-AI.git
git push -u origin main
```

---

## 2. Connect to Vercel for Auto-Deploy

### Option A (Recommended): Vercel Git Integration
1. Go to [https://vercel.com/new](https://vercel.com/new) and sign in with GitHub.
2. Select **Import** next to your `nihoa009-collab/KIMSENG-AI` GitHub repository.
3. Confirm the Next.js project settings:
   - **Framework Preset:** `Next.js`
   - **Install Command:** `npm install`
   - **Build Command:** `npm run build`
   - **Output Directory:** `.next`
4. Add the environment variables from Step 3 below, then click **Deploy**.
5. Once linked, every `git push origin main` automatically triggers a new Production deployment, and every PR/branch push creates a Preview deployment.

### Option B: Vercel CLI
If you prefer linking and deploying from the terminal:

```powershell
npx.cmd vercel login
npx.cmd vercel link
npx.cmd vercel --prod
```

*(Note: Auto-deploy on `git push` still requires connecting the Git repository in the Vercel dashboard under **Project → Settings → Git** or using GitHub Actions below.)*

---

## 3. Connect Neon Postgres & Environment Variables on Vercel

### Option 1 (Recommended): Vercel Marketplace Neon Integration
1. In your **Vercel Project Dashboard → Storage → Create Database → Neon (Postgres)** (or run `npx.cmd vercel integration add neon` after linking).
2. Vercel automatically injects `DATABASE_URL` and `POSTGRES_URL` into your project's environment variables.

### Option 2: External Neon Console Account
1. Create a free project at [console.neon.tech](https://console.neon.tech/).
2. Copy the **Pooled** connection string (`postgres://...`) and add it in **Vercel Project → Settings → Environment Variables** as `DATABASE_URL`.

> **Zero Manual Migrations:** KS BOT automatically creates its Postgres tables (`ks_kimseng_bookings`, `ks_bookmebus_bookings`, `ks_app_state`) on first database request when `DATABASE_URL` (or `POSTGRES_URL`) is set. When unset locally, KS BOT falls back to local JSON files under `data/` and `.playwright-auth/`.

In **Vercel Project → Settings → Environment Variables**, also add the portal credentials from `.env.example` for **Production** (and **Preview** if desired):

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon Postgres connection string (auto-set by Neon integration or copied from Neon Console) |
| `KIMSENG_EMAIL` | Login email for `admin.kimsengexpress.com` |
| `KIMSENG_PASSWORD` | Login password for `admin.kimsengexpress.com` |
| `BOOKMEBUS_USERNAME` | Login username for `kimsengexpress.bookmebus.com` |
| `BOOKMEBUS_PASSWORD` | Login password for `kimsengexpress.bookmebus.com` |

> **Note:** Redeploy after adding or updating environment variables so the new values take effect.

---

## 4. Optional: GitHub Actions Auto-Deploy Workflow

If you prefer deploying via GitHub Actions instead of Vercel's built-in Git integration, create `.github/workflows/vercel-deploy.yml`:

```yaml
name: Deploy to Vercel

on:
  push:
    branches:
      - main

jobs:
  deploy:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
      - name: Install Vercel CLI
        run: npm install --global vercel@latest
      - name: Pull Vercel Environment
        run: vercel pull --yes --environment=production --token=${{ secrets.VERCEL_TOKEN }}
        env:
          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
      - name: Build Project Artifacts
        run: vercel build --prod --token=${{ secrets.VERCEL_TOKEN }}
        env:
          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
      - name: Deploy to Vercel
        run: vercel deploy --prebuilt --prod --token=${{ secrets.VERCEL_TOKEN }}
        env:
          VERCEL_ORG_ID: ${{ secrets.VERCEL_ORG_ID }}
          VERCEL_PROJECT_ID: ${{ secrets.VERCEL_PROJECT_ID }}
```

Add `VERCEL_TOKEN`, `VERCEL_ORG_ID`, and `VERCEL_PROJECT_ID` under **GitHub Repo → Settings → Secrets and variables → Actions** (found via `vercel link` in `.vercel/project.json` and your Vercel Account Tokens).

---

## 5. Persistent Team Storage & Runtime Notes on Vercel Serverless

1. **Neon Postgres Persistence Across Teammates (Automatic when `DATABASE_URL` is set):**
   - `src/lib/db.ts`, `src/lib/store.ts`, `src/lib/bookmebus-store.ts`, `src/lib/kimseng-bot.ts`, and `src/lib/bookmebus-bot.ts` automatically use **Neon Postgres** whenever `DATABASE_URL` or `POSTGRES_URL` is present—sharing booking queues and `Clear History` filters across all serverless instances and teammates, while Kimseng Express and BookMeBus login sessions/credentials are isolated per browser/device using the `HttpOnly` `ks_device_id` cookie (`<key>:<deviceId>` in `ks_app_state`).
   - Without `DATABASE_URL`, Vercel falls back to `/tmp/ks-bot`, which is **ephemeral** per container and not shared across teammates.

2. **Playwright Browser Mode ("Show Browser Window"):**
   - Vercel Serverless Functions cannot launch a visible desktop Chromium window, and the standard `playwright` Chromium binary is not bundled into serverless functions.
   - On Vercel, keep **Show Browser Window** unchecked so KS BOT uses its fast REST API execution path (~1–3s). If you ever need full Playwright Chromium browser automation alongside local disk storage, run KS BOT locally or on a persistent Node/Docker server.
