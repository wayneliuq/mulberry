import {
  CliError,
  commandMayWrite,
  hoistGlobalFlags,
  parseArgs,
  parseMatchup,
  parsePointAssignments,
  parseRepeatedRefs,
  parseScore,
  resolveGame,
  resolvePlayer,
  tokenize,
} from "./parse.ts";

describe("tokenize", () => {
  it("splits on whitespace and keeps quoted words together", () => {
    expect(tokenize(`player add "Mary Jane" --family 'Lee Family'`)).toEqual([
      "player",
      "add",
      "Mary Jane",
      "--family",
      "Lee Family",
    ]);
  });

  it("keeps a quoted name attached to its points", () => {
    expect(tokenize(`round add "Mary Jane"=+3 Bob=0`)).toEqual([
      "round",
      "add",
      "Mary Jane=+3",
      "Bob=0",
    ]);
  });

  it("rejects an unclosed quote", () => {
    expect(() => tokenize(`player add "Mary`)).toThrow(CliError);
  });
});

describe("parseArgs", () => {
  it("separates flags, boolean flags and positionals", () => {
    const args = parseArgs(["Alice=+3", "--landlord", "Bob*2", "--won", "-g", "last", "--mult=2"]);
    expect(args.positionals).toEqual(["Alice=+3"]);
    expect(args.flags.get("landlord")).toBe("Bob*2");
    expect(args.flags.get("won")).toBe(true);
    expect(args.flags.get("game")).toBe("last");
    expect(args.flags.get("mult")).toBe("2");
  });

  it("treats negative point values as positionals", () => {
    expect(parseArgs(["Bob=-5"]).positionals).toEqual(["Bob=-5"]);
  });

  it("requires a value for value flags", () => {
    expect(() => parseArgs(["--score"])).toThrow(/needs a value/);
  });
});

describe("value parsers", () => {
  it("parses point assignments, splitting on the last =", () => {
    expect(parsePointAssignments(["Alice=+10", "Bob=-2.5", "A=B=0"])).toEqual([
      { ref: "Alice", value: 10 },
      { ref: "Bob", value: -2.5 },
      { ref: "A=B", value: 0 },
    ]);
    expect(() => parsePointAssignments(["Alice"])).toThrow(CliError);
    expect(() => parsePointAssignments(["Alice=abc"])).toThrow(CliError);
  });

  it("parses scores and matchups", () => {
    expect(parseScore("21-15")).toEqual([21, 15]);
    expect(parseScore("7:11")).toEqual([7, 11]);
    expect(() => parseScore("21")).toThrow(CliError);
    expect(parseMatchup("a-c")).toEqual(["A", "C"]);
    expect(parseMatchup("BvD")).toEqual(["B", "D"]);
    expect(() => parseMatchup("A-Z")).toThrow(CliError);
  });

  it("counts repeated landlord picks", () => {
    expect(parseRepeatedRefs("Alice,Alice,Bob")).toEqual([
      { ref: "Alice", count: 2 },
      { ref: "Bob", count: 1 },
    ]);
    expect(parseRepeatedRefs("Alice*3")).toEqual([{ ref: "Alice", count: 3 }]);
  });
});

describe("resolvePlayer", () => {
  const players = [
    { id: 1, displayName: "Alice" },
    { id: 2, displayName: "Alicia" },
    { id: 3, displayName: "Bob" },
    { id: 12, displayName: "Carol" },
  ];

  it("matches exact names case-insensitively before prefixes", () => {
    expect(resolvePlayer("alice", players).id).toBe(1);
  });

  it("matches ids and unique prefixes", () => {
    expect(resolvePlayer("#12", players).id).toBe(12);
    expect(resolvePlayer("3", players).id).toBe(3);
    expect(resolvePlayer("car", players).id).toBe(12);
  });

  it("reports ambiguous and missing refs", () => {
    expect(() => resolvePlayer("ali", players)).toThrow(/several/);
    expect(() => resolvePlayer("zed", players)).toThrow(/No players match/);
  });
});

describe("resolveGame", () => {
  const games = [
    { id: "aaaa1111-0000-0000-0000-000000000000", displayName: "Friday hoops", updatedAt: "2026-11-01T00:00:00Z" },
    { id: "bbbb2222-0000-0000-0000-000000000000", displayName: "Poker night", updatedAt: "2026-11-20T00:00:00Z" },
  ];

  it("resolves last, short ids and names", () => {
    expect(resolveGame("last", games).displayName).toBe("Poker night");
    expect(resolveGame("aaaa1111", games).displayName).toBe("Friday hoops");
    expect(resolveGame("poker", games).displayName).toBe("Poker night");
  });

  it("rejects unknown games", () => {
    expect(() => resolveGame("chess", games)).toThrow(/No game/);
  });
});

describe("hoistGlobalFlags", () => {
  it("moves leading global flags after the command", () => {
    expect(hoistGlobalFlags(["--json", "-g", "last", "round", "list"])).toEqual([
      "round",
      "list",
      "--json",
      "-g",
      "last",
    ]);
    expect(hoistGlobalFlags(["--dry-run", "round", "add", "A=1"])).toEqual(["round", "add", "A=1", "--dry-run"]);
  });

  it("leaves commands that start with the command word alone", () => {
    expect(hoistGlobalFlags(["games", "--json"])).toEqual(["games", "--json"]);
    expect(hoistGlobalFlags([])).toEqual([]);
  });
});

describe("commandMayWrite", () => {
  it("flags write commands", () => {
    expect(commandMayWrite(["round", "add", "--won"])).toBe(true);
    expect(commandMayWrite(["game", "lock", "Alice"])).toBe(true);
    expect(commandMayWrite(["teams", "pick"])).toBe(true);
    expect(commandMayWrite(["season", "rollover", "--yes"])).toBe(true);
    expect(commandMayWrite(["shell"])).toBe(true);
  });

  it("leaves reads and dry runs alone", () => {
    expect(commandMayWrite(["games"])).toBe(false);
    expect(commandMayWrite(["game", "show"])).toBe(false);
    expect(commandMayWrite(["round", "list"])).toBe(false);
    expect(commandMayWrite(["season"])).toBe(false);
    expect(commandMayWrite(["round", "add", "--dry-run"])).toBe(false);
    expect(commandMayWrite(["round", "add", "-n"])).toBe(false);
  });
});
