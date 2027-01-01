/**
 * Minimum rounds (won + lost) for a player to appear in the basketball
 * player leaderboard for any season.
 *
 * Distinct from `PLAYER_MIN_ROUNDS` in `features/dashboards/basketball/constants.ts`,
 * which is a statistical-significance gate for the basketball dashboard metrics.
 */
export const LEADERBOARD_MIN_ROUNDS = 10;

/**
 * Minimum rounds (won + lost) for a player to appear in the Fight the Landlord
 * player leaderboard. See Bottom Card rounds are neither won nor lost, so they
 * do not count toward it. Averages over fewer rounds than this swing widely.
 */
export const FTL_LEADERBOARD_MIN_ROUNDS = 15;

/**
 * Drop player rows that have not exceeded the leaderboard min-rounds threshold.
 * A player is kept when `roundsWon + roundsLost > minRounds`
 * (default `LEADERBOARD_MIN_ROUNDS`).
 */
export function applyLeaderboardMinRoundsFilter<
  T extends { roundsWon: number; roundsLost: number },
>(players: T[], minRounds: number = LEADERBOARD_MIN_ROUNDS): T[] {
  return players.filter(
    (player) => player.roundsWon + player.roundsLost > minRounds,
  );
}

/**
 * Aggregate per-player distinct round counts from a flat list of round entries.
 *
 * Mirrors the leaderboard's per-game-type "rounds played" semantic: each round a
 * player has any non-zero point-delta entry in counts as one. Duplicate
 * `(round_id, player_id)` rows (rare in practice, e.g. ghost rebalancing) count
 * once. Entries with `point_delta === 0` are skipped.
 */
export function aggregatePlayerRoundCounts(
  entries: Array<{ round_id: string; player_id: number; point_delta: number }>,
): Map<number, number> {
  const seen = new Set<string>();
  const counts = new Map<number, number>();
  for (const entry of entries) {
    if (entry.point_delta === 0) continue;
    const key = `${entry.round_id}:${entry.player_id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    counts.set(entry.player_id, (counts.get(entry.player_id) ?? 0) + 1);
  }
  return counts;
}

/**
 * Keep only players with a round in a $ game, so "Show money" does not list
 * people at $0.00 who never played for money. When nobody has one, everyone
 * stays listed. Returns a new array; does not mutate the input.
 */
export function keepMoneyPlayers<T extends { playedMoneyRound: boolean }>(
  players: T[],
): T[] {
  const moneyPlayers = players.filter((player) => player.playedMoneyRound);
  return moneyPlayers.length > 0 ? moneyPlayers : [...players];
}
