import { queryOptions, type QueryClient } from "@tanstack/react-query";
import { hasLeaderboardStatsFunction } from "../../lib/api/leaderboardStats";
import {
  fetchBasketballSeasons,
  fetchFtlSeasons,
  fetchHoldemSeasons,
  fetchLeaderboards,
} from "../../lib/api/read";
import { FTL_LEADERBOARD_MIN_ROUNDS } from "../../lib/api/leaderboardFilter";
import type { GameSeasonsPayload } from "../../lib/api/types";
import { gameTypeOptions } from "../game-types";
import type { GameTypeId } from "../game-types/types";
import { hasCalendarSeasons } from "../seasons/calendarSeasons";

/** Query that holds each seasoned game type's season list. */
const SEASONS: Partial<
  Record<
    GameTypeId,
    { key: string; fetchSeasons: () => Promise<GameSeasonsPayload> }
  >
> = {
  basketball: {
    key: "basketball-seasons",
    fetchSeasons: () => fetchBasketballSeasons(),
  },
  "fight-the-landlord": {
    key: "ftl-seasons",
    fetchSeasons: () => fetchFtlSeasons(),
  },
  "texas-holdem": {
    key: "holdem-seasons",
    fetchSeasons: () => fetchHoldemSeasons(),
  },
};

/**
 * One game type's leaderboard. `seasonId` is null for game types without
 * seasons, and while a seasoned type's seasons are still loading (the query
 * waits for them).
 */
export function leaderboardQuery(
  gameTypeId: GameTypeId,
  seasonId: number | null,
) {
  const isBasketball = gameTypeId === "basketball";
  const isFtl = gameTypeId === "fight-the-landlord";
  const isCalendar = hasCalendarSeasons(gameTypeId);
  // Hold'em has too few rounds a year for a minimum, so everyone is listed.
  const applyMinRoundsFilter = (isBasketball && seasonId !== null) || isFtl;
  return queryOptions({
    queryKey: ["leaderboards", gameTypeId, seasonId, applyMinRoundsFilter],
    queryFn: () =>
      fetchLeaderboards(
        gameTypeId,
        isBasketball && seasonId !== null
          ? { basketballSeasonId: seasonId, applyMinRoundsFilter }
          : isCalendar
            ? {
                ...(seasonId !== null ? { calendarSeasonId: seasonId } : {}),
                applyMinRoundsFilter,
                ...(isFtl ? { minRounds: FTL_LEADERBOARD_MIN_ROUNDS } : {}),
              }
            : undefined,
      ),
    enabled: seasonId !== null || !(isBasketball || isCalendar),
  });
}

/**
 * Loads the current leaderboard of every game type whose season is known, so
 * opening any of them is instant. Does nothing without the database function,
 * when each leaderboard would mean downloading whole tables.
 */
export function prefetchLeaderboards(queryClient: QueryClient): void {
  if (!hasLeaderboardStatsFunction()) {
    return;
  }
  for (const { id } of gameTypeOptions) {
    const seasonsKey = SEASONS[id]?.key;
    const seasonId = seasonsKey
      ? (queryClient.getQueryData<GameSeasonsPayload>([seasonsKey])
          ?.activeSeasonId ?? null)
      : null;
    if (!seasonsKey || seasonId !== null) {
      void queryClient.prefetchQuery(leaderboardQuery(id, seasonId));
    }
  }
}

/** Once the first page is up, gets every current leaderboard ready. */
export async function warmLeaderboards(queryClient: QueryClient): Promise<void> {
  await Promise.all([
    // Also finds out whether the database function exists.
    queryClient.prefetchQuery(leaderboardQuery("dixit", null)),
    ...Object.values(SEASONS).map(({ key, fetchSeasons }) =>
      queryClient.prefetchQuery({ queryKey: [key], queryFn: fetchSeasons }),
    ),
  ]);
  prefetchLeaderboards(queryClient);
}
