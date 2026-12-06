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

## 3. Environment Variables on Vercel

In **Vercel Project → Settings → Environment Variables**, add the credentials from `.env.example` for **Production** (and **Preview** if desired):

| Variable | Description |
|---|---|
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

## 5. Important KS BOT Runtime Caveats on Vercel Serverless

Before relying on a Vercel deployment for live bookings, note two architectural differences between local Windows execution and Vercel Serverless Functions:

1. **`/tmp` fallback for `data/` and `.playwright-auth/` (ephemeral on Vercel):**
   - `src/lib/store.ts` and `src/lib/bookmebus-store.ts` (`data/`), as well as `src/lib/kimseng-bot.ts` and `src/lib/bookmebus-bot.ts` (`.playwright-auth/`), now automatically fall back to `os.tmpdir()/ks-bot` (`/tmp/ks-bot`) when `process.env.VERCEL === "1"` so writes do not fail on Vercel's read-only deployment directory.
   - However, `/tmp` on Vercel Serverless is **ephemeral** across cold starts/invocations. Set the 4 environment variables in Step 3 so portal logins can re-authenticate automatically, and move queue/session storage to an external store (e.g., Vercel Blob, Upstash Redis, or Postgres) if you require persistent queue history across cold starts.

2. **Playwright Browser Mode ("Show Browser Window"):**
   - Vercel Serverless Functions cannot launch a visible desktop Chromium window, and the standard `playwright` Chromium binary is not bundled into serverless functions.
   - On Vercel, use the **REST API execution path** (keep **Show Browser Window** unchecked). If you require full Playwright Chromium browser automation alongside persistent local disk files, host KS BOT on a persistent Node/Docker server (such as Railway, Render, or Fly.io) instead of serverless functions.
