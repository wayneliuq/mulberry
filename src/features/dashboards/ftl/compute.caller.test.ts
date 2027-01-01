import { describe, expect, it } from "vitest";
import { buildFtlDashboardMetrics } from "./compute";
import type { FtlDashboardData } from "./types";

const GHOST_ID = 64;

/** Each round: [caller (undefined = not recorded), landlord side, outcome]. */
function build(
  rounds: Array<[number | undefined, number[], "won" | "lost"]>,
): FtlDashboardData {
  return {
    players: [
      { id: 1, displayName: "Ann", familyId: null },
      { id: 2, displayName: "Ben", familyId: null },
      { id: 3, displayName: "Cal", familyId: null },
    ],
    rounds: rounds.map(([landlordCallerId, landlordSideSelections, outcome], i) => ({
      roundId: `r-${i}`,
      gameId: "g",
      createdAt: "2027-02-01T12:00:00.000Z",
      landlordSideSelections,
      numBombs: 0,
      gameMultiplier: 1,
      outcome,
      landlordCallerId,
    })),
    roundEntries: rounds.flatMap((_, i) =>
      [1, 2, 3].map((playerId) => ({ roundId: `r-${i}`, playerId, pointDelta: 0 })),
    ),
    ghostPlayerIds: [GHOST_ID],
  };
}

function rows(data: FtlDashboardData, id: string) {
  const section = buildFtlDashboardMetrics(data).sections.find((s) => s.id === id);
  return section!.rows.map((r) => [r.label, r.valueLabel, r.details]);
}

describe("landlord caller stats", () => {
  const data = build([
    [1, [1, 1, 2], "won"],
    [1, [1], "lost"],
    [2, [1, 2], "won"],
    [GHOST_ID, [3], "lost"],
    [undefined, [3], "won"],
  ]);

  it("credits a win only to the caller, not to friends", () => {
    expect(rows(data, "landlordCallerWinRate")).toEqual([
      ["Ben", "100%", "1W / 0L in 1 rounds as Landlord"],
      ["Ann", "50%", "1W / 1L in 2 rounds as Landlord"],
    ]);
  });

  it("rates calls over rounds played that recorded a caller", () => {
    expect(rows(data, "landlordCallRate")).toEqual([
      ["Ann", "50%", "Landlord in 2 of 4 rounds · Landlord Friend in 1"],
      ["Ben", "25%", "Landlord in 1 of 4 rounds · Landlord Friend in 1"],
      ["Cal", "0%", "Landlord in 0 of 4 rounds · Landlord Friend in 1"],
    ]);
  });
});
