import { MAX_BASKETBALL_LINEUPS_PER_GAME } from "../../features/basketball/basketballLineups";
import {
  buildCalendarSeasons,
  calendarSeasonWindow,
  hasCalendarSeasons,
  type CalendarSeasonGameTypeId,
} from "../../features/seasons/calendarSeasons";
import { isFtlSeeBottomCardRound } from "../../features/game-types/fightTheLandlord";
import type { GameTypeId } from "../../features/game-types/types";
import { selectAll, supabase } from "../supabase/client";
import {
  aggregatePlayerRoundCounts,
  applyLeaderboardMinRoundsFilter,
} from "./leaderboardFilter";
import type {
  BasketballDashboardData,
  BasketballDashboardRound,
  BasketballDashboardRoundEntry,
  BasketballSeasonSummary,
  BasketballSeasonsPayload,
  BasketballTeamPreset,
  FamilyLeaderboardRow,
  FtlDashboardData,
  GameDetails,
  GameSeasonsPayload,
  GameSummary,
  LeaderboardData,
  PlayerLeaderboardRow,
  PlayerSummary,
  RoundSummary,
  SettlementSummary,
} from "./types";

type RawGameSummary = {
  game_id: string;
  display_name: string;
  game_type_id: GameTypeId;
  status: "open" | "settled";
  created_at: string;
  updated_at: string;
  round_count: number;
  player_count: number;
};

type RawGamePlayer = {
  id: string;
  player_id: number;
  join_order: number;
  is_locked: boolean;
  players: Array<{
    id: number;
    display_name: string;
    family_id: string | null;
    is_active?: boolean;
    is_score_neutral_hidden?: boolean;
  }> | null;
};

type RawGame = {
  id: string;
  display_name: string;
  game_type_id: GameTypeId;
  status: "open" | "settled";
  point_basis: number;
  money_per_point_cents: number;
  created_at: string;
  updated_at: string;
  ended_at: string | null;
};

type RawGamePointTotal = {
  game_id: string;
  game_player_id: string;
  player_id: number;
  point_total: number;
};

type RawRound = {
  id: string;
  game_id: string;
  round_number: number;
  summary_text?: string | null;
  created_at: string;
  settings_snapshot: Record<string, unknown> | null;
};

type RawRoundEntry = {
  round_id: string;
  player_id: number;
  point_delta: number;
  players: Array<{
    display_name: string;
    is_active?: boolean;
  }> | null;
};

type RawRoundEntryMetric = {
  round_id: string;
  player_id: number;
  point_delta: number;
};

type GroupedUnit = {
  id: string;
  label: string;
  amountCents: number;
  playerIds: number[];
};

type TotalsSnapshotEntry = {
  playerId: number;
  displayName: string;
  familyId: string | null;
  amountCents: number;
};

type RawSettlement = {
  id: string;
  created_at: string;
  grouped_units?: GroupedUnit[];
  totals_snapshot?: TotalsSnapshotEntry[];
};

type RawTransfer = {
  id: string;
  amount_cents: number;
  family_label: string | null;
  from_player_id: number | null;
  to_player_id: number | null;
  from_player?:
    | Array<{ display_name: string; is_active?: boolean }>
    | { display_name: string; is_active?: boolean }
    | null;
  to_player?:
    | Array<{ display_name: string; is_active?: boolean }>
    | { display_name: string; is_active?: boolean }
    | null;
};

type RawSettlementPlayer = {
  player_id: number;
  amount_cents: number;
  players: Array<{
    display_name: string;
    is_active?: boolean;
  }> | null;
};

type RawPlayerPointsLeaderboard = {
  player_id: number;
  display_name: string;
  family_id: string | null;
  total_points: number;
  rounds_won: number;
  rounds_lost: number;
};

type RawPlayerMoneyLeaderboard = {
  player_id: number;
  display_name: string;
  total_money_cents: number;
};

type RawFamily = {
  id: string;
  name: string;
};

type RawPlayer = {
  id: number;
  display_name: string;
  family_id: string | null;
  is_active?: boolean;
  is_score_neutral_hidden?: boolean;
};

function assertData<T>(data: T | null, error: { message: string } | null) {
  if (error) {
    throw new Error(error.message);
  }

  if (data === null) {
    throw new Error("Missing data");
  }

  return data;
}

export async function fetchPlayers() {
  const { data, error } = await selectAll<RawPlayer>((from, to) =>
    supabase
      .from("players")
      .select("id, display_name, family_id, is_score_neutral_hidden")
      .eq("is_active", true)
      .order("display_name", { ascending: true })
      .range(from, to),
  );

  if (error) {
    throw new Error(error.message);
  }

  return data.map<PlayerSummary>((player) => ({
    id: player.id,
    displayName: player.display_name,
    familyId: player.family_id,
    isScoreNeutralHidden: Boolean(player.is_score_neutral_hidden),
  }));
}

export async function fetchGames() {
  const { data, error } = await selectAll<RawGameSummary>((from, to) =>
    supabase
      .from("game_summaries")
      .select(
        "game_id, display_name, game_type_id, status, created_at, updated_at, round_count, player_count",
      )
      .order("updated_at", { ascending: false })
      .range(from, to),
  );

  if (error) {
    throw new Error(error.message);
  }

  return data.map<GameSummary>((game) => ({
    id: game.game_id,
    displayName: game.display_name,
    gameTypeId: game.game_type_id,
    status: game.status,
    createdAt: game.created_at,
    updatedAt: game.updated_at,
    roundCount: game.round_count,
    playerCount: game.player_count,
  }));
}

export const DELETED_PLAYER_DISPLAY_NAME = "Deleted Player";

function getNestedDisplayName(
  p:
    | Array<{ display_name: string; is_active?: boolean }>
    | { display_name: string; is_active?: boolean }
    | null
    | undefined,
): string {
  if (!p) return DELETED_PLAYER_DISPLAY_NAME;
  const obj = Array.isArray(p) ? p[0] : p;
  if (!obj) return DELETED_PLAYER_DISPLAY_NAME;
  return obj.is_active === false ? DELETED_PLAYER_DISPLAY_NAME : (obj.display_name ?? DELETED_PLAYER_DISPLAY_NAME);
}

async function fetchSettlement(gameId: string): Promise<SettlementSummary | null> {
  const { data: settlementData, error: settlementError } = await supabase
    .from("money_settlements")
    .select("id, created_at, grouped_units, totals_snapshot")
    .eq("game_id", gameId)
    .maybeSingle();

  if (settlementError) {
    throw new Error(settlementError.message);
  }

  if (!settlementData) {
    return null;
  }

  const settlement = settlementData as RawSettlement;

  const [{ data: transfersData, error: transfersError }, { data: playerImpactsData, error: playerImpactsError }] =
    await Promise.all([
      supabase
        .from("money_transfers")
        .select(
          "id, amount_cents, family_label, from_player_id, to_player_id, from_player:players!money_transfers_from_player_id_fkey(display_name, is_active), to_player:players!money_transfers_to_player_id_fkey(display_name, is_active)",
        )
        .eq("settlement_id", settlement.id),
      supabase
        .from("money_settlement_players")
        .select("player_id, amount_cents, players(display_name, is_active)")
        .eq("settlement_id", settlement.id),
    ]);

  if (transfersError) {
    throw new Error(transfersError.message);
  }

  if (playerImpactsError) {
    throw new Error(playerImpactsError.message);
  }

  const groupedUnits = (settlement.grouped_units ?? []) as GroupedUnit[];
  const totalsSnapshot = (settlement.totals_snapshot ?? []) as TotalsSnapshotEntry[];
  const playerIdToName = new Map(
    totalsSnapshot.map((e) => [e.playerId, e.displayName]),
  );

  const inactivePlayerIds = new Set<number>();
  for (const t of transfersData ?? []) {
    const tr = t as RawTransfer;
    if (tr.from_player_id != null) {
      const p = tr.from_player;
      const obj = Array.isArray(p) ? p[0] : p;
      if (obj?.is_active === false) inactivePlayerIds.add(tr.from_player_id);
    }
    if (tr.to_player_id != null) {
      const p = tr.to_player;
      const obj = Array.isArray(p) ? p[0] : p;
      if (obj?.is_active === false) inactivePlayerIds.add(tr.to_player_id);
    }
  }
  for (const impact of playerImpactsData ?? []) {
    const imp = impact as RawSettlementPlayer;
    const p = imp.players;
    const obj = Array.isArray(p) ? p[0] : p;
    if (obj?.is_active === false) inactivePlayerIds.add(imp.player_id);
  }

  function formatUnitLabel(
    playerId: number | null,
    familyLabelPart: string | undefined,
    joinedDisplayName: string,
  ): string {
    if (playerId != null) {
      return joinedDisplayName || playerIdToName.get(playerId) || String(playerId);
    }
    if (familyLabelPart) {
      const unit = groupedUnits.find((u) => u.label === familyLabelPart);
      if (unit && unit.playerIds.length > 1) {
        const names = unit.playerIds
          .map((id) =>
            inactivePlayerIds.has(id)
              ? DELETED_PLAYER_DISPLAY_NAME
              : playerIdToName.get(id) ?? String(id),
          )
          .join(", ");
        return names || familyLabelPart;
      }
      return familyLabelPart;
    }
    return "Unknown";
  }

  return {
    id: settlement.id,
    createdAt: settlement.created_at,
    transfers: (transfersData ?? []).map((transfer: RawTransfer) => {
      const fromPart = transfer.family_label?.split(" -> ")[0];
      const toPart = transfer.family_label?.split(" -> ")[1];
      const fromJoined = getNestedDisplayName(transfer.from_player);
      const toJoined = getNestedDisplayName(transfer.to_player);
      return {
        id: transfer.id,
        fromLabel: formatUnitLabel(
          transfer.from_player_id,
          fromPart,
          fromJoined,
        ),
        toLabel: formatUnitLabel(transfer.to_player_id, toPart, toJoined),
        amountCents: transfer.amount_cents,
      };
    }),
    playerImpacts: (playerImpactsData ?? []).map((impact: RawSettlementPlayer) => ({
      playerId: impact.player_id,
      displayName: getNestedDisplayName(impact.players),
      amountCents: impact.amount_cents,
    })),
  };
}

export async function fetchGameDetails(gameId: string): Promise<GameDetails> {
  const [
    gameResult,
    gamePlayersResult,
    totalsResult,
    roundsResult,
    roundEntriesResult,
    settlement,
    teamPresetsResult,
  ] = await Promise.all([
    supabase
      .from("games")
      .select("id, display_name, game_type_id, status, point_basis, money_per_point_cents, created_at, updated_at, ended_at")
      .eq("id", gameId)
      .single(),
    supabase
      .from("game_players")
      .select(
        "id, player_id, join_order, is_locked, players(id, display_name, family_id, is_active, is_score_neutral_hidden)",
      )
      .eq("game_id", gameId)
      .order("join_order", { ascending: true }),
    supabase
      .from("game_point_totals")
      .select("game_id, game_player_id, player_id, point_total")
      .eq("game_id", gameId),
    selectAll<RawRound>((from, to) =>
      supabase
        .from("rounds")
        .select(
          "id, game_id, round_number, summary_text, created_at, settings_snapshot",
        )
        .eq("game_id", gameId)
        .order("round_number", { ascending: false })
        .range(from, to),
    ),
    selectAll<RawRoundEntry>((from, to) =>
      supabase
        .from("round_entries")
        .select(
          "round_id, player_id, point_delta, players(display_name, is_active)",
        )
        .eq("game_id", gameId)
        .range(from, to),
    ),
    fetchSettlement(gameId),
    supabase
      .from("basketball_team_presets")
      .select(
        "id, label_number, team_a_player_ids, team_b_player_ids, teams, team_a_win_prob, created_at",
      )
      .eq("game_id", gameId)
      .order("created_at", { ascending: false })
      .limit(MAX_BASKETBALL_LINEUPS_PER_GAME),
  ]);

  const game = assertData(gameResult.data as RawGame | null, gameResult.error);

  if (
    game.game_type_id !== "texas-holdem" &&
    game.game_type_id !== "fight-the-landlord" &&
    game.game_type_id !== "werewolves" &&
    game.game_type_id !== "dixit" &&
    game.game_type_id !== "basketball"
  ) {
    throw new Error("Unsupported game type");
  }

  if (gamePlayersResult.error) {
    throw new Error(gamePlayersResult.error.message);
  }

  if (totalsResult.error) {
    throw new Error(totalsResult.error.message);
  }

  if (roundsResult.error) {
    throw new Error(roundsResult.error.message);
  }

  if (roundEntriesResult.error) {
    throw new Error(roundEntriesResult.error.message);
  }

  if (teamPresetsResult.error) {
    throw new Error(teamPresetsResult.error.message);
  }

  type RawBasketballTeamPreset = {
    id: string;
    label_number: number;
    team_a_player_ids: number[];
    team_b_player_ids: number[];
    teams?: number[][];
    team_a_win_prob: number | null;
    created_at: string;
  };

  const basketballTeamPresets: BasketballTeamPreset[] | undefined =
    game.game_type_id === "basketball"
      ? ((teamPresetsResult.data ?? []) as RawBasketballTeamPreset[]).map(
          (row) => ({
            id: row.id,
            labelNumber: row.label_number,
            teamAPlayerIds: row.team_a_player_ids.map(Number),
            teamBPlayerIds: row.team_b_player_ids.map(Number),
            teams: Array.isArray(row.teams)
              ? row.teams.map((team) => team.map(Number))
              : undefined,
            teamAWinProb:
              row.team_a_win_prob === null ? null : Number(row.team_a_win_prob),
            createdAt: row.created_at,
          }),
        )
      : undefined;

  const totalByGamePlayerId = new Map(
    ((totalsResult.data ?? []) as RawGamePointTotal[]).map((row) => [
      row.game_player_id,
      row.point_total,
    ]),
  );

  const roundEntriesByRoundId = new Map<string, RoundSummary["entries"]>();

  for (const entry of roundEntriesResult.data) {
    const existingEntries = roundEntriesByRoundId.get(entry.round_id) ?? [];
    const displayName = getNestedDisplayName(entry.players);
    existingEntries.push({
      playerId: entry.player_id,
      displayName,
      pointDelta: entry.point_delta,
    });
    roundEntriesByRoundId.set(entry.round_id, existingEntries);
  }

  return {
    id: game.id,
    displayName: game.display_name,
    gameTypeId: game.game_type_id,
    status: game.status,
    pointBasis: game.point_basis,
    moneyPerPointCents: game.money_per_point_cents,
    createdAt: game.created_at,
    updatedAt: game.updated_at,
    endedAt: game.ended_at,
    players: ((gamePlayersResult.data ?? []) as RawGamePlayer[]).map((player) => {
      const p = player.players;
      const nested = Array.isArray(p) ? p[0] : p;
      const displayName =
        nested?.is_active === false
          ? DELETED_PLAYER_DISPLAY_NAME
          : (nested?.display_name ?? String(player.player_id));
      return {
        gamePlayerId: player.id,
        playerId: player.player_id,
        displayName,
        familyId: nested?.family_id ?? null,
        joinOrder: player.join_order,
        isLocked: player.is_locked,
        isScoreNeutralHidden: Boolean(nested?.is_score_neutral_hidden),
        total: totalByGamePlayerId.get(player.id) ?? 0,
      };
    }),
    rounds: roundsResult.data.map((round) => ({
      id: round.id,
      roundNumber: round.round_number,
      createdAt: round.created_at,
      summaryText: round.summary_text ?? `Round ${round.round_number}`,
      settingsSnapshot: round.settings_snapshot ?? undefined,
      entries:
        roundEntriesByRoundId
          .get(round.id)
          ?.sort((left, right) => right.pointDelta - left.pointDelta) ?? [],
    })),
    settlement,
    ...(basketballTeamPresets !== undefined
      ? { basketballTeamPresets }
      : {}),
  };
}

export type BasketballRoundHistoryRow = {
  roundId: string;
  gameId: string;
  roundNumber: number;
  createdAt: string;
  settingsSnapshot?: Record<string, unknown>;
};

type RawBasketballSeason = {
  id: number;
  season_number: number;
  display_name: string;
  starts_at: string;
  ends_at: string;
  is_active: boolean;
  schema_version: number;
};

function mapBasketballSeason(row: RawBasketballSeason): BasketballSeasonSummary {
  return {
    id: row.id,
    seasonNumber: row.season_number,
    displayName: row.display_name,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    isActive: row.is_active,
    schemaVersion: row.schema_version,
  };
}

export async function syncBasketballSeasonActive(): Promise<number> {
  const { data, error } = await supabase.rpc("ensure_basketball_season_active");
  if (error) {
    throw new Error(error.message);
  }
  return Number(data);
}

export async function fetchBasketballSeasons(): Promise<BasketballSeasonsPayload> {
  await syncBasketballSeasonActive();

  const { data, error } = await selectAll<RawBasketballSeason>((from, to) =>
    supabase
      .from("basketball_seasons")
      .select(
        "id, season_number, display_name, starts_at, ends_at, is_active, schema_version",
      )
      .order("season_number", { ascending: true })
      .range(from, to),
  );

  if (error) {
    throw new Error(error.message);
  }

  const seasons = data.map(mapBasketballSeason);
  const active = seasons.find((season) => season.isActive);
  if (!active) {
    throw new Error("No active basketball season configured.");
  }

  return {
    seasons,
    activeSeasonId: active.id,
  };
}

/**
 * Calendar-year seasons (America/Los_Angeles) of a game type, from the year of
 * its first round through the current year. Derived from round timestamps, so
 * there is no table and no rollover.
 */
export async function fetchCalendarSeasons(
  gameTypeId: CalendarSeasonGameTypeId,
): Promise<GameSeasonsPayload> {
  const { data, error } = await supabase
    .from("rounds")
    .select("created_at")
    .eq("game_type_id", gameTypeId)
    .order("created_at", { ascending: true })
    .limit(1);
  if (error) {
    throw new Error(error.message);
  }
  const first = (data as Array<{ created_at: string }> | null)?.[0];
  return buildCalendarSeasons(first?.created_at ?? null);
}

export function fetchFtlSeasons(): Promise<GameSeasonsPayload> {
  return fetchCalendarSeasons("fight-the-landlord");
}

export function fetchHoldemSeasons(): Promise<GameSeasonsPayload> {
  return fetchCalendarSeasons("texas-holdem");
}

export async function fetchBasketballRoundHistory(
  seasonId: number,
): Promise<BasketballRoundHistoryRow[]> {
  const { data, error } = await selectAll<RawRound>((from, to) =>
    supabase
      .from("rounds")
      .select("id, game_id, round_number, created_at, settings_snapshot")
      .eq("game_type_id", "basketball")
      .eq("basketball_season_id", seasonId)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .range(from, to),
  );

  if (error) {
    throw new Error(error.message);
  }

  return data.map((round) => ({
    roundId: round.id,
    gameId: round.game_id,
    roundNumber: round.round_number,
    createdAt: round.created_at,
    settingsSnapshot: round.settings_snapshot ?? undefined,
  }));
}

function isIntegerArray(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => Number.isInteger(item));
}

function parseBasketballRound(
  round: RawRound,
): BasketballDashboardRound | null {
  const snapshot = round.settings_snapshot;
  if (!snapshot || typeof snapshot !== "object") {
    return null;
  }
  const metadata = (snapshot as Record<string, unknown>).metadata;
  if (!metadata || typeof metadata !== "object") {
    return null;
  }
  const mode = (metadata as Record<string, unknown>).mode;
  if (mode !== "basketball") {
    return null;
  }
  const teamAPlayerIds = (metadata as Record<string, unknown>).teamAPlayerIds;
  const teamBPlayerIds = (metadata as Record<string, unknown>).teamBPlayerIds;
  const scoreTeamA = (metadata as Record<string, unknown>).scoreTeamA;
  const scoreTeamB = (metadata as Record<string, unknown>).scoreTeamB;
  if (
    !isIntegerArray(teamAPlayerIds) ||
    !isIntegerArray(teamBPlayerIds) ||
    teamAPlayerIds.length < 1 ||
    teamBPlayerIds.length < 1 ||
    !Number.isInteger(scoreTeamA) ||
    !Number.isInteger(scoreTeamB) ||
    (scoreTeamA as number) < 0 ||
    (scoreTeamB as number) < 0
  ) {
    return null;
  }
  const teamASet = new Set<number>(teamAPlayerIds);
  const teamBSet = new Set<number>(teamBPlayerIds);
  if (teamASet.size !== teamAPlayerIds.length || teamBSet.size !== teamBPlayerIds.length) {
    return null;
  }
  for (const playerId of teamASet) {
    if (teamBSet.has(playerId)) {
      return null;
    }
  }
  return {
    roundId: round.id,
    gameId: round.game_id,
    roundNumber: round.round_number,
    createdAt: round.created_at,
    teamAPlayerIds,
    teamBPlayerIds,
    scoreTeamA: scoreTeamA as number,
    scoreTeamB: scoreTeamB as number,
  };
}

export async function fetchBasketballDashboardData(
  seasonId: number,
): Promise<BasketballDashboardData> {
  const [roundsResult, entriesResult, playersResult] = await Promise.all([
    selectAll<RawRound>((from, to) =>
      supabase
        .from("rounds")
        .select("id, game_id, round_number, created_at, settings_snapshot")
        .eq("game_type_id", "basketball")
        .eq("basketball_season_id", seasonId)
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to),
    ),
    selectAll<RawRoundEntryMetric>((from, to) =>
      supabase
        .from("round_entries")
        .select("round_id, player_id, point_delta")
        .range(from, to),
    ),
    // Deliberately unfiltered by `is_active`: a deactivated ghost still has
    // rows in `rounds` / `round_entries`, and dropping it here is what used to
    // leave the dashboard labelling it by raw id.
    selectAll<RawPlayer>((from, to) =>
      supabase
        .from("players")
        .select("id, display_name, family_id, is_active, is_score_neutral_hidden")
        .range(from, to),
    ),
  ]);

  if (roundsResult.error) {
    throw new Error(roundsResult.error.message);
  }
  if (entriesResult.error) {
    throw new Error(entriesResult.error.message);
  }
  if (playersResult.error) {
    throw new Error(playersResult.error.message);
  }

  const rounds = roundsResult.data
    .map(parseBasketballRound)
    .filter((round): round is BasketballDashboardRound => round !== null);
  const roundIdSet = new Set(rounds.map((round) => round.roundId));

  const roundEntries = entriesResult.data
    .filter((entry) => roundIdSet.has(entry.round_id))
    .map<BasketballDashboardRoundEntry>((entry) => ({
      roundId: entry.round_id,
      playerId: entry.player_id,
      pointDelta: entry.point_delta,
    }));

  const activePlayerIds = new Set(
    roundEntries.map((entry) => entry.playerId),
  );
  const ghostPlayerIds = playersResult.data
    .filter((player) => player.is_score_neutral_hidden)
    .map((player) => player.id);
  const players = playersResult.data
    .filter(
      (player) =>
        player.is_active !== false &&
        activePlayerIds.has(player.id) &&
        !player.is_score_neutral_hidden,
    )
    .map((player) => ({
      id: player.id,
      displayName: player.display_name,
      familyId: player.family_id,
    }))
    .sort((left, right) =>
      left.displayName.localeCompare(right.displayName, undefined, {
        sensitivity: "base",
      }),
    );

  return {
    seasonId,
    players,
    rounds,
    roundEntries,
    ghostPlayerIds,
  };
}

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

export async function fetchPlayerRoundCountsByGameType(
  gameTypeId: GameTypeId,
  options?: { seasonId?: number },
): Promise<Map<number, number>> {
  if (options?.seasonId == null) {
    // Every game of the type: filter round_entries by its game's type in one
    // query (an inner join used only as a filter) instead of listing the game
    // ids first. Same rows as `.in("game_id", <ids of games of this type>)`.
    const { data: entries, error } = await selectAll<{
      round_id: string;
      player_id: number;
      point_delta: number;
    }>((from, to) =>
      supabase
        .from("round_entries")
        .select("round_id, player_id, point_delta, games!inner()")
        .eq("games.game_type_id", gameTypeId)
        .range(from, to),
    );
    if (error) {
      throw new Error(error.message);
    }
    return aggregatePlayerRoundCounts(entries);
  }

  // Basketball: filter rounds to those in the season, then derive game ids.
  const { data: roundRows, error } = await selectAll<{ game_id: string }>(
    (from, to) =>
      supabase
        .from("rounds")
        .select("game_id")
        .eq("game_type_id", gameTypeId)
        .eq("basketball_season_id", options.seasonId!)
        .range(from, to),
  );
  if (error) {
    throw new Error(error.message);
  }
  const gameIds = Array.from(new Set(roundRows.map((row) => row.game_id)));

  if (gameIds.length === 0) {
    return new Map();
  }

  const { data: entries, error: entriesError } = await selectAll<{
    round_id: string;
    player_id: number;
    point_delta: number;
  }>((from, to) =>
    supabase
      .from("round_entries")
      .select("round_id, player_id, point_delta")
      .in("game_id", gameIds)
      .range(from, to),
  );
  if (entriesError) {
    throw new Error(entriesError.message);
  }

  return aggregatePlayerRoundCounts(entries);
}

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

export async function fetchLeaderboards(
  gameTypeFilter: GameTypeId | "all" = "all",
  options?: {
    basketballSeasonId?: number;
    /** Season id (a year) for Fight the Landlord and Texas Hold'em. */
    calendarSeasonId?: number;
    applyMinRoundsFilter?: boolean;
    /** Overrides the default `LEADERBOARD_MIN_ROUNDS` threshold. */
    minRounds?: number;
  },
): Promise<LeaderboardData> {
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

  const activePlayerIds = new Set(allPlayers.map((p) => p.id));
  const playerById = new Map(allPlayers.map((p) => [p.id, p]));

  const allPlayerIds = new Set<number>();
  for (const id of pointsByPlayerId.keys()) allPlayerIds.add(id);
  for (const id of moneyByPlayerId.keys()) allPlayerIds.add(id);
  for (const id of gameWinLossByPlayerId.keys()) allPlayerIds.add(id);

  const playerRows: PlayerLeaderboardRow[] = Array.from(allPlayerIds)
    .filter((id) => activePlayerIds.has(id))
    .filter((id) => !hiddenPlayerIds.has(id))
    .filter((id) => {
      if (!seasonRoundIds) return true;
      const points = pointsByPlayerId.get(id);
      return (
        (points?.totalPoints ?? 0) !== 0 ||
        (points?.roundsWon ?? 0) > 0 ||
        (points?.roundsLost ?? 0) > 0
      );
    })
    .map((playerId): PlayerLeaderboardRow => {
      const player = playerById.get(playerId);
      const points = pointsByPlayerId.get(playerId) ?? {
        totalPoints: 0,
        roundsWon: 0,
        roundsLost: 0,
      };
      const gameStats = gameWinLossByPlayerId.get(playerId) ?? {
        gamesWon: 0,
        gamesLost: 0,
      };
      const roundsPlayed = points.roundsWon + points.roundsLost;
      return {
        playerId,
        displayName: player?.display_name ?? String(playerId),
        familyId: player?.family_id ?? null,
        totalPoints: points.totalPoints,
        avgPointsPerRound:
          gameTypeFilter === "fight-the-landlord" && roundsPlayed > 0
            ? (playedPointsByPlayerId.get(playerId) ?? 0) / roundsPlayed
            : null,
        totalMoneyCents: moneyByPlayerId.get(playerId) ?? 0,
        roundsWon: points.roundsWon,
        roundsLost: points.roundsLost,
        gamesWon: gameStats.gamesWon,
        gamesLost: gameStats.gamesLost,
        playedMoneyRound: moneyRoundPlayerIds.has(playerId),
      };
    })
    .sort((left, right) => right.totalPoints - left.totalPoints);

  const filteredPlayerRows = options?.applyMinRoundsFilter
    ? applyLeaderboardMinRoundsFilter(playerRows, options?.minRounds)
    : playerRows;

  const families = familiesResult.data;

  const familyRows: FamilyLeaderboardRow[] = families
    .map((family) => {
      const members = allPlayers.filter(
        (player) =>
          player.family_id === family.id &&
          !player.is_score_neutral_hidden,
      );
      if (members.length < 2) {
        return null;
      }

      const memberRows = playerRows.filter((row) =>
        members.some((member) => member.id === row.playerId),
      );

      return {
        familyId: family.id,
        familyName: family.name,
        memberNames: members.map((member) => member.display_name),
        totalPoints: memberRows.reduce((sum, row) => sum + row.totalPoints, 0),
        totalMoneyCents: memberRows.reduce(
          (sum, row) => sum + row.totalMoneyCents,
          0,
        ),
        roundsWon: memberRows.reduce((sum, row) => sum + row.roundsWon, 0),
        roundsLost: memberRows.reduce((sum, row) => sum + row.roundsLost, 0),
        gamesWon: memberRows.reduce((sum, row) => sum + row.gamesWon, 0),
        gamesLost: memberRows.reduce((sum, row) => sum + row.gamesLost, 0),
      };
    })
    .filter((family): family is FamilyLeaderboardRow => family !== null)
    .sort((left, right) => right.totalPoints - left.totalPoints);

  return {
    seasonId: options?.basketballSeasonId ?? calendarSeasonId,
    players: filteredPlayerRows,
    families: familyRows,
  };
}

/**
 * Fight the Landlord dashboard data. With `seasonId` (a calendar year), only
 * that season's rounds count; without it, all FTL history.
 */
export async function fetchFtlDashboardData(
  seasonId?: number,
): Promise<FtlDashboardData> {
  const window = seasonId != null ? calendarSeasonWindow(seasonId) : null;
  const [roundsResult, entriesResult, playersResult] = await Promise.all([
    selectAll<{
      id: string;
      game_id: string;
      created_at: string;
      settings_snapshot: Record<string, unknown>;
    }>((from, to) => {
      let query = supabase
        .from("rounds")
        .select("id, game_id, created_at, settings_snapshot")
        .eq("game_type_id", "fight-the-landlord");
      if (window) {
        query = query
          .gte("created_at", window.startsAt)
          .lt("created_at", window.endsAt);
      }
      return query
        .order("created_at", { ascending: true })
        .order("id", { ascending: true })
        .range(from, to);
    }),
    selectAll<{ round_id: string; player_id: number; point_delta: number }>(
      (from, to) =>
        supabase
          .from("round_entries")
          .select("round_id, player_id, point_delta")
          .range(from, to),
    ),
    // As in `fetchBasketballDashboardData`, unfiltered by `is_active` so that
    // deactivated ghosts are still recognisable as ghosts.
    selectAll<RawPlayer>((from, to) =>
      supabase
        .from("players")
        .select("id, display_name, family_id, is_active, is_score_neutral_hidden")
        .range(from, to),
    ),
  ]);

  if (roundsResult.error) throw new Error(roundsResult.error.message);
  if (entriesResult.error) throw new Error(entriesResult.error.message);
  if (playersResult.error) throw new Error(playersResult.error.message);

  const entriesByRoundId = new Map<string, Array<{ pointDelta: number }>>();
  for (const entry of entriesResult.data) {
    const list = entriesByRoundId.get(entry.round_id) ?? [];
    list.push({ pointDelta: entry.point_delta });
    entriesByRoundId.set(entry.round_id, list);
  }

  // Filter to rounds with landlordSideSelections in metadata. See Bottom Card
  // rounds are not played hands, so they never feed landlord stats.
  const ftlRounds = roundsResult.data
    .filter((round) => {
      const meta = round.settings_snapshot?.metadata as
        | Record<string, unknown>
        | undefined;
      if (!meta || meta.mode !== "fight-the-landlord") return false;
      if (
        isFtlSeeBottomCardRound({
          metadata: meta,
          entries: entriesByRoundId.get(round.id) ?? [],
        })
      ) {
        return false;
      }
      const selections = meta.landlordSideSelections;
      return (
        Array.isArray(selections) &&
        selections.length > 0 &&
        typeof meta.outcome === "string" &&
        (meta.outcome === "won" || meta.outcome === "lost")
      );
    })
    .map((round) => {
      const meta = round.settings_snapshot.metadata as Record<
        string,
        unknown
      >;
      return {
        roundId: round.id,
        gameId: round.game_id,
        createdAt: round.created_at,
        landlordSideSelections: meta.landlordSideSelections as number[],
        numBombs: (meta.numBombs as number) ?? 0,
        gameMultiplier: (meta.gameMultiplier as number) ?? 1,
        outcome: meta.outcome as "won" | "lost",
        ...(typeof meta.landlordCallerId === "number"
          ? { landlordCallerId: meta.landlordCallerId }
          : {}),
      };
    });

  const ftlRoundIds = new Set(ftlRounds.map((r) => r.roundId));

  const ftlEntries = entriesResult.data
    .filter((entry) => ftlRoundIds.has(entry.round_id))
    .map((entry) => ({
      roundId: entry.round_id,
      playerId: entry.player_id,
      pointDelta: entry.point_delta,
    }));

  const activePlayerIds = new Set(ftlEntries.map((e) => e.playerId));
  const ghostPlayerIds = playersResult.data
    .filter((p) => p.is_score_neutral_hidden)
    .map((p) => p.id);
  const players = playersResult.data
    .filter(
      (p) =>
        p.is_active !== false &&
        activePlayerIds.has(p.id) &&
        !p.is_score_neutral_hidden,
    )
    .map((p) => ({ id: p.id, displayName: p.display_name, familyId: p.family_id }))
    .sort((a, b) => a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }));

  return {
    players,
    rounds: ftlRounds,
    roundEntries: ftlEntries,
    ghostPlayerIds,
  };
}
