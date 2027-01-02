import { describe, expect, it } from "vitest";
import type { GameDetails } from "../../lib/api/types";
import {
  gameWithoutRound,
  gameWithPlayerLock,
  gameWithPlayers,
  gameWithRound,
} from "./optimisticGame";

const game: GameDetails = {
  id: "g",
  displayName: "Friday",
  gameTypeId: "texas-holdem",
  status: "open",
  pointBasis: 1,
  moneyPerPointCents: 5,
  createdAt: "",
  updatedAt: "",
  endedAt: null,
  players: [1, 2].map((id) => ({
    gamePlayerId: `gp-${id}`,
    playerId: id,
    displayName: `P${id}`,
    familyId: null, familyName: null,
    joinOrder: id,
    isLocked: false,
    isScoreNeutralHidden: false,
    total: id === 1 ? 4 : -4,
  })),
  rounds: [
    {
      id: "r-3",
      roundNumber: 3,
      createdAt: "",
      summaryText: "",
      entries: [
        { playerId: 1, displayName: "P1", pointDelta: 4 },
        { playerId: 2, displayName: "P2", pointDelta: -4 },
      ],
    },
  ],
  settlement: null,
};
const round = {
  id: "new",
  createdAt: "now",
  summaryText: "P2 won",
  metadata: { mode: "texas-holdem" },
  entries: [
    { playerId: 1, pointDelta: -10 },
    { playerId: 2, pointDelta: 10 },
  ],
};
const totals = (g: GameDetails) => g.players.map((player) => player.total);

describe("optimistic game edits", () => {
  it("adds a round on top, with totals, number and names", () => {
    const next = gameWithRound(game, round);
    expect(next.rounds.map((r) => r.roundNumber)).toEqual([4, 3]);
    expect(next.rounds[0]!.entries[0]).toEqual({
      playerId: 2,
      displayName: "P2",
      pointDelta: 10,
    });
    expect(next.rounds[0]!.settingsSnapshot).toEqual({
      pointBasis: 1,
      moneyPerPointCents: 5,
      metadata: { mode: "texas-holdem" },
    });
    expect(totals(next)).toEqual([-6, 6]);
  });

  it("does not count a round the server data already includes", () => {
    const saved = gameWithRound(game, round);
    expect(gameWithRound(saved, round)).toBe(saved);
  });

  it("takes a deleted round off the totals, once", () => {
    const next = gameWithoutRound(game, "r-3");
    expect(next.rounds).toEqual([]);
    expect(totals(next)).toEqual([0, 0]);
    expect(gameWithoutRound(next, "r-3")).toBe(next);
  });

  it("adds only players who are not in the game yet", () => {
    const player = (id: number) => ({
      id,
      displayName: `P${id}`,
      familyId: null,
      familyName: null,
      isScoreNeutralHidden: false,
    });
    const next = gameWithPlayers(game, [player(2), player(9)]);
    expect(next.players.map((p) => [p.playerId, p.joinOrder])).toEqual([
      [1, 1],
      [2, 2],
      [9, 3],
    ]);
  });

  it("locks one player", () => {
    expect(
      gameWithPlayerLock(game, "gp-2", true).players.map((p) => p.isLocked),
    ).toEqual([false, true]);
  });
});
