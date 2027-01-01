# Keeping Mulberry fast

One request to Supabase costs roughly 75 ms or more, and a save makes several
inside the edge function. No server change gets a tap under that, so the site
avoids waiting for the server wherever it safely can.

## Data kept on the device

`src/lib/savedQueries.ts` saves the last loaded leaderboards, season lists,
games list, players and 8 most recent games to localStorage. The next visit
draws them in the first render and refreshes them in the background.

- Only data the server sent is saved, never an unconfirmed edit.
- `basketball-round-history` is never saved: new rounds are scored from it.
- A saved season list is dropped once its current season has ended.
- Bump the version in `SAVED_QUERIES_KEY` when a saved query changes shape.

## Edits shown before the server confirms

`useOptimisticWrite` layers a pure `apply` function over the loaded data, sends
the write, then reloads and drops the layer.

- Writes go out one at a time, in the order they were made.
- If a write fails, only that edit comes off the screen, a banner says what was
  not saved on whatever page is open, and the round form comes back filled in.
- A scored basketball round can be saved only after the previous one is saved
  and loaded back, because its points depend on it.
- A game can't be settled until its edits are saved.
- Settling, undoing a settlement and creating a game wait for the server.

## Leaderboards in one request

`public.leaderboard_stats` adds the results up in Postgres. Without it (the
migration is not applied yet) `src/lib/api/leaderboardStats.ts` downloads the
tables and adds them up in the browser. **Both must follow the same rules**, so
change them together and compare them on real data for every game type and
season.

## Edge function

In-game actions in `admin-write` run their read-only lookups alongside the
password check, and the "game changed" mark and audit log together at the end.
Nothing is written before the password check passes. Edge functions and
migrations are not deployed by CI.
