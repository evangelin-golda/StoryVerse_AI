# StoryVerse AI

StoryVerse AI is a full-stack AI-powered story creation and reading web application. Signed-in users can generate original stories from custom situations, genres, optional characters, languages, and lengths, stream the output in real time, and manage a private personal story library backed by Supabase.

## Features Implemented

- **Authentication & Account Recovery:** Email/password registration, email confirmation, sign-in, sign-out, and forgot/reset password flows powered by Supabase Auth (`/auth`, `/reset-password`).
- **Protected Personal Library Dashboard:** Authenticated users can browse their saved stories, search by title, filter by genre, sort by newest/oldest, view recent story counts, and delete stories (`/dashboard`).
- **AI Story Studio:** Create stories by entering a title, genre, story situation, up to 8 optional custom characters, language (`English` or `Tamil`), length (`Short`, `Medium`, `Long`), writing style, and additional instructions (`/create`).
- **Real-Time Streaming & Save Safety Guards:** Streams UTF-8 story text live from `/api/generate-story`, supports canceling mid-generation with **Stop Generating** (`AbortController`), suppresses internal stream error markers, and blocks saving incomplete, empty, canceled, or failed generations.
- **Story Reader & Editing:** Read saved stories in a formatted reader with estimated reading time, character count, copy-to-clipboard, and inline title editing (`/stories/$storyId`).
- **Dark & Light Themes:** Cinematic fantasy theme tokens with support for toggling dark/light mode.
- **Genre Cover Library:** Stories use built-in genre artwork from `src/lib/story-options.ts` (`cover_image_url` is not user-uploaded).

## Technology Stack

- **Frontend:** React 19, TypeScript, TanStack Start, TanStack Router, TanStack Query, Tailwind CSS v4, Radix UI / shadcn/ui, Lucide React, Zod
- **Build & Server Runtime:** Vite 8, Nitro (`3.0.260603-beta`), `@lovable.dev/vite-tanstack-config`
- **Database & Authentication:** Supabase Authentication & PostgreSQL with Row Level Security (`profiles` and `stories` tables)
- **AI Providers:**
  - **Primary:** Google Gemini API (`@google/genai`, model `gemini-3.8-flash`)
  - **Automatic Fallback:** Groq API (`groq-sdk`, model `openai/gpt-oss-120b`) on eligible temporary pre-content failures
- **Testing:** Vitest, Testing Library, jsdom

## Architecture Overview

- **Client-side Authenticated Workspace (`src/routes/_authenticated/`):** Protected client-rendered routes inside `AppShell` read and write the signed-in user's stories and profile directly against Supabase PostgreSQL under Row Level Security (`src/lib/stories.ts`).
- **Shared Validation & Options (`src/lib/story-options.ts`):** Single source of truth for genres, languages, lengths, token caps, writing styles, Zod schemas, genre covers, and stream error marker parsing.
- **Server API Endpoint (`src/routes/api/generate-story.ts` & `src/lib/story.server.ts`):** `POST /api/generate-story` verifies the Supabase bearer JWT on the server (`getClaims`), enforces a 32 KB JSON body limit, validates inputs with Zod, applies best-effort per-process concurrency and sliding-window rate limits, shares a single 90-second overall timeout across providers, buffers until the first non-empty Gemini text chunk so pre-content transient failures fail over to Groq automatically, and streams plain UTF-8 text to the browser.

## Local Development Setup (`npm`)

1. **Prerequisites:** Node.js (tested with Node 22) and `npm`.
2. **Install dependencies:**

   ```sh
   npm ci
   ```

3. **Configure environment variables:**
   Copy `.env.example` to `.env` and fill in your Supabase, Gemini, and Groq credentials. Never commit `.env`.

4. **Start the development server:**

   ```sh
   npm run dev
   ```

## Environment Variables

See [`.env.example`](./.env.example) for the complete template. Never expose secret keys or prefix server keys with `VITE_`.

### Frontend / Build-Time Variables (`VITE_*`)

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_PROJECT_ID` | Supabase project reference ID (reference metadata) |
| `VITE_SUPABASE_URL` | Public Supabase project URL used by the browser client |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Public Supabase publishable key (`sb_publishable_...`) used by the browser client |

### Server-Only Runtime Variables

| Variable | Purpose |
| --- | --- |
| `SUPABASE_PROJECT_ID` | Server-side Supabase project reference ID |
| `SUPABASE_URL` | Supabase project URL used by server SSR and JWT verification |
| `SUPABASE_PUBLISHABLE_KEY` | Supabase publishable key used by server JWT verification |
| `GEMINI_API_KEY` | Required server-only Google Gemini API key for primary story generation |
| `GROQ_API_KEY` | Optional server-only Groq API key for automatic pre-content fallback |

### Optional CLI-Only Variable

| Variable | Purpose |
| --- | --- |
| `LOVABLE_DB_MIGRATION_URL` | Optional PostgreSQL connection string used only by `drizzle.config.ts` (`drizzle-kit` CLI); unused at runtime |

## Scripts & Verification Commands

- **Development server:** `npm run dev`
- **Production build:** `npm run build`
- **Local build preview:** `npm run preview`
- **TypeScript check:** `npx tsc --noEmit`
- **Lint check:** `npm run lint`
- **Run automated test suite (single pass):** `npm run test`
- **Run tests in watch mode:** `npm run test:watch`

Automated tests mock Supabase auth and both AI SDKs (`@google/genai` and `groq-sdk`) so no live API calls or production database writes occur during `npm run test`.

## Deployment Target (Planned)

- **Target Platform:** **Vercel** *(planned — not yet deployed)*.
- **Planned Setup Notes:** Nitro supports Vercel's Node.js Build Output API preset (`NITRO_PRESET=vercel` or automatic detection on Vercel CI). Deployment will require configuring all `VITE_*` variables at build time, server secrets (`GEMINI_API_KEY`, `GROQ_API_KEY`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`) in runtime settings, Supabase Auth production redirect URLs, and verifying serverless function duration settings for the 90-second AI generation timeout.
