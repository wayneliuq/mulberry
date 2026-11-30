import { describe, expect, it } from "vitest";
import { addGhostPlayersToGame, nextGhostNames } from "./ghostPlayers";

describe("nextGhostNames", () => {
  it("starts at Ghost 1 when no ghosts exist", () => {
    expect(nextGhostNames(["Ann", "Ben"], 2)).toEqual(["Ghost 1", "Ghost 2"]);
  });

  it("numbers after the highest existing ghost, ignoring case and gaps", () => {
    expect(nextGhostNames(["ghost 2", "Ghost 7", "Ann"], 1)).toEqual(["Ghost 8"]);
  });

  it("skips a name a real player already holds", () => {
    expect(nextGhostNames(["Ghost 1", "Ghost 2 "], 1)).toEqual(["Ghost 3"]);
    expect(nextGhostNames(["Ghostly"], 1)).toEqual(["Ghost 1"]);
  });
});

describe("addGhostPlayersToGame", () => {
  it("creates, flags, then adds every ghost to the game", async () => {
    const calls: Array<[string, Record<string, unknown>]> = [];
    let nextId = 100;
    const write = async <T,>(action: string, payload: Record<string, unknown>) => {
      calls.push([action, payload]);
      if (action === "create_player") {
        return { player: { id: nextId++, display_name: payload.displayName } } as T;
      }
      return {} as T;
    };

    const created = await addGhostPlayersToGame({
      write,
      gameId: "g1",
      count: 2,
      existingPlayerNames: ["Ghost 4"],
    });

    expect(created).toEqual([
      { id: 100, displayName: "Ghost 5" },
      { id: 101, displayName: "Ghost 6" },
    ]);
    expect(calls.map(([action]) => action)).toEqual([
      "create_player",
      "toggle_player_score_neutral_hidden",
      "create_player",
      "toggle_player_score_neutral_hidden",
      "add_players_to_game",
    ]);
    expect(calls[1][1]).toEqual({ playerId: 100, isScoreNeutralHidden: true });
    expect(calls[4][1]).toEqual({ gameId: "g1", playerIds: [100, 101] });
  });

  it("rejects a bad count before writing anything", async () => {
    const write = async () => {
      throw new Error("should not write");
    };
    await expect(
      addGhostPlayersToGame({ write, gameId: "g1", count: 0, existingPlayerNames: [] }),
    ).rejects.toThrow(/between 1 and/);
  });
});
