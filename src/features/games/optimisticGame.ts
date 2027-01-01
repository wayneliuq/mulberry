import type {
  BasketballTeamPreset,
  GameDetails,
  PlayerSummary,
  RoundEntrySummary,
} from "../../lib/api/types";
import { resolvePlayerId } from "../../lib/optimistic/pendingEdits";

/**
 * What each game edit does to the game on screen, before the server confirms
 * it. All pure, and all safe to apply to data that already includes the edit.
 */

const PENDING_ID_PREFIX = "pending:";

export function createPendingId(): string {
  return `${PENDING_ID_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}`;
}

/** A row the server has not given a real id yet, so it can't be edited. */
export function isPendingId(id: string): boolean {
  return id.startsWith(PENDING_ID_PREFIX);
}

function withEntryPoints(
  game: GameDetails,
  entries: RoundEntrySummary[],
  sign: 1 | -1,
): GameDetails["players"] {
  const deltaByPlayerId = new Map(
    entries.map((entry) => [entry.playerId, entry.pointDelta]),
  );
  return game.players.map((player) => {
    const delta = deltaByPlayerId.get(player.playerId);
    return delta === undefined
      ? player
      : { ...player, total: player.total + sign * delta };
  });
}

export function gameWithRound(
  game: GameDetails,
  round: {
    id: string;
    createdAt: string;
    summaryText: string;
    metadata?: Record<string, unknown>;
    entries: Array<{ playerId: number; pointDelta: number }>;
  },
): GameDetails {
  if (game.rounds.some((existing) => existing.id === round.id)) {
    return game;
  }
  const nameById = new Map(
    game.players.map((player) => [player.playerId, player.displayName]),
  );
  const entries = round.entries
    .map((entry) => ({
      playerId: entry.playerId,
      displayName: nameById.get(entry.playerId) ?? String(entry.playerId),
      pointDelta: entry.pointDelta,
    }))
    .sort((left, right) => right.pointDelta - left.pointDelta);
  const lastRoundNumber = game.rounds.reduce(
    (highest, existing) => Math.max(highest, existing.roundNumber),
    0,
  );
  return {
    ...game,
    players: withEntryPoints(game, entries, 1),
    rounds: [
      {
        id: round.id,
        roundNumber: lastRoundNumber + 1,
        createdAt: round.createdAt,
        summaryText: round.summaryText,
        settingsSnapshot: {
          pointBasis: game.pointBasis,
          moneyPerPointCents: game.moneyPerPointCents,
          metadata: round.metadata ?? {},
        },
        entries,
      },
      ...game.rounds,
    ],
  };
}

export function gameWithoutRound(
  game: GameDetails,
  roundId: string,
): GameDetails {
  const round = game.rounds.find((candidate) => candidate.id === roundId);
  if (!round) {
    return game;
  }
  return {
    ...game,
    players: withEntryPoints(game, round.entries, -1),
    rounds: game.rounds.filter((candidate) => candidate.id !== roundId),
  };
}

export function gameWithPlayers(
  game: GameDetails,
  added: PlayerSummary[],
): GameDetails {
  const presentIds = new Set(game.players.map((player) => player.playerId));
  const lastJoinOrder = game.players.reduce(
    (highest, player) => Math.max(highest, player.joinOrder),
    0,
  );
  const newPlayers = added
    .map((player) => ({ ...player, id: resolvePlayerId(player.id) }))
    .filter((player) => !presentIds.has(player.id));
  return {
    ...game,
    players: [
      ...game.players,
      ...newPlayers.map((player, index) => ({
        gamePlayerId: `${PENDING_ID_PREFIX}player-${player.id}`,
        playerId: player.id,
        displayName: player.displayName,
        familyId: player.familyId,
        joinOrder: lastJoinOrder + index + 1,
        isLocked: false,
        isScoreNeutralHidden: player.isScoreNeutralHidden,
        total: 0,
      })),
    ],
  };
}

export function gameWithoutPlayer(
  game: GameDetails,
  gamePlayerId: string,
): GameDetails {
  return {
    ...game,
    players: game.players.filter(
      (player) => player.gamePlayerId !== gamePlayerId,
    ),
  };
}

export function gameWithPlayerLock(
  game: GameDetails,
  gamePlayerId: string,
  isLocked: boolean,
): GameDetails {
  return {
    ...game,
    players: game.players.map((player) =>
      player.gamePlayerId === gamePlayerId ? { ...player, isLocked } : player,
    ),
  };
}

export function gameWithLineup(
  game: GameDetails,
  lineup: BasketballTeamPreset,
): GameDetails {
  const lineups = game.basketballTeamPresets ?? [];
  return lineups.some((existing) => existing.id === lineup.id)
    ? game
    : { ...game, basketballTeamPresets: [lineup, ...lineups] };
}
