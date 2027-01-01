## Fight the Landlord (SE) – Points & Rounds

This document explains **how points are calculated** for the `Fight the Landlord (SE)` game type.

The rules are designed to be:

- **Zero-sum** across all players in each round (within small rounding tolerance).
- **Symmetric** between winning and losing sides.
- **Configurable** via point basis, bombs, and a per-selection multiplier.

---

## Roles and inputs

Each round requires:

- **Active players**:
  - `activePlayerIds`: all participating players in the round.
  - Must contain **at least 3** distinct players.
- **Landlord side**:
  - Must contain **at least 1 selection**.
  - Each **unlocked** participating player can be selected **zero or more times** into the landlord side.
  - Each selection is an independent entry in `landlordSideSelections`, e.g.:
    - `landlordSideSelections = [PlayerA, PlayerA, PlayerB, ...]`
  - For each time a player is selected, that player receives **one unit of `landlordPoints`**:
    - If Player A is selected once, they get `1 × landlordPoints`.
    - If Player B is selected three times, they get `3 × landlordPoints`.
  - For the purposes of determining the **opposing side**, any player that appears **at least once** in `landlordSideSelections` is considered part of the landlord side (regardless of how many times they appear).
- **Opposing side**:
  - All active players **who do not appear at all** in `landlordSideSelections`.
  - There must be **at least one opposing player**; otherwise the round is invalid.
- **Outcome**:
  - `outcome = "won"` if the **landlord side** won the round.
  - `outcome = "lost"` if the **landlord side** lost.
- **Scoring parameters**:
  - `pointBasis` (integer > 0): base unit for the game.
  - `numBombs` (integer ≥ 0): number of bombs in the round.
  - `gameMultiplier` (integer ≥ 1): overall multiplier applied to the round.

---

## Core formulas

### Base points

From the game settings and round details:

- Define:

\text{landlordPoints} = \text{pointBasis} \times \text{gameMultiplier} \times (\text{numBombs} + 1)

- Sign convention:
  - If `outcome = "won"`, `landlordPoints` is treated as **positive** (gains for landlord-side players).
  - If `outcome = "lost"`, `landlordPoints` is treated as **negative** (losses for landlord-side players).

These are the **raw per-selection amounts** applied to landlord-side players.

### Total landlord-side stake

Let:

- `S` = total number of selections in the landlord side  
(i.e. `S = landlordSideSelections.length`).

Total points at stake for the landlord side, if they win or lose, is:

\text{totalLandlordSidePoints} = \text{landlordPoints} \times S

This quantity is what ultimately transfers between the landlord side and the opposing side (including sign).

---

## Case 1 – Landlord side WINS

When `outcome === "won"`:

- **Winners**: all players who appear at least once in `landlordSideSelections`.
- **Losers**: all players in the opposing side.

#### Winner entries

For each landlord-side player `p`:

- Let `count(p)` be the number of times `p` appears in `landlordSideSelections`.
- Player `p` receives:

\text{pointDelta}(p) = \text{landlordPoints} \times \text{count}(p)

Total winner points:

\text{totalWinnerPoints}
  = \text{landlordPoints} \times S

#### Loser entries

The **opposing side** shares the loss **evenly**:

- Let `L` = number of opposing players.
- Each opposing player `q` gets:

\text{pointDelta}(q) = -\frac{\text{totalWinnerPoints}}{L}

All point deltas are stored as decimals (up to 2 decimal places in practice).

---

## Case 2 – Landlord side LOSES

When `outcome === "lost"`:

- **Winners**: all players in the opposing side.
- **Losers**: all players who appear at least once in `landlordSideSelections`.

#### Loser entries (landlord side)

For each landlord-side player `p`:

- Let `count(p)` be the number of times `p` appears in `landlordSideSelections`.
- Since `landlordPoints` is negative in this case, player `p` receives:

\text{pointDelta}(p) = \text{landlordPoints} \times \text{count}(p)

The sum of all landlord-side deltas is:

\text{totalLandlordSidePoints} = \text{landlordPoints} \times S

This value will be **negative**, representing the total amount they collectively lose.

#### Winner entries (opposing side)

The **entire** landlord-side loss in absolute value is paid out evenly to winners:

- Let `W` = number of opposing players.
- Each opposing player `q` gets:

\text{pointDelta}(q) = +\frac{|\text{totalLandlordSidePoints}|}{W}

Again, values are stored as decimals with up to two decimal places.

---

## Zero-sum and ordering

After all entries are computed:

- Entries are **sorted** to follow the order of `activePlayerIds`.
- The round total is:

\text{total} = \sum{\text{entries}} \text{pointDelta}

- The implementation treats the round as **zero-sum** if:
  - `Math.abs(total) < 0.01`

This allows for minor floating-point rounding differences while still enforcing the zero-sum property.

---

## Intuition & behavior

- **Bombs** (`numBombs`) and the **game multiplier** (`gameMultiplier`) scale how big the round is.
- **Selection count** replaces a separate landlord multiplier:
  - A player selected multiple times into the landlord side takes on **more risk and reward**.
- When the landlord side wins:
  - Each landlord-side player gains `landlordPoints` per selection.
  - The opposing side shares the total loss equally.
- When the landlord side loses:
  - Each landlord-side player loses `|landlordPoints|` per selection.
  - The opposing side shares the total gain equally.

This structure keeps every round **fair, symmetric, and zero-sum**, while making a player’s exposure proportional to how many times they are selected into the landlord side.

---

## Manual input (secondary)

The default round form uses outcome, bombs, multipliers, and landlord-side selections (above).

**Manual input** is available as a secondary option. It uses the shared rules in `docs/rules.md` (`0` = auto-split, non-zero = fixed delta). Saved rounds are tagged with `metadata.manualInput: true` (older rows may use `quickFill`).

---

## See Bottom Card

A player can pay **3 points** to look at the bottom cards. In the New round dialog, choose **See Bottom Card**, pick the player, and save.

- The player gets `-3`; the 3 points are split evenly across every other scoring (non-ghost) player. Uneven splits are rounded to cents, with leftover cents going to the first recipients, so the round stays exactly zero-sum.
- Saved rounds carry `metadata.seeBottomCard: true` and `metadata.seeBottomCardPlayerId`.
- The points count toward totals and money, but the round is **not a round win or loss** for anyone, and it is left out of the FTL dashboard.
- Rounds saved before this existed are recognised by shape (`isFtlSeeBottomCardRound`): a Fight the Landlord round where exactly one player lost points and that player lost exactly 3. They are excluded from win/loss in the same way.

## Landlord and Landlord Friends

From the 2027 season on, each structured round records the one player who
called Landlord. That player is the **Landlord**; everyone else on the landlord
side is a **Landlord Friend**. This does not change scoring.

- In the round form each player has a **Landlord** checkbox, enabled once they
  are on the landlord side. The first player added is ticked automatically and
  ticking someone else moves the tick. A round cannot be saved without one.
- Stored as `metadata.landlordCallerId`. A ghost can be the caller, in which
  case it is not in `landlordSideSelections` (ghosts score nothing).
- Dashboard, 2027 season on: **Landlord Win Rate** (rounds won ÷ rounds called)
  and **Landlord Call Rate** (rounds called ÷ rounds played), counting only
  rounds with a recorded caller and with no minimum number of rounds. The
  "Landlord Side" sections still cover the Landlord and friends together.
- Manual-input rounds and rounds before 2027 have no caller.
- Code: `src/features/ftl/landlordCaller.ts`. CLI: `round add --caller`.

## Seasons

Fight the Landlord runs in calendar-year seasons in America/Los_Angeles (the
same zone as basketball seasons): the 2026 season covers rounds recorded from
Jan 1 2026 00:00 up to (not including) Jan 1 2027 00:00 local time.

- Seasons are derived from each round's `created_at`, so there is no season
  table, no `rounds` column and no rollover: a round belongs to the year it was
  recorded in, and a new season starts on its own on Jan 1. Code:
  `src/features/seasons/calendarSeasons.ts` (shared with Texas Hold'em), `fetchFtlSeasons` in `src/lib/api/read.ts`.
- The FTL leaderboard and dashboard open on the current season and have a
  season picker for past years (from the year of the first FTL round), with
  the same "New season starts on …" notice as basketball.
- A season leaderboard counts only that season's rounds; game wins/losses
  use each game's rounds within the season. As for basketball, money
  settlements count for every game with a round in the season, so a game that
  runs across midnight on Dec 31 brings its settlement into both years.
- With "Show money" on, the FTL and Texas Hold'em player tables list only
  players with a round in a game that has a $ value per point (settled or not,
  even if they net $0.00). If nobody has one, everyone is listed. Ranks and the
  family table do not change.
- Texas Hold'em uses the same seasons. Werewolves and Dixit leaderboards stay all-time. There is no
  cross-game "All" leaderboard; `/leaderboards` opens on basketball.
- The player leaderboard lists players with more than 15 rounds in the season
  (`FTL_LEADERBOARD_MIN_ROUNDS`), so it starts each year empty. See Bottom Card
  rounds do not count toward it; the family table has no minimum.
- The player leaderboard has a sortable `Avg/rnd` column: the plain mean of
  points per round. It uses the same rounds as the win rate, so See Bottom
  Card is left out and it can differ slightly from total points divided by
  rounds. The `#` rank stays on total points.
- CLI: `leaderboard --type ftl [--season YEAR]`, `season --type ftl`.
