import { describe, expect, it, vi } from "vitest";
import type { GamePlayerSummary, RoundSummary } from "../../lib/api/types";
import { deliverImage } from "./exportScoreboard";
import { buildScoreboard, scoreboardFileName } from "./scoreboard";

function player(
  playerId: number,
  displayName: string,
  total: number,
  isScoreNeutralHidden = false,
): GamePlayerSummary {
  return {
    gamePlayerId: `gp-${playerId}`,
    playerId,
    displayName,
    familyId: null,
    joinOrder: playerId,
    isLocked: false,
    isScoreNeutralHidden,
    total,
  };
}

function round(roundNumber: number, deltas: Record<number, number>): RoundSummary {
  return {
    id: `r-${roundNumber}`,
    roundNumber,
    createdAt: "2026-11-30T20:00:00Z",
    summaryText: "",
    entries: Object.entries(deltas).map(([playerId, pointDelta]) => ({
      playerId: Number(playerId),
      displayName: "",
      pointDelta,
    })),
  };
}

const baseGame = {
  displayName: "Friday poker",
  gameTypeId: "texas-holdem" as const,
  status: "open" as const,
  moneyPerPointCents: 0,
  createdAt: "2026-11-30T20:00:00Z",
  endedAt: null,
};

describe("buildScoreboard", () => {
  it("ranks highest first, shares ranks on ties and leaves out ghosts", () => {
    const board = buildScoreboard(
      {
        ...baseGame,
        players: [
          player(1, "Ann", -5),
          player(2, "Ghost 1", 0, true),
          player(3, "Bo", 10),
          player(4, "Cy", 2.5),
          player(5, "Di", 2.5),
        ],
        rounds: [round(1, { 1: -5, 3: 10, 4: 2.5, 5: 2.5, 2: 0 })],
      },
      { formatDate: () => "Nov 30" },
    );

    expect(board.rows.map((row) => [row.rank, row.displayName, row.total])).toEqual([
      [1, "Bo", 10],
      [2, "Cy", 2.5],
      [2, "Di", 2.5],
      [4, "Ann", -5],
    ]);
    expect(board.title).toBe("Friday poker");
    expect(board.eyebrow).toBe("Scores");
    expect(board.subtitle).toBe("Texas Hold'em · Nov 30 · 1 round");
  });

  it("counts rounds played and won, and converts to money when the game has a rate", () => {
    const board = buildScoreboard({
      ...baseGame,
      status: "settled",
      moneyPerPointCents: 25,
      players: [player(1, "Ann", 3.5), player(2, "Bo", -3.5)],
      rounds: [round(1, { 1: 4, 2: -4 }), round(2, { 1: -1, 2: 1 })],
    });

    expect(board.rows[0]).toMatchObject({
      displayName: "Ann",
      roundsPlayed: 2,
      roundsWon: 1,
      moneyCents: 88,
    });
    expect(board.rows[1]).toMatchObject({ displayName: "Bo", moneyCents: -88 });
    expect(board.eyebrow).toBe("Final scores");
  });

  it("leaves money out when the game has no rate", () => {
    const board = buildScoreboard({ ...baseGame, players: [player(1, "Ann", 3)], rounds: [] });
    expect(board.rows[0].moneyCents).toBeNull();
  });
});

describe("scoreboardFileName", () => {
  it("slugs the title and adds the date", () => {
    expect(scoreboardFileName("Friday Poker #3!", new Date(2026, 10, 30))).toBe(
      "mulberry-friday-poker-3-2026-11-30.png",
    );
  });
});

describe("deliverImage", () => {
  const blob = new Blob(["png"], { type: "image/png" });

  it("opens the share sheet on touch devices that can share files", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    const download = vi.fn();
    const result = await deliverImage(blob, "a.png", "Scores", {
      navigator: { share, canShare: () => true },
      isTouchDevice: true,
      download,
    });
    expect(result).toBe("shared");
    expect(share).toHaveBeenCalledTimes(1);
    expect(share.mock.calls[0][0].files[0].name).toBe("a.png");
    expect(download).not.toHaveBeenCalled();
  });

  it("downloads on desktop even when sharing is available", async () => {
    const share = vi.fn();
    const download = vi.fn();
    const result = await deliverImage(blob, "a.png", "Scores", {
      navigator: { share, canShare: () => true },
      isTouchDevice: false,
      download,
    });
    expect(result).toBe("downloaded");
    expect(share).not.toHaveBeenCalled();
    expect(download).toHaveBeenCalledWith(blob, "a.png");
  });

  it("does nothing more when the person cancels the share sheet", async () => {
    const download = vi.fn();
    const result = await deliverImage(blob, "a.png", "Scores", {
      navigator: {
        share: vi.fn().mockRejectedValue(new DOMException("cancel", "AbortError")),
        canShare: () => true,
      },
      isTouchDevice: true,
      download,
    });
    expect(result).toBe("cancelled");
    expect(download).not.toHaveBeenCalled();
  });

  it("falls back to a download when sharing fails or files cannot be shared", async () => {
    const download = vi.fn();
    expect(
      await deliverImage(blob, "a.png", "Scores", {
        navigator: {
          share: vi.fn().mockRejectedValue(new DOMException("no", "NotAllowedError")),
          canShare: () => true,
        },
        isTouchDevice: true,
        download,
      }),
    ).toBe("downloaded");
    expect(
      await deliverImage(blob, "a.png", "Scores", {
        navigator: { share: vi.fn(), canShare: () => false },
        isTouchDevice: true,
        download,
      }),
    ).toBe("downloaded");
    expect(download).toHaveBeenCalledTimes(2);
  });
});
