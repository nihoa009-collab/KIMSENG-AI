# CLAUDE.md - KS Express Project Guide

## Project Overview
**KS Express** is a ticketing management and booking automation platform built for Kim Seng Express. It provides:
1. **AI Telegram Booking Parser**: Ingests unstructured booking text (in Khmer, English, or mixed formats) copied from Telegram chats and extracts structured booking data (passenger names, phone numbers, routes, dates, times, and seats).
2. **Ticketing & Dashboard UI**: Interactive Next.js web application for verifying parsed bookings and managing schedules.
3. **Automated Booking Engine**: Automated dispatch to `admin.kimsengexpress.com` via backend APIs or headless browser automation (Playwright).

---

## Tech Stack
- **Framework:** Next.js 16+ (App Router, Turbopack, React Compiler, Cache Components)
- **Library:** React 19+
- **Language:** TypeScript 5+ (Strict mode)
- **Styling:** Tailwind CSS 4+
- **Linting:** ESLint 9+ (`eslint-config-next`)
- **Package Manager:** npm

---

## Common Commands

### Development
```bash
npm run dev         # Start local development server (http://localhost:3000)
```

### Production Build & Lint
```bash
npm run build       # Type check and build production-ready bundle
npm run lint        # Run ESLint validation across codebase
npm run start       # Start production server after build
```

---

## Repository Structure & Architecture

```text
├── public/                 # Static public assets (images, icons, robots.txt)
├── src/
│   ├── actions/            # Next.js Server Actions ("use server" mutations)
│   ├── app/                # App Router pages, layouts, and route handlers
│   │   ├── (auth)/         # Authentication route group (e.g., /login)
│   │   ├── (dashboard)/    # Application dashboard route group (e.g., /dashboard)
│   │   ├── api/            # API Route Handlers (e.g., /api/health)
│   │   ├── layout.tsx      # Root layout wrapper (Header, Footer, Metadata)
│   │   ├── page.tsx        # Landing / Home page
│   │   ├── loading.tsx     # Suspense loading fallback
│   │   ├── error.tsx       # Root error boundary ("use client")
│   │   ├── not-found.tsx   # 404 handler
│   │   └── globals.css     # Global styles & Tailwind imports
│   ├── components/         # Reusable React components
│   │   ├── ui/             # Atomic / primitive components (Button, Input, etc.)
│   │   └── common/         # Compound layout components (Header, Footer)
│   ├── constants/          # App constants, site metadata, route configurations
│   ├── hooks/              # Custom React client hooks ("use client")
│   ├── lib/                # Utilities, client instances, and helper functions (e.g. cn)
│   └── types/              # TypeScript types, DTOs, and interface definitions
├── next.config.ts          # Next.js configuration
├── tsconfig.json           # TypeScript configuration with path alias (@/* -> ./src/*)
└── package.json            # Scripts and dependencies
```

---

## Coding Conventions & Guidelines

### 1. Server Components vs Client Components
- By default, all components in `src/app/` are **React Server Components (RSC)**.
- Only add `"use client"` when component requires:
  - React hooks (`useState`, `useEffect`, `useRef`, etc.)
  - Event listeners (`onClick`, `onChange`, browser APIs)
- Keep Client Components small and leaf-level; pass server-fetched data down as props.

### 2. Next.js 16 Specific Requirements
- **Cache Components enabled**: Unstable runtime expressions like `new Date()` or `Math.random()` during SSR must be handled with care:
  - For dynamic endpoints: Call `await connection()` from `next/server`.
  - For client-only values: Use `"use client"` or hydration-safe stores.
- **Server Actions in forms**: `<form action={...}>` actions should return `Promise<void>` or be managed via `useActionState`.
- **Browser Event Hooks**: Use `useSyncExternalStore` instead of setting state directly inside `useEffect` for window/media listeners to prevent cascading re-renders.

### 3. Styling & UI
- Use utility-first Tailwind CSS.
- Combine conditional classes using `cn()` from `@/lib/utils` (built with `clsx` and `tailwind-merge`).
- Ensure dark mode and responsive layouts are supported (`sm:`, `md:`, `lg:` breakpoints).

### 4. Path Aliases
- Always use `@/*` to reference `src/*` (e.g., `import { Button } from "@/components/ui/button"`).
- Avoid deep relative paths like `../../components/ui/button`.

### 5. Security & Environment Variables
- Never hardcode credentials, passwords, or private API keys in code or commit them to git.
- Place local secrets in `.env.local` and access them via `process.env`.
- Prefix public environment variables with `NEXT_PUBLIC_` only if strictly needed by client-side code.
