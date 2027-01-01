# Mulberry agent CLI

A compact text interface to everything the web UI can do, so an AI agent (or a
person at a terminal) can run games without clicking through the GUI.

```bash
npm run -s agent -- <command> [args]        # one command
npm run -s agent -- shell < commands.txt    # many commands, one process
```

`-s` keeps npm's banner out of the output.

## Auth and setup

The only thing you need to set is the admin password:

```bash
echo 'MULBERRY_ADMIN_PASSWORD=<the password you type into the site>' >> .env
npm run -s agent -- auth
```

The CLI uses the website's own auth, nothing new:

| Variable | Used for | Default |
| --- | --- | --- |
| `MULBERRY_ADMIN_PASSWORD` | every write (sent to `admin-write`) | none — required for writes |
| `VITE_SUPABASE_URL` | reads + calling edge functions | built in: the project's Supabase URL |
| `VITE_SUPABASE_ANON_KEY` | public anon key | read from the live site's JS bundle at startup |
| `MULBERRY_GAME` (optional) | default game for game-scoped commands | — |

The two Supabase values are public (every visitor's browser gets them), so the
CLI ships with them: the URL is a constant and the anon key is read from
`https://wayneliuq.github.io/mulberry/` each run, so a key rotation never
leaves the CLI stale. Setting either variable overrides the default; set
`VITE_SUPABASE_ANON_KEY` when the machine can't reach the site. Defaults live
in `scripts/agent/publicConfig.ts`.

Values are read from the environment, then `.env.local`, then `.env` (the real
environment wins). `MULBERRY_SUPABASE_URL` / `MULBERRY_SUPABASE_ANON_KEY` are
accepted as aliases. Run `auth` to check the password.

Network: the machine needs to reach `naemlxqtvwcfjannpoua.supabase.co` and, for
the anon-key default, `wayneliuq.github.io`. In a Claude cloud environment, add
both to the environment's allowed domains.
Behind an HTTP proxy (`HTTPS_PROXY` set, as in Claude cloud sandboxes) the CLI
re-runs itself with `NODE_USE_ENV_PROXY=1` so Node's `fetch` uses the proxy;
this needs Node 22.21+ or 24.5+. `help` works offline.

Reads go straight to Supabase with the anon key; writes go through the
`admin-write` edge function exactly like the UI. The CLI imports the app's API
layer (`src/lib/api`) and the shared round builders
(`src/features/rounds/roundBuilders.ts`), so a round saved by the CLI has the
same entries, summary text and metadata as one saved in the UI.

## References

- **Players**: exact name (case-insensitive), `#id` / `id`, or a unique name
  prefix. Quote names with spaces: `"Mary Jane"`, `"Mary Jane"=+3`.
- **Games**: short id (first 8 chars, as printed), full id, exact name or unique
  name prefix, or `last` (most recently updated). Pass with `-g`/`--game`, set
  `MULBERRY_GAME`, or `use <game>` in shell mode.
- **Game types**: `texas-holdem` (`texas`, `poker`), `fight-the-landlord`
  (`ftl`), `werewolves` (`ww`), `dixit`, `basketball` (`bball`).

Global flags: `--json` prints one JSON object per command (errors as
`{"error": "..."}`); `-n`/`--dry-run` previews a round without saving it.

Commands exit non-zero on error. In shell mode each command is echoed as
`> command`, errors don't stop the batch, and the exit code is 1 if any
command failed. Lines starting with `#` are comments.

## Commands

### Players

```
players [--ghosts]                         list active players (ghosts hidden unless --ghosts)
player add <name> [--family F] [--ghost on]
player rename <player> <new name>
player family <player> <family name|none>
player ghost <player> on|off               score-neutral "ghost" mode
player delete <player> --yes
```

### Games

```
games [--type T] [--open|--settled] [--limit N]
game new <type> [--name N] [--basis N] [--cents N] [players...] [--create]
game show [--rounds N]                     header, players + totals, lineups, recent rounds, settlement
game set [--name N] [--basis N] [--cents N]
game add <players...> [--create]           --create makes players that don't exist yet
game remove <players...>
game ghost [count]                        add 1-20 fresh "Ghost N" fill-ins (default 1)
game lock <players...>|--all               locked players sit out the next rounds
game unlock <players...>|--all
game only <players...>                     unlock exactly these, lock everyone else
game settle                                calculate the money settlement (closes the game)
game unsettle                              undo it
game delete --yes
```

`--basis` is the point basis (ignored for dixit and basketball, which are always
1); `--cents` is money per point in cents.

### Rounds

Rounds are scored over the game's **unlocked** players, like the UI form.

```
round add <type-specific args> [--dry-run]
round delete <n|last>
round list
```

| Game type | Arguments |
| --- | --- |
| texas-holdem | `Ann=+20 Ben=-5` — players omitted or at `0` auto-split the remainder so the round is zero-sum |
| dixit | `Ann=3 Ben=0 Cal=5` — each player's raw round score; or `--manual Ann=+2 Ben=0 ...` |
| fight-the-landlord | `--landlord Ann` (repeat a player for extra picks: `Ann,Ann` or `Ann*2`) and `--won` or `--lost`, plus `[--bombs N] [--mult N] [--caller Ann]` (who called Landlord, 2027 season on; defaults to the first player in `--landlord`); or `--see-bottom Ann`; or `--manual Ann=+6 Ben=0 ...` |
| werewolves | `--wolves Ann,Ben [--neutral Cal] --survived Ann,Cal --winners werewolf[,neutral]` — everyone else is a villager; or `--manual ...` |
| basketball | `--score 21-15` using the latest lineup's A vs B; `--lineup C --match A-C` to pick another lineup/matchup; or explicit teams `--a Ann,Ben --b Cal,Dee --score 21-15`; `--system 2/3` for 2s-and-3s scoring (default `1/2`); or `--manual Ann=+4 Ben=0 ...` with teams |

Manual inputs follow the UI rule: a `0` (or omitted player) is an auto-split
slot. If no slot is left, the values must already sum to zero. Ghost players are
always forced to zero.

`game ghost` makes new one-time ghost players (named `Ghost N`, flagged ghost,
then added unlocked to the game), the same writes as the game page's
**+ Ghost** button. Lock, unlock, team-pick or remove them like anyone else.

### Basketball teams

```
teams pick [--teams 2-6]     balance the unlocked roster (season OpenSkill ratings) and save it as a new lineup
teams list                   (alias: lineups)
```

### Leaderboards and seasons

```
leaderboard [--type T] [--season N] [--all] [--limit N]   --all skips the minimum-rounds filter
season [--type basketball|ftl|holdem]                     list seasons (default basketball)
season rollover --yes                                     start a new basketball season
```

`leaderboard` defaults to `--type basketball`; there is no cross-game "all"
leaderboard. Seasoned leaderboards default to the current season. Basketball seasons are
numbered rows (`--season 2`); Fight the Landlord and Texas Hold'em seasons are calendar
years in America/Los_Angeles, and the season id is the year (`--type ftl --season 2025`).
They roll over on their own on Jan 1, so `season rollover` is
basketball-only. The Texas Hold'em leaderboard has no minimum-rounds filter.
The Fight the Landlord leaderboard also prints `avg/rnd` (`avgPointsPerRound` in JSON).

## Example session

```text
$ npm run -s agent -- shell <<'EOF'
game new basketball --name "Sunday run" Ann Ben Cal Dee Eve Fay
teams pick --teams 2
round add --score 21-17 --dry-run
round add --score 21-17
game lock Fay
teams pick
round add --score 15-21
game show
EOF
```

`game new` makes the new game current for the rest of the shell session.

## Maintenance

When a game type or round mode is added or changed:

1. Put the payload logic in `src/features/rounds/roundBuilders.ts` (pure, tested
   in `roundBuilders.test.ts`) and call it from `GameViewPage.tsx`.
2. Add its argument parsing to `buildRound` in `scripts/agent/mulberry.ts`, the
   `HELP` text, and the table above.

When an `admin-write` action is added, give it a CLI command too, so the agent
interface stays at parity with the UI.
