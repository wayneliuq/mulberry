/**
 * Pure round builders: turn a round's inputs into the exact `create_round`
 * payload (entries + summary text + metadata) the admin-write function stores.
 *
 * Shared by the game page (`GameViewPage`) and the agent CLI
 * (`scripts/agent/mulberry.ts`) so a round entered by an agent is identical to
 * one entered in the UI. Builders never touch the network or the DOM; input
 * problems surface as a thrown `RoundBuildError` whose message is safe to show
 * to a user (the page shows it in an alert, the CLI prints it).
 */
import {
  basketballMatchupRosters,
  type BasketballMatchup,
  type BasketballTeamAssignments,
} from "../basketball/basketballTeams";
import {
  DEFAULT_BASKETBALL_LEDGER_SCALE,
  formatSignedPoints,
} from "../game-types/basketball";
import { buildBasketballScoredRoundEntries } from "../game-types/basketballRoundDraft";
import { calculateDixitRound } from "../game-types/dixit";
import {
  calculateFightTheLandlordRound,
  calculateSeeBottomCardRound,
} from "../game-types/fightTheLandlord";
import {
  MANUAL_BALANCE_NO_AUTO_SLOTS_MESSAGE,
  clampToTwoDecimals,
  finalizeRoundPointEntriesForSubmit,
  parseManualPointInputs,
} from "../game-types/manualPointBalance";
import {
  calculateWerewolvesRound,
  type WerewolfTeamId,
} from "../game-types/werewolves";
import {
  balanceManualEntriesExcludingGhosts,
  mergeCalculatedEntriesWithGhostZeros,
} from "../players/playerEligibility";
import { copy } from "../ui/copy";

export class RoundBuildError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RoundBuildError";
  }
}

export type RoundEntry = { playerId: number; pointDelta: number };

export type RoundPayload = {
  entries: RoundEntry[];
  summaryText: string;
  metadata: Record<string, unknown>;
};

/** An unlocked player in the round, in the order the form lists them. */
export type RoundPlayer = {
  playerId: number;
  displayName: string;
  joinOrder: number;
};

/** Point inputs keyed by player id, as typed into a form (string) or parsed. */
export type PointInputs = Record<number, string | number>;

function signed(value: number) {
  return `${value > 0 ? "+" : ""}${value}`;
}

function nameMap(players: RoundPlayer[]) {
  return new Map(players.map((player) => [player.playerId, player.displayName]));
}

function asStringInputs(inputs: PointInputs): Record<number, string> {
  const out: Record<number, string> = {};
  for (const [key, value] of Object.entries(inputs)) {
    out[Number(key)] = String(value);
  }
  return out;
}

/**
 * Manual point entry shared by Texas Hold'em and every game type's "manual"
 * mode: a 0 (or blank) input auto-splits the remainder so the round is
 * zero-sum; ghosts are forced to 0.
 */
export function buildBalancedManualRound({
  inputs,
  playerIds,
  metadata,
  nameById,
  ghostPlayerIds,
}: {
  inputs: PointInputs;
  playerIds: number[];
  metadata: Record<string, unknown>;
  nameById: Map<number, string>;
  ghostPlayerIds: Set<number>;
}): RoundPayload {
  const balance = balanceManualEntriesExcludingGhosts(
    parseManualPointInputs(asStringInputs(inputs), playerIds),
    ghostPlayerIds,
  );
  if (!balance.ok) {
    throw new RoundBuildError(MANUAL_BALANCE_NO_AUTO_SLOTS_MESSAGE);
  }

  const scoringPlayerIds = playerIds.filter((id) => !ghostPlayerIds.has(id));
  const { entries, total, balanced } = finalizeRoundPointEntriesForSubmit(
    balance.entries.map((entry) => ({
      playerId: entry.playerId,
      pointDelta: entry.pointDelta,
    })),
    scoringPlayerIds.length > 0 ? scoringPlayerIds : playerIds,
  );
  if (!balanced) {
    throw new RoundBuildError(
      `Round entries do not balance (total ${total.toFixed(2)}). Use Balance to zero, then save.`,
    );
  }
  const summaryText = entries
    .map((entry) => {
      const name = nameById.get(entry.playerId) ?? entry.playerId;
      return `${name} ${signed(clampToTwoDecimals(entry.pointDelta))}`;
    })
    .join(", ");

  return { entries, summaryText, metadata };
}

export function buildTexasHoldemRound({
  players,
  inputs,
  ghostPlayerIds,
}: {
  players: RoundPlayer[];
  inputs: PointInputs;
  ghostPlayerIds: Set<number>;
}): RoundPayload {
  return buildBalancedManualRound({
    inputs,
    playerIds: players.map((player) => player.playerId),
    metadata: { mode: "texas-holdem" },
    nameById: nameMap(players),
    ghostPlayerIds,
  });
}

/** `manualInput: true` round for any game type's manual mode. */
export function buildManualModeRound({
  mode,
  players,
  inputs,
  ghostPlayerIds,
}: {
  mode: "fight-the-landlord" | "werewolves" | "dixit";
  players: RoundPlayer[];
  inputs: PointInputs;
  ghostPlayerIds: Set<number>;
}): RoundPayload {
  return buildBalancedManualRound({
    inputs,
    playerIds: players.map((player) => player.playerId),
    metadata: { mode, manualInput: true },
    nameById: nameMap(players),
    ghostPlayerIds,
  });
}

/** Dixit: `inputs` are each player's raw round score. */
export function buildDixitRound({
  players,
  inputs,
  ghostPlayerIds,
}: {
  players: RoundPlayer[];
  inputs: PointInputs;
  ghostPlayerIds: Set<number>;
}): RoundPayload {
  const scoringPlayers = players.filter(
    (player) => !ghostPlayerIds.has(player.playerId),
  );
  const entries = scoringPlayers.map((player) => ({
    playerId: player.playerId,
    pointDelta: clampToTwoDecimals(Number(inputs[player.playerId] ?? 0)),
    joinOrder: player.joinOrder,
  }));
  const result = calculateDixitRound({ entries });
  const outbound = mergeCalculatedEntriesWithGhostZeros(
    result.entries.map((entry) => ({
      playerId: Number(entry.playerId),
      pointDelta: clampToTwoDecimals(entry.pointDelta),
    })),
    players.map((player) => player.playerId),
    ghostPlayerIds,
  );
  const byPlayerId = new Map(
    outbound.map((entry) => [entry.playerId, entry.pointDelta]),
  );
  const summaryText = [...players]
    .sort((a, b) => a.joinOrder - b.joinOrder)
    .map((player) => {
      const pointDelta = byPlayerId.get(player.playerId) ?? 0;
      return `${player.displayName} ${signed(clampToTwoDecimals(pointDelta))}`;
    })
    .join(", ");

  return {
    entries: outbound,
    summaryText,
    metadata: { mode: "dixit", rawEntries: entries },
  };
}

/**
 * Fight the Landlord. `selections` counts how many landlord-side picks each
 * player holds (a player can hold more than one). `landlordCallerId` is the one
 * player who called Landlord: leave it out for seasons that don't record it;
 * `null` means it should have been picked and wasn't.
 */
export function buildFightTheLandlordRound({
  players,
  ghostPlayerIds,
  pointBasis,
  outcome,
  numBombs,
  gameMultiplier,
  selections,
  landlordCallerId,
}: {
  players: RoundPlayer[];
  ghostPlayerIds: Set<number>;
  pointBasis: number;
  outcome: "won" | "lost";
  numBombs: number;
  gameMultiplier: number;
  selections: Record<number, number>;
  landlordCallerId?: number | null;
}): RoundPayload {
  const scoringPlayers = players.filter(
    (player) => !ghostPlayerIds.has(player.playerId),
  );
  const landlordSideSelections: string[] = [];
  for (const player of scoringPlayers) {
    const count = selections[player.playerId] ?? 0;
    for (let i = 0; i < count; i += 1) {
      landlordSideSelections.push(String(player.playerId));
    }
  }

  if (landlordSideSelections.length === 0) {
    throw new RoundBuildError("Select at least one landlord-side selection.");
  }
  // Checked against the raw picks, not `landlordSideSelections`: a ghost can
  // call Landlord even though it scores nothing.
  if (
    landlordCallerId !== undefined &&
    (landlordCallerId === null ||
      !players.some((player) => player.playerId === landlordCallerId) ||
      (selections[landlordCallerId] ?? 0) < 1)
  ) {
    throw new RoundBuildError(
      "Tick the one player on the landlord side who called Landlord.",
    );
  }

  const result = calculateFightTheLandlordRound({
    activePlayerIds: scoringPlayers.map((player) => String(player.playerId)),
    landlordSideSelections,
    outcome,
    pointBasis,
    numBombs,
    gameMultiplier,
  });

  const nameById = nameMap(players);
  const entries = mergeCalculatedEntriesWithGhostZeros(
    result.entries.map((entry) => ({
      playerId: Number(entry.playerId),
      pointDelta: entry.pointDelta,
    })),
    players.map((player) => player.playerId),
    ghostPlayerIds,
  );
  const summaryText = entries
    .map(
      (entry) =>
        `${nameById.get(entry.playerId) ?? entry.playerId} ${signed(entry.pointDelta)}`,
    )
    .join(", ");

  return {
    entries,
    summaryText,
    metadata: {
      mode: "fight-the-landlord",
      outcome,
      landlordSideSelections: landlordSideSelections.map((id) => Number(id)),
      numBombs,
      gameMultiplier,
      ...(landlordCallerId != null ? { landlordCallerId } : {}),
    },
  };
}

export function buildFtlSeeBottomCardRound({
  players,
  recipientOrder = players,
  ghostPlayerIds,
  userPlayerId,
}: {
  players: RoundPlayer[];
  /**
   * Display order of the round's players; leftover cents from an uneven split
   * go to the first recipients in this order. Defaults to `players`.
   */
  recipientOrder?: RoundPlayer[];
  ghostPlayerIds: Set<number>;
  userPlayerId: number | null;
}): RoundPayload {
  if (userPlayerId === null) {
    throw new RoundBuildError("Select who used See Bottom Card.");
  }
  const calculated = calculateSeeBottomCardRound({
    activePlayerIds: recipientOrder
      .filter((player) => !ghostPlayerIds.has(player.playerId))
      .map((player) => player.playerId),
    userPlayerId,
  });
  const entries = mergeCalculatedEntriesWithGhostZeros(
    calculated,
    players.map((player) => player.playerId),
    ghostPlayerIds,
  );
  const nameById = nameMap(players);
  const summaryText = `See Bottom Card: ${entries
    .map(
      (entry) =>
        `${nameById.get(entry.playerId) ?? entry.playerId} ${signed(entry.pointDelta)}`,
    )
    .join(", ")}`;

  return {
    entries,
    summaryText,
    metadata: {
      mode: "fight-the-landlord",
      seeBottomCard: true,
      seeBottomCardPlayerId: userPlayerId,
    },
  };
}

/** Werewolves. Players missing from `playerTeams` are villagers. */
export function buildWerewolvesRound({
  players,
  ghostPlayerIds,
  pointBasis,
  playerTeams,
  survivedIds,
  winningTeamIds,
}: {
  players: RoundPlayer[];
  ghostPlayerIds: Set<number>;
  pointBasis: number;
  playerTeams: Record<number, WerewolfTeamId>;
  survivedIds: number[];
  winningTeamIds: WerewolfTeamId[];
}): RoundPayload {
  const scoringPlayers = players.filter(
    (player) => !ghostPlayerIds.has(player.playerId),
  );
  if (scoringPlayers.length < 3) {
    throw new RoundBuildError(
      "Need at least three scoring (non-ghost) unlocked players.",
    );
  }
  const activePlayerIds = scoringPlayers.map((p) => String(p.playerId));
  const result = calculateWerewolvesRound({
    activePlayerIds,
    pointBasis,
    playerAssignments: activePlayerIds.map((playerId) => ({
      playerId,
      team: playerTeams[Number(playerId)] ?? "villager",
    })),
    survivedPlayerIds: survivedIds
      .filter((id) => !ghostPlayerIds.has(id))
      .map(String),
    winningTeamIds,
  });
  const nameById = nameMap(players);
  const entries = mergeCalculatedEntriesWithGhostZeros(
    result.entries.map((entry) => ({
      playerId: Number(entry.playerId),
      pointDelta: entry.pointDelta,
    })),
    players.map((player) => player.playerId),
    ghostPlayerIds,
  );
  const summaryText = entries
    .map((e) => `${nameById.get(e.playerId) ?? e.playerId} ${signed(e.pointDelta)}`)
    .join(", ");

  return {
    entries,
    summaryText,
    metadata: { mode: "werewolves", winningTeamIds },
  };
}

function basketballRosters(
  players: RoundPlayer[],
  teamByPlayerId: BasketballTeamAssignments,
  matchup: BasketballMatchup,
) {
  const { teamAPlayerIds, teamBPlayerIds } = basketballMatchupRosters(
    players.map((player) => player.playerId),
    teamByPlayerId,
    matchup,
  );
  if (teamAPlayerIds.length < 1 || teamBPlayerIds.length < 1) {
    throw new RoundBuildError(
      copy.gameView.basketballMatchupNeedsBothTeams(matchup),
    );
  }
  return { teamA: teamAPlayerIds, teamB: teamBPlayerIds };
}

/**
 * Scored basketball round: OpenSkill movement over the season's history, with
 * a house line that makes players + house exactly zero.
 */
export function buildBasketballRound({
  players,
  teamByPlayerId,
  matchup,
  scoreTeamA,
  scoreTeamB,
  seasonHistory,
  ghostPlayerIds,
  scoringSystem,
}: {
  players: RoundPlayer[];
  teamByPlayerId: BasketballTeamAssignments;
  matchup: BasketballMatchup;
  scoreTeamA: number;
  scoreTeamB: number;
  seasonHistory: Array<{ settingsSnapshot?: Record<string, unknown> }>;
  ghostPlayerIds: Set<number>;
  scoringSystem: "1/2" | "2/3";
}): RoundPayload {
  // A round is one matchup out of the lineup: the other teams sit it out and
  // are simply absent from the stored `teamAPlayerIds` / `teamBPlayerIds`.
  const { teamA, teamB } = basketballRosters(players, teamByPlayerId, matchup);

  if (
    !Number.isInteger(scoreTeamA) ||
    !Number.isInteger(scoreTeamB) ||
    scoreTeamA < 0 ||
    scoreTeamB < 0
  ) {
    throw new RoundBuildError("Enter non-negative integer scores for both teams.");
  }

  // The draft is exact by construction (players + house = 0) and is never
  // user-editable; never run it through the cent-rounding finalizer, which
  // would break the exact match with the OpenSkill ranking.
  const draft = buildBasketballScoredRoundEntries({
    seasonHistory,
    teamAPlayerIds: teamA,
    teamBPlayerIds: teamB,
    scoreTeamA,
    scoreTeamB,
    ghostPlayerIds,
    scoringSystem,
  });
  if (!draft) {
    throw new RoundBuildError("Could not calculate points for this matchup.");
  }
  const { entries, houseDelta } = draft;

  const nameById = nameMap(players);
  const summaryText = [
    ...entries.map(
      (entry) =>
        `${nameById.get(entry.playerId) ?? entry.playerId} ${formatSignedPoints(entry.pointDelta)}`,
    ),
    `House ${formatSignedPoints(houseDelta)}`,
  ].join(", ");

  return {
    entries,
    summaryText,
    metadata: {
      mode: "basketball",
      teamAPlayerIds: teamA,
      teamBPlayerIds: teamB,
      scoreTeamA,
      scoreTeamB,
      basketballLedgerScale: DEFAULT_BASKETBALL_LEDGER_SCALE,
      scoringSystem,
      // The house line is what makes the round ledger balance exactly.
      // Never add it to a player entry.
      basketballHousePointDelta: houseDelta,
    },
  };
}

/** Manual-input basketball round: player-zero-sum, no house line. */
export function buildBasketballManualRound({
  players,
  teamByPlayerId,
  matchup,
  inputs,
  ghostPlayerIds,
}: {
  players: RoundPlayer[];
  teamByPlayerId: BasketballTeamAssignments;
  matchup: BasketballMatchup;
  inputs: PointInputs;
  ghostPlayerIds: Set<number>;
}): RoundPayload {
  const { teamA, teamB } = basketballRosters(players, teamByPlayerId, matchup);
  return buildBalancedManualRound({
    inputs,
    playerIds: [...teamA, ...teamB],
    metadata: {
      mode: "basketball",
      manualInput: true,
      teamAPlayerIds: teamA,
      teamBPlayerIds: teamB,
    },
    nameById: nameMap(players),
    ghostPlayerIds,
  });
}
