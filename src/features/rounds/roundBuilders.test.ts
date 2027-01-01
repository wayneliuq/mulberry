import {
  RoundBuildError,
  buildBasketballManualRound,
  buildBasketballRound,
  buildDixitRound,
  buildFightTheLandlordRound,
  buildFtlSeeBottomCardRound,
  buildManualModeRound,
  buildTexasHoldemRound,
  buildWerewolvesRound,
  type RoundPayload,
} from "./roundBuilders";

const players = [
  { playerId: 1, displayName: "Ann", joinOrder: 1 },
  { playerId: 2, displayName: "Ben", joinOrder: 2 },
  { playerId: 3, displayName: "Cal", joinOrder: 3 },
  { playerId: 4, displayName: "Dee", joinOrder: 4 },
];
const noGhosts = new Set<number>();

function total(payload: RoundPayload) {
  return Math.round(
    payload.entries.reduce((sum, entry) => sum + entry.pointDelta, 0) * 100,
  ) / 100;
}

describe("round builders", () => {
  it("texas hold'em auto-splits zero inputs to balance the round", () => {
    const payload = buildTexasHoldemRound({
      players,
      inputs: { 1: "30", 2: "-10" },
      ghostPlayerIds: noGhosts,
    });
    expect(payload.metadata).toEqual({ mode: "texas-holdem" });
    expect(total(payload)).toBe(0);
    expect(payload.entries.find((e) => e.playerId === 3)?.pointDelta).toBe(-10);
    expect(payload.summaryText).toContain("Ann +30");
  });

  it("manual rounds without an auto slot must already balance", () => {
    expect(() =>
      buildManualModeRound({
        mode: "werewolves",
        players: players.slice(0, 2),
        inputs: { 1: 5, 2: -3 },
        ghostPlayerIds: noGhosts,
      }),
    ).toThrow(RoundBuildError);
  });

  it("ghosts are forced to zero in manual rounds", () => {
    const payload = buildManualModeRound({
      mode: "dixit",
      players,
      inputs: { 1: 6, 4: 9 },
      ghostPlayerIds: new Set([4]),
    });
    expect(payload.metadata).toEqual({ mode: "dixit", manualInput: true });
    expect(payload.entries.find((e) => e.playerId === 4)?.pointDelta).toBe(0);
    expect(total(payload)).toBe(0);
  });

  it("dixit converts raw scores into a zero-sum round", () => {
    const payload = buildDixitRound({
      players,
      inputs: { 1: 3, 2: 0, 3: 5, 4: 2 },
      ghostPlayerIds: noGhosts,
    });
    expect(payload.metadata.mode).toBe("dixit");
    expect(total(payload)).toBe(0);
  });

  it("fight the landlord needs a landlord pick and records it", () => {
    expect(() =>
      buildFightTheLandlordRound({
        players: players.slice(0, 3),
        ghostPlayerIds: noGhosts,
        pointBasis: 1,
        outcome: "won",
        numBombs: 0,
        gameMultiplier: 1,
        selections: {},
      }),
    ).toThrow(RoundBuildError);

    const payload = buildFightTheLandlordRound({
      players: players.slice(0, 3),
      ghostPlayerIds: noGhosts,
      pointBasis: 1,
      outcome: "won",
      numBombs: 1,
      gameMultiplier: 1,
      selections: { 1: 2 },
    });
    expect(payload.metadata).toMatchObject({
      mode: "fight-the-landlord",
      outcome: "won",
      landlordSideSelections: [1, 1],
      numBombs: 1,
    });
    expect(total(payload)).toBe(0);
  });

  it("fight the landlord records the one caller, who must be on the landlord side", () => {
    const build = (landlordCallerId?: number | null, ghosts = noGhosts) =>
      buildFightTheLandlordRound({
        players,
        ghostPlayerIds: ghosts,
        pointBasis: 1,
        outcome: "won",
        numBombs: 0,
        gameMultiplier: 1,
        selections: { 1: 1, 2: 1 },
        landlordCallerId,
      });
    expect(build(2).metadata.landlordCallerId).toBe(2);
    expect(build(2).entries).toEqual(build().entries);
    expect(build().metadata).not.toHaveProperty("landlordCallerId");
    expect(() => build(null)).toThrow(/called Landlord/);
    expect(() => build(3)).toThrow(/called Landlord/);
    // A ghost scores nothing but can still be the one who called.
    expect(build(2, new Set([2])).metadata).toMatchObject({
      landlordSideSelections: [1],
      landlordCallerId: 2,
    });
  });

  it("see bottom card charges the user and pays the rest", () => {
    const payload = buildFtlSeeBottomCardRound({
      players: players.slice(0, 3),
      ghostPlayerIds: noGhosts,
      userPlayerId: 2,
    });
    expect(payload.entries.find((e) => e.playerId === 2)?.pointDelta).toBeLessThan(0);
    expect(payload.summaryText.startsWith("See Bottom Card: ")).toBe(true);
    expect(total(payload)).toBe(0);
  });

  it("werewolves defaults unassigned players to villagers", () => {
    const payload = buildWerewolvesRound({
      players,
      ghostPlayerIds: noGhosts,
      pointBasis: 1,
      playerTeams: { 1: "werewolf" },
      survivedIds: [1],
      winningTeamIds: ["werewolf"],
    });
    expect(payload.metadata).toEqual({ mode: "werewolves", winningTeamIds: ["werewolf"] });
    expect(payload.entries.find((e) => e.playerId === 1)!.pointDelta).toBeGreaterThan(0);
  });

  it("basketball needs both sides of the matchup", () => {
    expect(() =>
      buildBasketballRound({
        players,
        teamByPlayerId: { 1: "A", 2: "A" },
        matchup: { home: "A", away: "B" },
        scoreTeamA: 21,
        scoreTeamB: 15,
        seasonHistory: [],
        ghostPlayerIds: noGhosts,
        scoringSystem: "1/2",
      }),
    ).toThrow(RoundBuildError);
  });

  it("scored basketball balances players against the house line", () => {
    const payload = buildBasketballRound({
      players,
      teamByPlayerId: { 1: "A", 2: "A", 3: "B", 4: "B" },
      matchup: { home: "A", away: "B" },
      scoreTeamA: 21,
      scoreTeamB: 15,
      seasonHistory: [],
      ghostPlayerIds: noGhosts,
      scoringSystem: "1/2",
    });
    expect(payload.metadata).toMatchObject({
      mode: "basketball",
      teamAPlayerIds: [1, 2],
      teamBPlayerIds: [3, 4],
      scoreTeamA: 21,
      scoreTeamB: 15,
    });
    const house = payload.metadata.basketballHousePointDelta as number;
    const exactSum = payload.entries.reduce((sum, e) => sum + e.pointDelta, 0);
    expect(exactSum + house).toBeCloseTo(0, 9);
    expect(payload.summaryText).toContain("House ");
  });

  it("manual basketball rounds only include the two playing teams", () => {
    const payload = buildBasketballManualRound({
      players,
      teamByPlayerId: { 1: "A", 2: "B", 3: "C", 4: "none" },
      matchup: { home: "A", away: "B" },
      inputs: { 1: 4, 2: 0 },
      ghostPlayerIds: noGhosts,
    });
    expect(payload.entries.map((e) => e.playerId).sort()).toEqual([1, 2]);
    expect(total(payload)).toBe(0);
  });
});
