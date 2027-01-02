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

type RawPlayerWithFamily = RawPlayer & { families: { name: string } | null };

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
  const { data, error } = await selectAll<RawPlayerWithFamily>((from, to) =>
    supabase
      .from("players")
      .select("id, display_name, family_id, families(name), is_score_neutral_hidden")
      .eq("is_active", true)
      .order("display_name", { ascending: true })
      .range(from, to)
      .returns<RawPlayerWithFamily[]>(),
  );

  if (error) {
    throw new Error(error.message);
  }

  return data.map<PlayerSummary>((player) => ({
    id: player.id,
    displayName: player.display_name,
    familyId: player.family_id,
    familyName: player.families?.name ?? null,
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
  const loadSeasons = () =>
    selectAll<RawBasketballSeason>((from, to) =>
      supabase
        .from("basketball_seasons")
        .select(
          "id, season_number, display_name, starts_at, ends_at, is_active, schema_version",
        )
        .order("season_number", { ascending: true })
        .range(from, to),
    );

  // Syncing only changes anything on the day a season rolls over, so read the
  // list alongside it and read again only if the active season turned out to
  // be a different one.
  const [activeId, firstRead] = await Promise.all([
    syncBasketballSeasonActive(),
    loadSeasons(),
  ]);
  const isCurrent = firstRead.data.some(
    (season) => season.is_active && season.id === activeId,
  );
  const { data, error } =
    firstRead.error || isCurrent ? firstRead : await loadSeasons();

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
        .select("round_id, player_id, point_delta, rounds!inner()")
        .eq("rounds.game_type_id", "basketball")
        .eq("rounds.basketball_season_id", seasonId)
        .order("id", { ascending: true })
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

export { fetchLeaderboards, findFtlSeeBottomCardRoundIds } from "./leaderboardStats";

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
      (from, to) => {
        let query = supabase
          .from("round_entries")
          .select("round_id, player_id, point_delta, rounds!inner()")
          .eq("rounds.game_type_id", "fight-the-landlord");
        if (window) {
          query = query
            .gte("rounds.created_at", window.startsAt)
            .lt("rounds.created_at", window.endsAt);
        }
        return query.order("id", { ascending: true }).range(from, to);
      },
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
