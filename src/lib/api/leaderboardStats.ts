import { isFtlSeeBottomCardRound } from "../../features/game-types/fightTheLandlord";
import type { GameTypeId } from "../../features/game-types/types";
import {
  calendarSeasonWindow,
  hasCalendarSeasons,
} from "../../features/seasons/calendarSeasons";
import { selectAll, supabase } from "../supabase/client";
import { applyLeaderboardMinRoundsFilter } from "./leaderboardFilter";
import type {
  FamilyLeaderboardRow,
  LeaderboardData,
  PlayerLeaderboardRow,
} from "./types";

type RawGamePointTotal = {
  game_id: string;
  game_player_id: string;
  player_id: number;
  point_total: number;
};

type RawPlayer = {
  id: number;
  display_name: string;
  family_id: string | null;
  is_score_neutral_hidden?: boolean;
};

type RawFamily = {
  id: string;
  name: string;
};

export type LeaderboardOptions = {
  basketballSeasonId?: number;
  /** Season id (a year) for Fight the Landlord and Texas Hold'em. */
  calendarSeasonId?: number;
  applyMinRoundsFilter?: boolean;
  /** Overrides the default `LEADERBOARD_MIN_ROUNDS` threshold. */
  minRounds?: number;
};

/** One active, non-ghost player's added-up results. */
export type LeaderboardPlayerStats = {
  id: number;
  displayName: string;
  familyId: string | null;
  /** Has anything to count (a round, a settlement, or a seat in a game). */
  listed: boolean;
  totalPoints: number;
  /** Points from won and lost rounds only, the rounds the win rate counts. */
  playedPoints: number;
  roundsWon: number;
  roundsLost: number;
  gamesWon: number;
  gamesLost: number;
  totalMoneyCents: number;
  playedMoneyRound: boolean;
};

/** What `public.leaderboard_stats` returns. */
export type LeaderboardStats = {
  players: LeaderboardPlayerStats[];
  families: RawFamily[];
};

type RawRoundEntryRow = {
  player_id: number;
  point_delta: number;
  game_id: string;
  round_id: string;
};

type RawMoneySettlementPlayer = {
  player_id: number;
  amount_cents: number;
  money_settlements: { game_id: string } | { game_id: string }[] | null;
};

/**
 * Round ids of Fight the Landlord rounds that are See Bottom Card payments,
 * judged from each round's entries (see `isFtlSeeBottomCardRound`).
 */
export function findFtlSeeBottomCardRoundIds(
  roundEntries: Array<{ round_id: string; game_id: string; point_delta: number }>,
  gameTypeByGameId: Map<string, GameTypeId>,
): Set<string> {
  const entriesByRoundId = new Map<string, Array<{ pointDelta: number }>>();
  for (const entry of roundEntries) {
    if (gameTypeByGameId.get(entry.game_id) !== "fight-the-landlord") continue;
    const list = entriesByRoundId.get(entry.round_id) ?? [];
    list.push({ pointDelta: entry.point_delta });
    entriesByRoundId.set(entry.round_id, list);
  }
  const result = new Set<string>();
  for (const [roundId, entries] of entriesByRoundId) {
    if (isFtlSeeBottomCardRound({ entries })) result.add(roundId);
  }
  return result;
}

/**
 * Adds the results up in the browser from the raw tables. Must match the SQL
 * function `public.leaderboard_stats`.
 */
export async function fetchLeaderboardStatsFromTables(
  gameTypeFilter: GameTypeId | "all",
  options?: LeaderboardOptions,
): Promise<LeaderboardStats> {
  const [gamesResult, totalsResult, playersResult, familiesResult] = await Promise.all([
    selectAll<{
      id: string;
      game_type_id: GameTypeId;
      money_per_point_cents: number;
    }>((from, to) =>
      supabase
        .from("games")
        .select("id, game_type_id, money_per_point_cents")
        .range(from, to),
    ),
    selectAll<RawGamePointTotal>((from, to) =>
      supabase
        .from("game_point_totals")
        .select("game_id, game_player_id, player_id, point_total")
        .range(from, to),
    ),
    selectAll<RawPlayer>((from, to) =>
      supabase
        .from("players")
        .select("id, display_name, family_id, is_score_neutral_hidden")
        .eq("is_active", true)
        .range(from, to),
    ),
    selectAll<RawFamily>((from, to) =>
      supabase.from("families").select("id, name").range(from, to),
    ),
  ]);

  if (gamesResult.error) {
    throw new Error(gamesResult.error.message);
  }
  if (totalsResult.error) {
    throw new Error(totalsResult.error.message);
  }
  if (playersResult.error) {
    throw new Error(playersResult.error.message);
  }
  if (familiesResult.error) {
    throw new Error(familiesResult.error.message);
  }

  const allPlayers = playersResult.data;
  const hiddenPlayerIds = new Set(
    allPlayers
      .filter((p) => p.is_score_neutral_hidden)
      .map((p) => p.id),
  );

  const games = gamesResult.data;
  const gameTypeByGameId = new Map(games.map((g) => [g.id, g.game_type_id]));
  const moneyGameIds = new Set(
    games.filter((g) => g.money_per_point_cents > 0).map((g) => g.id),
  );
  let filteredGameIds = new Set(
    gameTypeFilter === "all"
      ? games.map((g) => g.id)
      : games.filter((g) => g.game_type_id === gameTypeFilter).map((g) => g.id),
  );

  // Season-scoped leaderboards (basketball by season row, Fight the Landlord
  // and Texas Hold'em by calendar year) count only the season's rounds, and the games and
  // settlements those rounds belong to.
  let seasonRoundIds: Set<string> | null = null;
  const calendarSeasonId =
    hasCalendarSeasons(gameTypeFilter) ? options?.calendarSeasonId : undefined;
  if (gameTypeFilter === "basketball" && options?.basketballSeasonId != null) {
    const { data: seasonRounds, error: seasonRoundsError } = await selectAll<{
      id: string;
      game_id: string;
    }>((from, to) =>
      supabase
        .from("rounds")
        .select("id, game_id")
        .eq("game_type_id", "basketball")
        .eq("basketball_season_id", options.basketballSeasonId!)
        .range(from, to),
    );
    if (seasonRoundsError) {
      throw new Error(seasonRoundsError.message);
    }
    seasonRoundIds = new Set(seasonRounds.map((row) => row.id));
    filteredGameIds = new Set(seasonRounds.map((row) => row.game_id));
  } else if (calendarSeasonId != null) {
    const window = calendarSeasonWindow(calendarSeasonId);
    const { data: seasonRounds, error: seasonRoundsError } = await selectAll<{
      id: string;
      game_id: string;
    }>((from, to) =>
      supabase
        .from("rounds")
        .select("id, game_id")
        .eq("game_type_id", gameTypeFilter)
        .gte("created_at", window.startsAt)
        .lt("created_at", window.endsAt)
        .range(from, to),
    );
    if (seasonRoundsError) {
      throw new Error(seasonRoundsError.message);
    }
    seasonRoundIds = new Set(seasonRounds.map((row) => row.id));
    filteredGameIds = new Set(seasonRounds.map((row) => row.game_id));
  }

  const [roundEntriesResult, moneyResult] = await Promise.all([
    filteredGameIds.size > 0
      ? selectAll<RawRoundEntryRow>((from, to) =>
          supabase
            .from("round_entries")
            .select("player_id, point_delta, game_id, round_id")
            .in("game_id", Array.from(filteredGameIds))
            .range(from, to),
        )
      : { data: [] as RawRoundEntryRow[], error: null },
    selectAll<RawMoneySettlementPlayer>((from, to) =>
      supabase
        .from("money_settlement_players")
        .select("player_id, amount_cents, money_settlements(game_id)")
        .range(from, to),
    ),
  ]);

  if (roundEntriesResult.error) {
    throw new Error(roundEntriesResult.error.message);
  }
  if (moneyResult.error) {
    throw new Error(moneyResult.error.message);
  }

  let roundEntries = roundEntriesResult.data ?? [];
  if (seasonRoundIds) {
    roundEntries = roundEntries.filter((entry) =>
      seasonRoundIds!.has(entry.round_id),
    );
  }
  const moneyRows = moneyResult.data ?? [];

  const moneyByPlayerId = new Map<number, number>();
  for (const row of moneyRows) {
    if (hiddenPlayerIds.has(row.player_id)) {
      continue;
    }
    const settlement = row.money_settlements;
    const gameId = Array.isArray(settlement)
      ? settlement[0]?.game_id
      : settlement?.game_id;
    if (gameId && filteredGameIds.has(gameId)) {
      const current = moneyByPlayerId.get(row.player_id) ?? 0;
      moneyByPlayerId.set(row.player_id, current + row.amount_cents);
    }
  }

  const moneyRoundPlayerIds = new Set(
    roundEntries
      .filter((entry) => moneyGameIds.has(entry.game_id))
      .map((entry) => entry.player_id),
  );

  const seeBottomCardRoundIds = findFtlSeeBottomCardRoundIds(
    roundEntries,
    gameTypeByGameId,
  );

  const pointsByPlayerId = new Map<
    number,
    { totalPoints: number; roundsWon: number; roundsLost: number }
  >();
  // Points from won and lost rounds only, the same rounds the win rate counts.
  const playedPointsByPlayerId = new Map<number, number>();
  for (const entry of roundEntries) {
    if (hiddenPlayerIds.has(entry.player_id)) {
      continue;
    }
    const existing = pointsByPlayerId.get(entry.player_id) ?? {
      totalPoints: 0,
      roundsWon: 0,
      roundsLost: 0,
    };
    existing.totalPoints += entry.point_delta;
    // See Bottom Card moves points but is not a played hand, so it is
    // neither a round win nor a round loss.
    if (!seeBottomCardRoundIds.has(entry.round_id)) {
      if (entry.point_delta > 0) existing.roundsWon += 1;
      else if (entry.point_delta < 0) existing.roundsLost += 1;
      playedPointsByPlayerId.set(
        entry.player_id,
        (playedPointsByPlayerId.get(entry.player_id) ?? 0) + entry.point_delta,
      );
    }
    pointsByPlayerId.set(entry.player_id, existing);
  }

  const gameWinLossByPlayerId = new Map<number, { gamesWon: number; gamesLost: number }>();

  if (seasonRoundIds) {
    const gameTotalsByPlayer = new Map<
      string,
      Map<number, number>
    >();
    for (const entry of roundEntries) {
      if (!filteredGameIds.has(entry.game_id)) continue;
      if (hiddenPlayerIds.has(entry.player_id)) continue;
      const byPlayer =
        gameTotalsByPlayer.get(entry.game_id) ?? new Map<number, number>();
      const current = byPlayer.get(entry.player_id) ?? 0;
      byPlayer.set(entry.player_id, current + entry.point_delta);
      gameTotalsByPlayer.set(entry.game_id, byPlayer);
    }
    for (const [, byPlayer] of gameTotalsByPlayer) {
      for (const [playerId, total] of byPlayer) {
        const existing = gameWinLossByPlayerId.get(playerId) ?? {
          gamesWon: 0,
          gamesLost: 0,
        };
        if (total > 0) existing.gamesWon += 1;
        else if (total < 0) existing.gamesLost += 1;
        gameWinLossByPlayerId.set(playerId, existing);
      }
    }
  } else {
    const filteredGameTotals = totalsResult.data.filter((row) =>
      filteredGameIds.has(row.game_id),
    );
    for (const total of filteredGameTotals) {
      if (hiddenPlayerIds.has(total.player_id)) continue;
      const existing = gameWinLossByPlayerId.get(total.player_id) ?? {
        gamesWon: 0,
        gamesLost: 0,
      };
      if (total.point_total > 0) existing.gamesWon += 1;
      else if (total.point_total < 0) existing.gamesLost += 1;
      gameWinLossByPlayerId.set(total.player_id, existing);
    }
  }

  const listedIds = new Set<number>([
    ...pointsByPlayerId.keys(),
    ...moneyByPlayerId.keys(),
    ...gameWinLossByPlayerId.keys(),
  ]);

  return {
    players: allPlayers
      .filter((player) => !player.is_score_neutral_hidden)
      .map((player) => ({
        id: player.id,
        displayName: player.display_name,
        familyId: player.family_id,
        listed: listedIds.has(player.id),
        totalPoints: pointsByPlayerId.get(player.id)?.totalPoints ?? 0,
        playedPoints: playedPointsByPlayerId.get(player.id) ?? 0,
        roundsWon: pointsByPlayerId.get(player.id)?.roundsWon ?? 0,
        roundsLost: pointsByPlayerId.get(player.id)?.roundsLost ?? 0,
        gamesWon: gameWinLossByPlayerId.get(player.id)?.gamesWon ?? 0,
        gamesLost: gameWinLossByPlayerId.get(player.id)?.gamesLost ?? 0,
        totalMoneyCents: moneyByPlayerId.get(player.id) ?? 0,
        playedMoneyRound: moneyRoundPlayerIds.has(player.id),
      })),
    families: familiesResult.data,
  };
}

/** Turns added-up results into the leaderboard's player and family rows. */
export function assembleLeaderboard(
  stats: LeaderboardStats,
  gameTypeFilter: GameTypeId | "all",
  options?: LeaderboardOptions,
): LeaderboardData {
  const calendarSeasonId = hasCalendarSeasons(gameTypeFilter)
    ? options?.calendarSeasonId
    : undefined;
  const isSeason =
    calendarSeasonId != null ||
    (gameTypeFilter === "basketball" && options?.basketballSeasonId != null);

  const playerRows = stats.players
    .filter((player) => player.listed)
    .filter(
      (player) =>
        !isSeason ||
        player.totalPoints !== 0 ||
        player.roundsWon > 0 ||
        player.roundsLost > 0,
    )
    .map((player): PlayerLeaderboardRow => {
      const roundsPlayed = player.roundsWon + player.roundsLost;
      return {
        playerId: player.id,
        displayName: player.displayName,
        familyId: player.familyId,
        totalPoints: player.totalPoints,
        avgPointsPerRound:
          gameTypeFilter === "fight-the-landlord" && roundsPlayed > 0
            ? player.playedPoints / roundsPlayed
            : null,
        totalMoneyCents: player.totalMoneyCents,
        roundsWon: player.roundsWon,
        roundsLost: player.roundsLost,
        gamesWon: player.gamesWon,
        gamesLost: player.gamesLost,
        playedMoneyRound: player.playedMoneyRound,
      };
    })
    .sort((left, right) => right.totalPoints - left.totalPoints);

  const families = stats.families
    .map((family): FamilyLeaderboardRow | null => {
      const members = stats.players.filter(
        (player) => player.familyId === family.id,
      );
      if (members.length < 2) {
        return null;
      }
      const memberIds = new Set(members.map((member) => member.id));
      const memberRows = playerRows.filter((row) => memberIds.has(row.playerId));
      const sum = (pick: (row: PlayerLeaderboardRow) => number) =>
        memberRows.reduce((total, row) => total + pick(row), 0);
      return {
        familyId: family.id,
        familyName: family.name,
        memberNames: members.map((member) => member.displayName),
        totalPoints: sum((row) => row.totalPoints),
        totalMoneyCents: sum((row) => row.totalMoneyCents),
        roundsWon: sum((row) => row.roundsWon),
        roundsLost: sum((row) => row.roundsLost),
        gamesWon: sum((row) => row.gamesWon),
        gamesLost: sum((row) => row.gamesLost),
      };
    })
    .filter((family): family is FamilyLeaderboardRow => family !== null)
    .sort((left, right) => right.totalPoints - left.totalPoints);

  return {
    seasonId: options?.basketballSeasonId ?? calendarSeasonId,
    players: options?.applyMinRoundsFilter
      ? applyLeaderboardMinRoundsFilter(playerRows, options.minRounds)
      : playerRows,
    families,
  };
}

/**
 * Whether the database has `public.leaderboard_stats`: null until the first
 * leaderboard load finds out. While it is missing (the migration has not been
 * applied), leaderboards fall back to downloading the tables.
 */
let statsFunctionAvailable: boolean | null = null;

export function hasLeaderboardStatsFunction(): boolean {
  return statsFunctionAvailable === true;
}

async function fetchLeaderboardStats(
  gameTypeFilter: GameTypeId | "all",
  options?: LeaderboardOptions,
): Promise<LeaderboardStats> {
  if (statsFunctionAvailable !== false) {
    const window =
      hasCalendarSeasons(gameTypeFilter) && options?.calendarSeasonId != null
        ? calendarSeasonWindow(options.calendarSeasonId)
        : null;
    const { data, error } = await supabase.rpc("leaderboard_stats", {
      p_game_type: gameTypeFilter === "all" ? null : gameTypeFilter,
      p_basketball_season_id:
        gameTypeFilter === "basketball"
          ? (options?.basketballSeasonId ?? null)
          : null,
      p_from: window?.startsAt ?? null,
      p_to: window?.endsAt ?? null,
    });
    if (!error) {
      statsFunctionAvailable = true;
      return data as LeaderboardStats;
    }
    // PGRST202: no such function in the schema cache.
    if (error.code !== "PGRST202") {
      throw new Error(error.message);
    }
    statsFunctionAvailable = false;
  }
  return fetchLeaderboardStatsFromTables(gameTypeFilter, options);
}

export async function fetchLeaderboards(
  gameTypeFilter: GameTypeId | "all" = "all",
  options?: LeaderboardOptions,
): Promise<LeaderboardData> {
  return assembleLeaderboard(
    await fetchLeaderboardStats(gameTypeFilter, options),
    gameTypeFilter,
    options,
  );
}
