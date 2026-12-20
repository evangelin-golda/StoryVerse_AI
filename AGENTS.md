# Project Instructions — StoryVerse AI

## Git, Database, and Secret Safety

- Avoid rewriting published git history (no force-pushing, rebasing, amending, or squashing pushed commits) so repository history stays intact.
- Keep the connected branch in a clean, working state.
- **Package management:** Use `npm` and `package-lock.json` cleanly; do not reintroduce Bun lockfiles.
- **Database & RLS:** Do not casually modify `supabase/migrations/` or `drizzle/` schema files or bypass Row Level Security policies in user-facing features. Any schema changes must preserve `profiles` and `stories` user isolation.
- **Generated files:** Do not manually edit files marked as automatically generated (such as `src/routeTree.gen.ts` or generated Supabase files like `src/integrations/supabase/types.ts` and `src/integrations/supabase/client.ts`).
- **Secrets:** Never commit `.env` or place secret values (`GEMINI_API_KEY`, `GROQ_API_KEY`, or database credentials) in source files, tests, logs, or `VITE_*` browser variables. Document required variable names only in `.env.example`.

## Architecture & Project Rules

- **Full-stack runtime:** TanStack Start + TanStack Router + Vite + Nitro provide the frontend and server route architecture.
- **Auth & database:** Supabase Authentication and PostgreSQL handle user accounts, session persistence, and private story storage under Row Level Security.
- **Design tokens:** Colors, fonts, and glow/panel/button utilities live in `src/styles.css`; components use semantic design tokens rather than raw color classes so dark and light modes stay consistent.
- **Dark artwork sections:** Sections placed over background artwork (home hero, auth page, dashboard banner) keep the `dark` class so text stays readable over dark imagery even in light mode.
- **Authenticated routes:** Signed-in pages live under `src/routes/_authenticated/` and render inside `AppShell` (sidebar).
- **Story CRUD vs. AI generation:** Story reads, saves, title updates, and deletes use the browser Supabase client in `src/lib/stories.ts` under RLS. Server-side story generation lives in `src/routes/api/generate-story.ts` (with helpers in `src/lib/story.server.ts`), which verifies the Supabase bearer JWT via `getClaims`, validates input, enforces request limits, and streams plain UTF-8 text.
- **Dual-provider AI generation:** Google Gemini (`@google/genai`, model `gemini-3.8-flash`) is the primary AI provider, and Groq (`groq-sdk`, model `openai/gpt-oss-120b`) is the automatic fallback provider only when Gemini fails with an eligible temporary error before any story text is sent to the browser. Never expose `GEMINI_API_KEY` or `GROQ_API_KEY` to browser code.
- **Story covers:** Story covers come from the genre library in `src/lib/story-options.ts`; `cover_image_url` remains empty unless a dedicated image pipeline is added later.
- **Shared validation & stream markers:** Story options, Zod schemas (`storyInputSchema`), token caps, and `STORY_ERROR_MARK` parsing live in `src/lib/story-options.ts` as the single source of truth shared by client and server.
