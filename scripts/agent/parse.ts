/**
 * Pure parsing helpers for the agent CLI. No I/O, so they are unit-tested in
 * `parse.test.ts` without a network or credentials.
 */

export class CliError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CliError";
  }
}

/** Shell-style split: whitespace separated, single/double quotes group words. */
export function tokenize(line: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let hasToken = false;

  for (const char of line) {
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      hasToken = true;
      continue;
    }
    if (/\s/.test(char)) {
      if (hasToken) {
        tokens.push(current);
        current = "";
        hasToken = false;
      }
      continue;
    }
    current += char;
    hasToken = true;
  }

  if (quote) {
    throw new CliError(`Unclosed ${quote} quote.`);
  }
  if (hasToken) {
    tokens.push(current);
  }
  return tokens;
}

export type ParsedArgs = {
  positionals: string[];
  flags: Map<string, string | true>;
};

/** Flags that never take a value. Everything else consumes the next token. */
export const BOOLEAN_FLAGS = new Set([
  "json",
  "dry-run",
  "yes",
  "manual",
  "won",
  "lost",
  "ghosts",
  "open",
  "settled",
  "all",
  "create",
  "help",
  "force",
]);

const SHORT_FLAGS: Record<string, string> = {
  g: "game",
  n: "dry-run",
  h: "help",
};

/**
 * Global flags may precede the command (`--json games`, `-g last round list`).
 * Move any such leading flags after the command words so the normal
 * command/subcommand dispatch sees the command first.
 */
export function hoistGlobalFlags(tokens: string[]): string[] {
  const leading: string[] = [];
  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    if (token === "--json" || token === "--dry-run" || token === "-n" || token.startsWith("--game=")) {
      leading.push(token);
      i += 1;
    } else if ((token === "-g" || token === "--game") && i + 1 < tokens.length) {
      leading.push(token, tokens[i + 1]!);
      i += 2;
    } else {
      break;
    }
  }
  return leading.length ? [...tokens.slice(i), ...leading] : tokens;
}

/** Subcommands that write, per command (see `run` in mulberry.ts). */
const WRITE_SUBCOMMANDS: Record<string, ReadonlySet<string>> = {
  player: new Set(["add", "rename", "family", "ghost", "delete"]),
  game: new Set(["new", "set", "add", "ghost", "lock", "unlock", "only", "remove", "settle", "unsettle", "delete"]),
  teams: new Set(["pick"]),
  lineups: new Set(["pick"]),
  round: new Set(["add", "delete"]),
  season: new Set(["rollover"]),
};

/**
 * Whether a command line (after hoistGlobalFlags) is about to write, so the
 * CLI can boot the write function while it does its reads. `shell` may write.
 * A dry run never writes.
 */
export function commandMayWrite(tokens: string[]): boolean {
  if (tokens.includes("--dry-run") || tokens.includes("-n")) return false;
  const [command, subcommand] = tokens;
  if (command === "shell" || command === "repl") return true;
  if (!command || !subcommand) return false;
  return WRITE_SUBCOMMANDS[command]?.has(subcommand) ?? false;
}

export function parseArgs(tokens: string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string | true>();

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]!;
    let name: string | null = null;
    let inlineValue: string | null = null;

    if (token.startsWith("--") && token.length > 2) {
      const body = token.slice(2);
      const eq = body.indexOf("=");
      if (eq >= 0) {
        name = body.slice(0, eq);
        inlineValue = body.slice(eq + 1);
      } else {
        name = body;
      }
    } else if (/^-[a-zA-Z]$/.test(token)) {
      name = SHORT_FLAGS[token[1]!] ?? null;
      if (!name) {
        throw new CliError(`Unknown flag ${token}.`);
      }
    }

    if (name === null) {
      positionals.push(token);
      continue;
    }

    if (inlineValue !== null) {
      flags.set(name, inlineValue);
    } else if (BOOLEAN_FLAGS.has(name)) {
      flags.set(name, true);
    } else {
      const next = tokens[i + 1];
      if (next === undefined) {
        throw new CliError(`--${name} needs a value.`);
      }
      flags.set(name, next);
      i += 1;
    }
  }

  return { positionals, flags };
}

export function flagString(args: ParsedArgs, name: string): string | undefined {
  const value = args.flags.get(name);
  if (value === undefined) return undefined;
  if (value === true) {
    throw new CliError(`--${name} needs a value.`);
  }
  return value;
}

export function flagBool(args: ParsedArgs, name: string): boolean {
  return args.flags.get(name) !== undefined;
}

export function flagInt(
  args: ParsedArgs,
  name: string,
  { min }: { min?: number } = {},
): number | undefined {
  const raw = flagString(args, name);
  if (raw === undefined) return undefined;
  const value = Number(raw);
  if (!Number.isInteger(value) || (min !== undefined && value < min)) {
    throw new CliError(
      `--${name} must be an integer${min !== undefined ? ` >= ${min}` : ""}.`,
    );
  }
  return value;
}

/** "A, B,C" -> ["A", "B", "C"] */
export function splitList(raw: string): string[] {
  return raw
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export type PointAssignment = { ref: string; value: number };

/**
 * `Alice=+10 "Mary Jane"=-3.5 Bob=0` -> [{ref, value}]. Splits on the last
 * `=` so a name may contain one.
 */
export function parsePointAssignments(tokens: string[]): PointAssignment[] {
  return tokens.map((token) => {
    const eq = token.lastIndexOf("=");
    if (eq <= 0 || eq === token.length - 1) {
      throw new CliError(
        `Expected player=points, got "${token}" (e.g. Alice=+10 or Bob=0).`,
      );
    }
    const ref = token.slice(0, eq).trim();
    const value = Number(token.slice(eq + 1));
    if (!Number.isFinite(value)) {
      throw new CliError(`"${token}" has a non-numeric point value.`);
    }
    return { ref, value };
  });
}

/** "21-15" or "21:15" -> [21, 15] */
export function parseScore(raw: string): [number, number] {
  const match = /^\s*(\d+)\s*[-:]\s*(\d+)\s*$/.exec(raw);
  if (!match) {
    throw new CliError(`--score must look like 21-15, got "${raw}".`);
  }
  return [Number(match[1]), Number(match[2])];
}

/** "A-C" / "a:c" / "AvC" -> ["A", "C"] */
export function parseMatchup(raw: string): [string, string] {
  const match = /^\s*([a-fA-F])\s*(?:-|:|v|vs)\s*([a-fA-F])\s*$/.exec(raw);
  if (!match) {
    throw new CliError(`--match must look like A-B, got "${raw}".`);
  }
  return [match[1]!.toUpperCase(), match[2]!.toUpperCase()];
}

/**
 * Landlord-side picks: "Alice,Alice,Bob" or "Alice*2,Bob" -> counts per ref,
 * in first-seen order.
 */
export function parseRepeatedRefs(raw: string): Array<{ ref: string; count: number }> {
  const counts = new Map<string, number>();
  for (const part of splitList(raw)) {
    const match = /^(.*?)\s*[*x×]\s*(\d+)$/.exec(part);
    const ref = (match ? match[1]! : part).trim();
    const count = match ? Number(match[2]) : 1;
    if (!ref || count < 1) {
      throw new CliError(`Bad landlord pick "${part}".`);
    }
    counts.set(ref, (counts.get(ref) ?? 0) + count);
  }
  return [...counts].map(([ref, count]) => ({ ref, count }));
}

export type NamedPlayer = { id: number; displayName: string };

function describe(players: NamedPlayer[]) {
  return players.map((p) => `${p.displayName}(#${p.id})`).join(", ");
}

/**
 * Resolve a player reference: exact name (case-insensitive), then `#12` / `12`
 * id, then unique name prefix. Throws with the candidates when ambiguous.
 */
export function resolvePlayer<T extends NamedPlayer>(
  ref: string,
  players: T[],
  scope = "players",
): T {
  const needle = ref.trim().toLowerCase();
  const exact = players.filter((p) => p.displayName.toLowerCase() === needle);
  if (exact.length === 1) return exact[0]!;
  if (exact.length > 1) {
    throw new CliError(
      `"${ref}" matches several ${scope}: ${describe(exact)}. Use #id.`,
    );
  }

  const idMatch = /^#?(\d+)$/.exec(needle);
  if (idMatch) {
    const byId = players.find((p) => p.id === Number(idMatch[1]));
    if (byId) return byId;
  }

  const prefix = players.filter((p) =>
    p.displayName.toLowerCase().startsWith(needle),
  );
  if (prefix.length === 1) return prefix[0]!;
  if (prefix.length > 1) {
    throw new CliError(
      `"${ref}" matches several ${scope}: ${describe(prefix)}. Be more specific or use #id.`,
    );
  }
  throw new CliError(`No ${scope} match "${ref}".`);
}

export type NamedGame = {
  id: string;
  displayName: string;
  updatedAt: string;
};

/**
 * Resolve a game reference: `last` (most recently updated), full id, unique id
 * prefix (the 8-char short id the CLI prints), or exact/unique-prefix name.
 */
export function resolveGame<T extends NamedGame>(ref: string, games: T[]): T {
  const needle = ref.trim().toLowerCase();
  if (games.length === 0) {
    throw new CliError("There are no games yet.");
  }
  if (needle === "last" || needle === "latest") {
    return [...games].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]!;
  }

  const byId = games.filter((g) => g.id.toLowerCase().startsWith(needle));
  if (byId.length === 1) return byId[0]!;

  const exact = games.filter((g) => g.displayName.toLowerCase() === needle);
  if (exact.length === 1) return exact[0]!;

  const prefix = games.filter((g) =>
    g.displayName.toLowerCase().startsWith(needle),
  );
  if (prefix.length === 1) return prefix[0]!;

  const candidates = [...byId, ...exact, ...prefix];
  if (candidates.length > 1) {
    throw new CliError(
      `"${ref}" matches several games: ${[...new Set(candidates)]
        .slice(0, 6)
        .map((g) => `${shortId(g.id)} "${g.displayName}"`)
        .join(", ")}. Use the id.`,
    );
  }
  throw new CliError(`No game matches "${ref}".`);
}

export function shortId(id: string): string {
  return id.slice(0, 8);
}

export function signedPoints(value: number): string {
  const rounded = Math.round(value * 100) / 100;
  return `${rounded > 0 ? "+" : ""}${rounded}`;
}
