# Mulberry

Mobile-first game tracker (rounds, history, leaderboards, settlements) for a
group playing Texas Hold'em, Fight the Landlord, Werewolves, Dixit and pickup
basketball. Deployed to GitHub Pages at `/mulberry/`.

## Stack

- React 19 + Vite 7 + TypeScript, React Router 7, TanStack Query 5, zod 4.
- Supabase: Postgres (migrations in `supabase/migrations`) and two Deno edge
  functions in `supabase/functions`: `admin-login` (checks the admin password)
  and `admin-write` (every mutation, one zod-validated `action` per write).
- Tests: Vitest + Testing Library (jsdom). `scripts/` holds `tsx` tools.

## Architecture rules

- **Reads** go straight from the browser to Supabase with the public anon key
  (`src/lib/api/read.ts`).
- **Writes** go only through `admin-write` with the admin password
  (`src/lib/api/admin.ts`). There is no per-user auth: the password, kept in
  localStorage by `AdminSessionContext`, is the whole admin session.
- **Round scoring runs client-side**: game-type math lives in
  `src/features/game-types/`, and the payload for each round mode (entries,
  summary text, metadata) is built by the pure functions in
  `src/features/rounds/roundBuilders.ts`. The server validates and persists.
- **Edits show before the server confirms them** (`src/lib/optimistic/`), and
  the last loaded data is kept on the device (`src/lib/savedQueries.ts`). Use
  `useOptimisticWrite` for new writes. Leaderboard math exists twice, in SQL
  (`leaderboard_stats`) and in `src/lib/api/leaderboardStats.ts`: change both.
  See `docs/performance.md`.
- Basketball team balancing and OpenSkill scoring replay the active season's
  history (`src/features/game-types/basketball.ts`, `docs/game-type-basketball.md`).
- Historical integrity, locking and settlement rules: `docs/rules.md`.

## Agent CLI

`npm run -s agent -- <command>` (or `npm run -s agent -- shell < file`) drives
everything the UI can do from text: players, games, locking, rounds for every
game type, basketball team picking, settlements, leaderboards, seasons. It uses
the same auth as the site; only `MULBERRY_ADMIN_PASSWORD` must be set (the
public Supabase URL and anon key have built-in defaults in
`scripts/agent/publicConfig.ts`, overridable via `VITE_SUPABASE_*`). It uses
the same API layer and round builders, so its writes are identical to the UI's. Reference: `docs/agent-cli.md`; code:
`scripts/agent/`.

Keep the CLI at parity: a new `admin-write` action, game type, or round mode
needs a CLI command/arguments and a line in `docs/agent-cli.md`.

## Commands

```bash
npm run dev          # Vite dev server (needs .env with VITE_SUPABASE_*)
npm test             # Vitest, all suites
npm run build        # tsc -b (app + node + scripts projects) && vite build
npm run -s agent -- help
```

## Conventions

- Import shared logic from `scripts/` as `../src/.../x.ts` (tsx runs from source).
- `src/lib/supabase/client.ts` validates env at import time; tests get
  placeholder values from `vite.config.ts`, Node tools from `process.env`.
- Use `selectAll` for any query whose row count can exceed 1000.
- Docs for game types live in `docs/game-type-*.md`; register new
  implementation docs in `docs/strategic-implementation/documentation-registry.md`.
