/**
 * Mulberry agent CLI: a compact text interface to everything the web UI can
 * do, for AI agents (and humans) who should not have to drive the GUI.
 *
 *   npm run agent -- help
 *   npm run agent -- games
 *   npm run agent -- round add -g last Alice=+10 Bob=0
 *   npm run agent -- shell < commands.txt
 *
 * Auth is the website's own: reads go to Supabase with the public anon key,
 * writes go to the `admin-write` edge function with the admin password. The
 * CLI imports the app's API layer (`src/lib/api`) and the shared round
 * builders (`src/features/rounds/roundBuilders.ts`), so it sends exactly the
 * payloads the UI sends. Full reference: docs/agent-cli.md.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import {
  CliError,
  commandMayWrite,
  flagBool,
  flagInt,
  flagString,
  hoistGlobalFlags,
  parseArgs,
  parseMatchup,
  parsePointAssignments,
  parseRepeatedRefs,
  parseScore,
  resolveGame,
  resolvePlayer,
  shortId,
  signedPoints,
  splitList,
  tokenize,
  type ParsedArgs,
} from "./parse.ts";
import { DEFAULT_SUPABASE_URL, discoverAnonKey } from "./publicConfig.ts";

// ---------------------------------------------------------------------------
// Environment. Must run before the API layer is imported: the Supabase client
// is created (and validates its env) at module load.
// ---------------------------------------------------------------------------

function loadDotEnv() {
  for (const name of [".env.local", ".env"]) {
    const path = resolve(process.cwd(), name);
    if (!existsSync(path)) continue;
    for (const rawLine of readFileSync(path, "utf8").split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const eq = line.indexOf("=");
      if (eq <= 0) continue;
      const key = line.slice(0, eq).trim().replace(/^export\s+/, "");
      let value = line.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      // Real environment wins over files.
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  }
}

loadDotEnv();

// Node's built-in fetch (used by supabase-js and the anon-key lookup) ignores
// HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set at process start (Node >=
// 22.21 / 24.5). Behind a proxy (corporate networks, Claude cloud sandboxes)
// every request would fail with "fetch failed", so re-run once with it set.
const proxyEnv = ["HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy"].some((k) => process.env[k]);
if (proxyEnv && !process.env.NODE_USE_ENV_PROXY) {
  const { spawnSync } = await import("node:child_process");
  const child = spawnSync(process.execPath, [...process.execArgv, ...process.argv.slice(1)], {
    stdio: "inherit",
    env: {
      ...process.env,
      NODE_USE_ENV_PROXY: "1",
      // Silence the one-line "EnvHttpProxyAgent is experimental" warning.
      NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --disable-warning=UNDICI-EHPA`.trim(),
    },
  });
  process.exit(child.status ?? 1);
}

// `help` needs no network: don't make it depend on reaching the live site.
const firstArg = hoistGlobalFlags(process.argv.slice(2))[0];
const helpOnly = firstArg === undefined || ["help", "--help", "-h"].includes(firstArg);
if (helpOnly) process.env.VITE_SUPABASE_ANON_KEY ||= "unused-for-help";

for (const [from, to] of [
  ["MULBERRY_SUPABASE_URL", "VITE_SUPABASE_URL"],
  ["MULBERRY_SUPABASE_ANON_KEY", "VITE_SUPABASE_ANON_KEY"],
] as const) {
  if (!process.env[to] && process.env[from]) process.env[to] = process.env[from];
}
// Built-in defaults for the public values (see publicConfig.ts); env wins.
process.env.VITE_SUPABASE_URL ||= DEFAULT_SUPABASE_URL;
if (!process.env.VITE_SUPABASE_ANON_KEY) {
  try {
    process.env.VITE_SUPABASE_ANON_KEY = await discoverAnonKey();
  } catch (error) {
    console.error(
      `error: could not read the Supabase anon key from the live site (${error instanceof Error ? error.message : String(error)}). ` +
        "Set VITE_SUPABASE_ANON_KEY (Supabase dashboard > Project Settings > API) in env or .env.",
    );
    process.exit(2);
  }
}

// Boot the write function (cold start ~1 s) while this command does its reads.
if (commandMayWrite(hoistGlobalFlags(process.argv.slice(2)))) {
  const { warmAdminWrite } = await import("../../src/lib/api/warmup.ts");
  warmAdminWrite();
}

const api = await import("../../src/lib/api/read.ts");
const { tracksLandlordCallerAt } = await import("../../src/features/ftl/landlordCaller.ts");
const { FTL_LEADERBOARD_MIN_ROUNDS } = await import("../../src/lib/api/leaderboardFilter.ts");
const { hasCalendarSeasons } = await import("../../src/features/seasons/calendarSeasons.ts");
const admin = await import("../../src/lib/api/admin.ts");
const builders = await import("../../src/features/rounds/roundBuilders.ts");
const basketball = await import("../../src/features/game-types/basketball.ts");
const teamsLib = await import("../../src/features/basketball/basketballTeams.ts");
const lineupsLib = await import("../../src/features/basketball/basketballLineups.ts");
const { gameTypeOptions } = await import("../../src/features/game-types/index.ts");
const { WEREWOLF_TEAMS } = await import("../../src/features/game-types/werewolves.ts");

type GameTypeId = import("../../src/features/game-types/types.ts").GameTypeId;
type GameDetails = import("../../src/lib/api/types.ts").GameDetails;
type GamePlayerSummary = import("../../src/lib/api/types.ts").GamePlayerSummary;
type PlayerSummary = import("../../src/lib/api/types.ts").PlayerSummary;
type BasketballTeamPreset = import("../../src/lib/api/types.ts").BasketballTeamPreset;
type RoundPayload = import("../../src/features/rounds/roundBuilders.ts").RoundPayload;
type AdminWriteAction = import("../../src/lib/api/types.ts").AdminWriteAction;
type BasketballTeamChoice = import("../../src/features/basketball/basketballTeams.ts").BasketballTeamChoice;
type BasketballMatchup = import("../../src/features/basketball/basketballTeams.ts").BasketballMatchup;
const { addGhostPlayersToGame, MAX_GHOSTS_PER_ADD } = await import(
  "../../src/features/players/ghostPlayers.ts"
);

const GAME_TYPE_IDS = gameTypeOptions.map((option) => option.id) as GameTypeId[];
const GAME_TYPE_ALIASES: Record<string, GameTypeId> = {
  texas: "texas-holdem",
  holdem: "texas-holdem",
  poker: "texas-holdem",
  ftl: "fight-the-landlord",
  landlord: "fight-the-landlord",
  wolves: "werewolves",
  ww: "werewolves",
  bball: "basketball",
};

// ---------------------------------------------------------------------------
// Session state (lives for one process; `use` sets the current game in shell)
// ---------------------------------------------------------------------------

type Session = {
  json: boolean;
  currentGameId: string | null;
  verified: boolean;
};

const session: Session = {
  json: false,
  currentGameId: process.env.MULBERRY_GAME ?? null,
  verified: false,
};

// `mulberry players | head` closes stdout early: exit quietly instead of
// crashing with an unhandled EPIPE.
process.stdout.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EPIPE") process.exit(process.exitCode ?? 0);
  throw error;
});

function out(line = "") {
  process.stdout.write(`${line}\n`);
}

function emit(json: unknown, text: () => void) {
  if (session.json) {
    out(JSON.stringify(json));
  } else {
    text();
  }
}

function password(): string {
  const value = process.env.MULBERRY_ADMIN_PASSWORD?.trim();
  if (!value) {
    throw new CliError(
      "Writes need MULBERRY_ADMIN_PASSWORD (the website's admin password) in env or .env.",
    );
  }
  return value;
}

async function write<TResponse = Record<string, unknown>>(
  action: AdminWriteAction,
  payload: Record<string, unknown>,
): Promise<TResponse> {
  return admin.adminWrite<AdminWriteAction, TResponse>({
    action,
    password: password(),
    ...payload,
  });
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

async function activePlayers(): Promise<PlayerSummary[]> {
  return api.fetchPlayers();
}

function normalizeGameType(raw: string): GameTypeId {
  const key = raw.trim().toLowerCase();
  const id = (GAME_TYPE_ALIASES[key] ?? key) as GameTypeId;
  if (!GAME_TYPE_IDS.includes(id)) {
    throw new CliError(
      `Unknown game type "${raw}". Use one of: ${GAME_TYPE_IDS.join(", ")} (aliases: ${Object.keys(GAME_TYPE_ALIASES).join(", ")}).`,
    );
  }
  return id;
}

async function gameFromArgs(args: ParsedArgs): Promise<GameDetails> {
  const ref = flagString(args, "game") ?? session.currentGameId;
  if (!ref) {
    throw new CliError(
      "No game selected. Pass -g <game> (id, short id, name, or `last`), or `use <game>` in shell mode.",
    );
  }
  const isFullUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ref);
  const id = isFullUuid ? ref : resolveGame(ref, await api.fetchGames()).id;
  return api.fetchGameDetails(id);
}

function asNamed(players: GamePlayerSummary[]) {
  return players.map((p) => ({ ...p, id: p.playerId }));
}

function resolveGamePlayer(ref: string, players: GamePlayerSummary[]) {
  return resolvePlayer(ref, asNamed(players), "players in this game");
}

function assertOpen(game: GameDetails) {
  if (game.status === "settled") {
    throw new CliError(
      `Game ${shortId(game.id)} is settled. Run \`game unsettle\` first to change it.`,
    );
  }
}

async function ghostIds(): Promise<Set<number>> {
  return new Set(
    (await activePlayers())
      .filter((player) => player.isScoreNeutralHidden)
      .map((player) => player.id),
  );
}

function money(cents: number) {
  const sign = cents < 0 ? "-" : "";
  return `${sign}$${(Math.abs(cents) / 100).toFixed(2)}`;
}

function day(iso: string) {
  return iso.slice(0, 16).replace("T", " ");
}

// ---------------------------------------------------------------------------
// Players
// ---------------------------------------------------------------------------

async function cmdPlayers(args: ParsedArgs) {
  const players = await activePlayers();
  const showGhosts = flagBool(args, "ghosts") || flagBool(args, "all");
  const rows = players.filter((p) => showGhosts || !p.isScoreNeutralHidden);
  emit(rows, () => {
    out(`players (${rows.length})  id name [family] [ghost]`);
    for (const p of rows) {
      out(
        `  #${p.id} ${p.displayName}${p.familyId ? " [family]" : ""}${p.isScoreNeutralHidden ? " [ghost]" : ""}`,
      );
    }
  });
}

async function cmdPlayer(sub: string | undefined, args: ParsedArgs) {
  const [first, ...rest] = args.positionals;
  switch (sub) {
    case "add": {
      const name = [first, ...rest].filter(Boolean).join(" ").trim();
      if (!name) throw new CliError("Usage: player add <name> [--family F] [--ghost on]");
      const res = await write<{ player: { id: number; display_name: string } }>(
        "create_player",
        { displayName: name, familyName: flagString(args, "family") ?? null },
      );
      if (flagString(args, "ghost") === "on") {
        await write("toggle_player_score_neutral_hidden", {
          playerId: res.player.id,
          isScoreNeutralHidden: true,
        });
      }
      emit(res.player, () => out(`added player #${res.player.id} ${res.player.display_name}`));
      return;
    }
    case "rename": {
      const name = rest.join(" ").trim();
      if (!first || !name) throw new CliError("Usage: player rename <player> <new name>");
      const player = resolvePlayer(first, await activePlayers());
      await write("rename_player", { playerId: player.id, displayName: name });
      emit({ id: player.id, displayName: name }, () =>
        out(`renamed #${player.id} ${player.displayName} -> ${name}`),
      );
      return;
    }
    case "family": {
      const family = rest.join(" ").trim();
      if (!first || !family) throw new CliError("Usage: player family <player> <family name|none>");
      const player = resolvePlayer(first, await activePlayers());
      const familyName = family.toLowerCase() === "none" ? null : family;
      await write("set_player_family", { playerId: player.id, familyName });
      emit({ id: player.id, familyName }, () =>
        out(`#${player.id} ${player.displayName} family -> ${familyName ?? "none"}`),
      );
      return;
    }
    case "ghost": {
      const mode = rest[0]?.toLowerCase();
      if (!first || (mode !== "on" && mode !== "off")) {
        throw new CliError("Usage: player ghost <player> on|off");
      }
      const player = resolvePlayer(first, await activePlayers());
      await write("toggle_player_score_neutral_hidden", {
        playerId: player.id,
        isScoreNeutralHidden: mode === "on",
      });
      emit({ id: player.id, ghost: mode === "on" }, () =>
        out(`#${player.id} ${player.displayName} ghost ${mode}`),
      );
      return;
    }
    case "delete": {
      if (!first) throw new CliError("Usage: player delete <player> --yes");
      const player = resolvePlayer(first, await activePlayers());
      if (!flagBool(args, "yes")) {
        throw new CliError(`Refusing to delete #${player.id} ${player.displayName} without --yes.`);
      }
      await write("delete_player", { playerId: player.id });
      emit({ deletedPlayerId: player.id }, () =>
        out(`deleted #${player.id} ${player.displayName}`),
      );
      return;
    }
    default:
      throw new CliError("player subcommands: add, rename, family, ghost, delete");
  }
}

// ---------------------------------------------------------------------------
// Games
// ---------------------------------------------------------------------------

async function cmdGames(args: ParsedArgs) {
  let games = await api.fetchGames();
  const type = flagString(args, "type");
  if (type) {
    const id = normalizeGameType(type);
    games = games.filter((g) => g.gameTypeId === id);
  }
  if (flagBool(args, "open")) games = games.filter((g) => g.status === "open");
  if (flagBool(args, "settled")) games = games.filter((g) => g.status === "settled");
  const limit = flagInt(args, "limit", { min: 1 }) ?? 15;
  games = games.slice(0, limit);
  emit(games, () => {
    out(`games (newest activity first)  id type status rounds players name`);
    for (const g of games) {
      out(
        `  ${shortId(g.id)} ${g.gameTypeId} ${g.status} r${g.roundCount} p${g.playerCount} "${g.displayName}" ${day(g.updatedAt)}`,
      );
    }
  });
}

function printGame(game: GameDetails, roundLimit: number) {
  const totals = [...game.players].sort((a, b) => b.total - a.total);
  out(
    `game ${shortId(game.id)} "${game.displayName}" ${game.gameTypeId} ${game.status} · basis ${game.pointBasis} · ${money(game.moneyPerPointCents)}/pt · ${game.rounds.length} rounds`,
  );
  out(`id ${game.id}`);
  out(`players (#id name total) — unlocked players play the next round:`);
  for (const p of totals) {
    const tags = [p.isLocked ? "locked" : "", p.isScoreNeutralHidden ? "ghost" : ""]
      .filter(Boolean)
      .join(",");
    out(`  #${p.playerId} ${p.displayName} ${signedPoints(p.total)}${tags ? ` [${tags}]` : ""}`);
  }
  if (game.gameTypeId === "basketball") {
    printLineups(game, 3);
  }
  const rounds = [...game.rounds].sort((a, b) => b.roundNumber - a.roundNumber);
  if (rounds.length > 0) {
    out(`rounds (latest ${Math.min(roundLimit, rounds.length)} of ${rounds.length}):`);
    for (const round of rounds.slice(0, roundLimit)) {
      out(`  r${round.roundNumber} ${day(round.createdAt)} ${round.summaryText}`);
    }
  }
  if (game.settlement) {
    out(`settlement ${day(game.settlement.createdAt)}:`);
    for (const t of game.settlement.transfers) {
      out(`  ${t.fromLabel} -> ${t.toLabel} ${money(t.amountCents)}`);
    }
  }
}

async function cmdGame(sub: string | undefined, args: ParsedArgs) {
  switch (sub) {
    case "new": {
      const [typeRaw, ...playerRefs] = args.positionals;
      if (!typeRaw) {
        throw new CliError(
          `Usage: game new <type> [--name N] [--basis N] [--cents N] [players...]. Types: ${GAME_TYPE_IDS.join(", ")}`,
        );
      }
      const gameTypeId = normalizeGameType(typeRaw);
      const fixedBasis = gameTypeId === "dixit" || gameTypeId === "basketball";
      // Resolve players before creating anything so a typo doesn't leave an empty game.
      const toAdd = playerRefs.length
        ? await resolveOrCreatePlayers(playerRefs, flagBool(args, "create"))
        : [];
      const res = await write<{ game: { id: string; display_name?: string } }>(
        "create_game",
        {
          gameTypeId,
          pointBasis: fixedBasis ? 1 : (flagInt(args, "basis", { min: 1 }) ?? 1),
          moneyPerPointCents: flagInt(args, "cents", { min: 0 }) ?? 0,
          displayName: flagString(args, "name")?.trim() || undefined,
        },
      );
      const gameId = res.game.id;
      if (toAdd.length) {
        await write("add_players_to_game", { gameId, playerIds: toAdd.map((p) => p.id) });
      }
      session.currentGameId = gameId;
      emit({ gameId, addedPlayerIds: toAdd.map((p) => p.id) }, () => {
        out(`created game ${shortId(gameId)} (${gameTypeId}) id ${gameId}`);
        if (toAdd.length) out(`added ${toAdd.map((p) => p.displayName).join(", ")}`);
      });
      return;
    }
    case "show":
    case undefined: {
      const game = await gameFromArgs(args);
      emit(game, () => printGame(game, flagInt(args, "rounds", { min: 0 }) ?? 10));
      return;
    }
    case "set": {
      const game = await gameFromArgs(args);
      const fixedBasis = game.gameTypeId === "dixit" || game.gameTypeId === "basketball";
      const payload = {
        gameId: game.id,
        displayName: flagString(args, "name")?.trim() || game.displayName,
        pointBasis: fixedBasis ? 1 : (flagInt(args, "basis", { min: 1 }) ?? game.pointBasis),
        moneyPerPointCents: flagInt(args, "cents", { min: 0 }) ?? game.moneyPerPointCents,
      };
      await write("update_game_settings", payload);
      emit(payload, () =>
        out(
          `updated ${shortId(game.id)}: "${payload.displayName}" basis ${payload.pointBasis} ${money(payload.moneyPerPointCents)}/pt`,
        ),
      );
      return;
    }
    case "add": {
      const game = await gameFromArgs(args);
      assertOpen(game);
      if (!args.positionals.length) throw new CliError("Usage: game add <players...> [--create]");
      const players = await resolveOrCreatePlayers(args.positionals, flagBool(args, "create"));
      const already = new Set(game.players.map((p) => p.playerId));
      const fresh = players.filter((p) => !already.has(p.id));
      if (fresh.length) {
        await write("add_players_to_game", { gameId: game.id, playerIds: fresh.map((p) => p.id) });
      }
      emit({ addedPlayerIds: fresh.map((p) => p.id) }, () =>
        out(
          fresh.length
            ? `added ${fresh.map((p) => `#${p.id} ${p.displayName}`).join(", ")}`
            : "nothing to add (already in game)",
        ),
      );
      return;
    }
    case "ghost": {
      // On-the-spot score-neutral fill-ins, same writes as the UI's "+ Ghost".
      const game = await gameFromArgs(args);
      assertOpen(game);
      const countRef = args.positionals[0] ?? "1";
      const count = Number(countRef);
      if (!/^\d+$/.test(countRef) || count < 1 || count > MAX_GHOSTS_PER_ADD) {
        throw new CliError(`Usage: game ghost [count 1-${MAX_GHOSTS_PER_ADD}]`);
      }
      const created = await addGhostPlayersToGame({
        write: (action, payload) => write(action as AdminWriteAction, payload),
        gameId: game.id,
        count,
        existingPlayerNames: (await activePlayers()).map((p) => p.displayName),
      });
      emit({ addedPlayerIds: created.map((g) => g.id), ghosts: created }, () =>
        out(`added ghost ${created.map((g) => `#${g.id} ${g.displayName}`).join(", ")}`),
      );
      return;
    }
    case "lock":
    case "unlock": {
      const game = await gameFromArgs(args);
      assertOpen(game);
      if (!args.positionals.length && !flagBool(args, "all")) {
        throw new CliError(`Usage: game ${sub} <players...>|--all`);
      }
      const targets = flagBool(args, "all")
        ? game.players
        : args.positionals.map((ref) => resolveGamePlayer(ref, game.players));
      const isLocked = sub === "lock";
      for (const p of targets) {
        if (p.isLocked === isLocked) continue;
        await write("toggle_game_player_lock", {
          gameId: game.id,
          gamePlayerId: p.gamePlayerId,
          isLocked,
        });
      }
      emit({ playerIds: targets.map((p) => p.playerId), isLocked }, () =>
        out(`${sub}ed ${targets.map((p) => p.displayName).join(", ")}`),
      );
      return;
    }
    case "only": {
      // Convenience: unlock exactly these players, lock everyone else.
      const game = await gameFromArgs(args);
      assertOpen(game);
      const keep = new Set(
        args.positionals.map((ref) => resolveGamePlayer(ref, game.players).playerId),
      );
      if (keep.size === 0) throw new CliError("Usage: game only <players...>");
      for (const p of game.players) {
        const isLocked = !keep.has(p.playerId);
        if (p.isLocked === isLocked) continue;
        await write("toggle_game_player_lock", {
          gameId: game.id,
          gamePlayerId: p.gamePlayerId,
          isLocked,
        });
      }
      emit({ unlockedPlayerIds: [...keep] }, () =>
        out(
          `playing: ${game.players.filter((p) => keep.has(p.playerId)).map((p) => p.displayName).join(", ")}`,
        ),
      );
      return;
    }
    case "remove": {
      const game = await gameFromArgs(args);
      assertOpen(game);
      if (!args.positionals.length) throw new CliError("Usage: game remove <players...>");
      const targets = args.positionals.map((ref) => resolveGamePlayer(ref, game.players));
      for (const p of targets) {
        await write("remove_game_player", { gameId: game.id, gamePlayerId: p.gamePlayerId });
      }
      emit({ removedPlayerIds: targets.map((p) => p.playerId) }, () =>
        out(`removed ${targets.map((p) => p.displayName).join(", ")}`),
      );
      return;
    }
    case "settle": {
      const game = await gameFromArgs(args);
      assertOpen(game);
      await write("calculate_settlement", { gameId: game.id });
      const settled = await api.fetchGameDetails(game.id);
      emit(settled.settlement, () => {
        out(`settled ${shortId(game.id)}`);
        for (const t of settled.settlement?.transfers ?? []) {
          out(`  ${t.fromLabel} -> ${t.toLabel} ${money(t.amountCents)}`);
        }
      });
      return;
    }
    case "unsettle": {
      const game = await gameFromArgs(args);
      await write("undo_settlement", { gameId: game.id });
      emit({ gameId: game.id }, () => out(`settlement undone for ${shortId(game.id)}; game is open`));
      return;
    }
    case "delete": {
      const game = await gameFromArgs(args);
      if (!flagBool(args, "yes")) {
        throw new CliError(
          `Refusing to delete ${shortId(game.id)} "${game.displayName}" (${game.rounds.length} rounds) without --yes.`,
        );
      }
      await write("delete_game", { gameId: game.id });
      if (session.currentGameId && game.id.startsWith(session.currentGameId)) {
        session.currentGameId = null;
      }
      emit({ deletedGameId: game.id }, () => out(`deleted game ${shortId(game.id)}`));
      return;
    }
    default:
      throw new CliError(
        "game subcommands: new, show, set, add, lock, unlock, only, remove, settle, unsettle, delete",
      );
  }
}

async function resolveOrCreatePlayers(refs: string[], create: boolean) {
  const players = await activePlayers();
  const resolved: Array<{ id: number; displayName: string }> = [];
  for (const ref of refs) {
    try {
      resolved.push(resolvePlayer(ref, players));
    } catch (error) {
      if (!create || !(error instanceof CliError) || !error.message.startsWith("No ")) {
        throw error;
      }
      const res = await write<{ player: { id: number; display_name: string } }>(
        "create_player",
        { displayName: ref.trim(), familyName: null },
      );
      const created = { id: res.player.id, displayName: res.player.display_name };
      players.push({
        ...created,
        familyId: null,
        familyName: null,
        isScoreNeutralHidden: false,
      });
      resolved.push(created);
      if (!session.json) out(`created player #${created.id} ${created.displayName}`);
    }
  }
  return resolved;
}

// ---------------------------------------------------------------------------
// Basketball: lineups and team picking
// ---------------------------------------------------------------------------

async function seasonHistory() {
  const { activeSeasonId } = await api.fetchBasketballSeasons();
  return { activeSeasonId, history: await api.fetchBasketballRoundHistory(activeSeasonId) };
}

function lineupsOf(game: GameDetails) {
  return lineupsLib.basketballLineups(game.basketballTeamPresets ?? []);
}

function describeLineup(
  game: GameDetails,
  lineup: { lineupId: string; preset: BasketballTeamPreset },
) {
  const name = new Map(game.players.map((p) => [p.playerId, p.displayName]));
  const partitions = teamsLib.basketballPresetPartitions(lineup.preset);
  const teams = partitions
    .map(
      (ids, i) =>
        `${teamsLib.ALL_BASKETBALL_TEAM_LETTERS[i]}[${ids.map((id) => name.get(id) ?? `#${id}`).join(", ")}]`,
    )
    .join(" ");
  const prob =
    lineup.preset.teamAWinProb != null && partitions.length === 2
      ? ` A wins ${Math.round(lineup.preset.teamAWinProb * 100)}%`
      : "";
  return `lineup ${lineup.lineupId}: ${teams}${prob}`;
}

function printLineups(game: GameDetails, limit: number) {
  const lineups = lineupsOf(game);
  if (!lineups.length) {
    out("lineups: none (run `teams pick`)");
    return;
  }
  const shown = lineups.slice(-limit);
  out(`lineups (latest ${shown.length} of ${lineups.length}):`);
  for (const lineup of shown) out(`  ${describeLineup(game, lineup)}`);
}

function sortedUnlocked(game: GameDetails) {
  // The game page lists unlocked players sorted by id by default
  // (`useSortedPlayers(unlockedPlayers)` with its "id" sort).
  return game.players
    .filter((p) => !p.isLocked)
    .sort((a, b) => a.playerId - b.playerId);
}

async function cmdTeams(sub: string | undefined, args: ParsedArgs) {
  const game = await gameFromArgs(args);
  if (game.gameTypeId !== "basketball") {
    throw new CliError("Team picking is for basketball games.");
  }
  if (sub === "list" || sub === undefined) {
    emit(lineupsOf(game), () => printLineups(game, flagInt(args, "limit", { min: 1 }) ?? 26));
    return;
  }
  if (sub !== "pick") throw new CliError("teams subcommands: pick, list");
  assertOpen(game);

  const teamCount = flagInt(args, "teams", { min: 2 }) ?? 2;
  if (teamCount > teamsLib.MAX_BASKETBALL_TEAM_COUNT) {
    throw new CliError(`--teams must be ${teamsLib.MIN_BASKETBALL_TEAM_COUNT}-${teamsLib.MAX_BASKETBALL_TEAM_COUNT}.`);
  }
  const roster = sortedUnlocked(game);
  if (roster.length < teamCount) {
    throw new CliError(`Unlock at least ${teamCount} players to pick ${teamCount} teams (unlocked: ${roster.length}).`);
  }
  if (roster.length > basketball.BASKETBALL_TEAM_BALANCE_MAX_PLAYERS) {
    throw new CliError(
      `Team balancing handles at most ${basketball.BASKETBALL_TEAM_BALANCE_MAX_PLAYERS} unlocked players (unlocked: ${roster.length}). Lock some first.`,
    );
  }
  const { history } = await seasonHistory();
  const balanced = basketball.balanceBasketballTeams(
    roster.map((p) => p.playerId),
    basketball.priorBasketballMatchesFromSeasonHistory(history),
    teamCount,
  );
  if (!balanced) throw new CliError("Could not balance teams for this roster.");

  await write("save_basketball_team_preset", {
    gameId: game.id,
    teamAPlayerIds: balanced.teamAPlayerIds,
    teamBPlayerIds: balanced.teamBPlayerIds,
    teams: balanced.teams,
    teamAWinProb: balanced.teamAWinProb,
  });
  const refreshed = await api.fetchGameDetails(game.id);
  const latest = lineupsOf(refreshed).at(-1);
  emit({ lineup: latest?.lineupId, ...balanced }, () => {
    if (latest) out(describeLineup(refreshed, latest));
  });
}

// ---------------------------------------------------------------------------
// Rounds
// ---------------------------------------------------------------------------

function inputsFor(
  game: GameDetails,
  assignments: Array<{ ref: string; value: number }>,
  players: GamePlayerSummary[],
) {
  const inputs: Record<number, number> = {};
  for (const { ref, value } of assignments) {
    const player = resolveGamePlayer(ref, players);
    if (player.isLocked) {
      throw new CliError(`${player.displayName} is locked in ${shortId(game.id)}; unlock them first.`);
    }
    inputs[player.playerId] = value;
  }
  return inputs;
}

function idsFromList(raw: string | undefined, players: GamePlayerSummary[]) {
  if (!raw) return [];
  return splitList(raw).map((ref) => resolveGamePlayer(ref, players).playerId);
}

async function buildRound(game: GameDetails, args: ParsedArgs): Promise<RoundPayload> {
  const unlocked = game.players.filter((p) => !p.isLocked);
  const sorted = sortedUnlocked(game);
  const ghosts = await ghostIds();
  const manual = flagBool(args, "manual");
  const assignments = parsePointAssignments(args.positionals);

  if (unlocked.length < 2) {
    throw new CliError("A round needs at least two unlocked players.");
  }

  switch (game.gameTypeId) {
    case "texas-holdem":
      return builders.buildTexasHoldemRound({
        players: unlocked,
        inputs: inputsFor(game, assignments, unlocked),
        ghostPlayerIds: ghosts,
      });

    case "dixit": {
      const inputs = inputsFor(game, assignments, unlocked);
      return manual
        ? builders.buildManualModeRound({ mode: "dixit", players: unlocked, inputs, ghostPlayerIds: ghosts })
        : builders.buildDixitRound({ players: unlocked, inputs, ghostPlayerIds: ghosts });
    }

    case "fight-the-landlord": {
      if (manual) {
        return builders.buildManualModeRound({
          mode: "fight-the-landlord",
          players: unlocked,
          inputs: inputsFor(game, assignments, unlocked),
          ghostPlayerIds: ghosts,
        });
      }
      const seeBottom = flagString(args, "see-bottom");
      if (seeBottom) {
        return builders.buildFtlSeeBottomCardRound({
          players: unlocked,
          recipientOrder: sorted,
          ghostPlayerIds: ghosts,
          userPlayerId: resolveGamePlayer(seeBottom, unlocked).playerId,
        });
      }
      const landlordRaw = flagString(args, "landlord");
      const won = flagBool(args, "won");
      const lost = flagBool(args, "lost");
      if (!landlordRaw || won === lost) {
        throw new CliError(
          "FTL round: --landlord <p[,p|p*2]> and exactly one of --won/--lost [--caller p] [--bombs N] [--mult N]; or --see-bottom <p>; or --manual p=+N ...",
        );
      }
      const selections: Record<number, number> = {};
      let firstPickId: number | null = null;
      for (const { ref, count } of parseRepeatedRefs(landlordRaw)) {
        const id = resolveGamePlayer(ref, unlocked).playerId;
        selections[id] = (selections[id] ?? 0) + count;
        firstPickId ??= id;
      }
      // As in the UI: the first landlord-side pick called unless told otherwise.
      const callerRaw = flagString(args, "caller");
      const tracksCaller = tracksLandlordCallerAt();
      if (callerRaw && !tracksCaller) {
        throw new CliError("--caller is recorded from the 2027 season on.");
      }
      return builders.buildFightTheLandlordRound({
        players: unlocked,
        ghostPlayerIds: ghosts,
        pointBasis: game.pointBasis,
        outcome: won ? "won" : "lost",
        numBombs: flagInt(args, "bombs", { min: 0 }) ?? 0,
        gameMultiplier: flagInt(args, "mult", { min: 1 }) ?? 1,
        selections,
        landlordCallerId: !tracksCaller
          ? undefined
          : callerRaw
            ? resolveGamePlayer(callerRaw, unlocked).playerId
            : firstPickId,
      });
    }

    case "werewolves": {
      if (unlocked.length < 3) throw new CliError("Werewolves needs at least three unlocked players.");
      if (manual) {
        return builders.buildManualModeRound({
          mode: "werewolves",
          players: unlocked,
          inputs: inputsFor(game, assignments, unlocked),
          ghostPlayerIds: ghosts,
        });
      }
      const winnersRaw = flagString(args, "winners");
      if (!winnersRaw) {
        throw new CliError(
          "Werewolves round: --wolves p,p [--neutral p] --survived p,p --winners werewolf|villager|neutral[,..]; or --manual p=+N ...",
        );
      }
      const winningTeamIds = splitList(winnersRaw).map((raw) => {
        const team = raw.toLowerCase().replace(/s$/, "").replace(/^wolf$/, "werewolf");
        if (!(WEREWOLF_TEAMS as readonly string[]).includes(team)) {
          throw new CliError(`Unknown team "${raw}". Teams: ${WEREWOLF_TEAMS.join(", ")}.`);
        }
        return team as (typeof WEREWOLF_TEAMS)[number];
      });
      const playerTeams: Record<number, (typeof WEREWOLF_TEAMS)[number]> = {};
      for (const id of idsFromList(flagString(args, "wolves"), unlocked)) playerTeams[id] = "werewolf";
      for (const id of idsFromList(flagString(args, "neutral"), unlocked)) playerTeams[id] = "neutral";
      return builders.buildWerewolvesRound({
        players: unlocked,
        ghostPlayerIds: ghosts,
        pointBasis: game.pointBasis,
        playerTeams,
        survivedIds: idsFromList(flagString(args, "survived"), unlocked),
        winningTeamIds,
      });
    }

    case "basketball": {
      const { teamByPlayerId, matchup, label } = basketballTeams(game, sorted, args);
      if (manual) {
        return builders.buildBasketballManualRound({
          players: sorted,
          teamByPlayerId,
          matchup,
          inputs: inputsFor(game, assignments, unlocked),
          ghostPlayerIds: ghosts,
        });
      }
      const scoreRaw = flagString(args, "score");
      if (!scoreRaw) {
        throw new CliError(
          "Basketball round: --score A-B with --a p,p --b p,p, or --lineup X [--match A-B] (default: latest lineup, A vs B). Add --system 2/3 for 2s-and-3s scoring.",
        );
      }
      const [scoreTeamA, scoreTeamB] = parseScore(scoreRaw);
      const system = flagString(args, "system") ?? "1/2";
      if (system !== "1/2" && system !== "2/3") {
        throw new CliError("--system must be 1/2 or 2/3.");
      }
      const { history } = await seasonHistory();
      const payload = builders.buildBasketballRound({
        players: sorted,
        teamByPlayerId,
        matchup,
        scoreTeamA,
        scoreTeamB,
        seasonHistory: history,
        ghostPlayerIds: ghosts,
        scoringSystem: system,
      });
      if (label && !session.json) out(label);
      return payload;
    }
  }
}

function basketballTeams(
  game: GameDetails,
  sorted: GamePlayerSummary[],
  args: ParsedArgs,
) {
  const eligible = sorted.map((p) => p.playerId);
  const teamA = flagString(args, "a");
  const teamB = flagString(args, "b");
  if (teamA || teamB) {
    if (!teamA || !teamB) throw new CliError("Pass both --a and --b.");
    const teamByPlayerId: Record<number, BasketballTeamChoice> = {};
    for (const id of eligible) teamByPlayerId[id] = "none";
    for (const id of idsFromList(teamA, sorted)) teamByPlayerId[id] = "A";
    for (const id of idsFromList(teamB, sorted)) teamByPlayerId[id] = "B";
    return { teamByPlayerId, matchup: teamsLib.DEFAULT_BASKETBALL_MATCHUP, label: null };
  }

  const lineups = lineupsOf(game);
  if (!lineups.length) {
    throw new CliError("No lineups yet: run `teams pick` or pass --a/--b.");
  }
  const lineupRef = flagString(args, "lineup");
  const lineup = lineupRef
    ? lineups.find((l) => l.lineupId.toLowerCase() === lineupRef.toLowerCase())
    : lineups.at(-1);
  if (!lineup) {
    throw new CliError(`No lineup "${lineupRef}". Lineups: ${lineups.map((l) => l.lineupId).join(", ")}.`);
  }
  const { teamCount, assignments } = lineupsLib.basketballLineupApplication(lineup.preset, eligible);
  const matchRaw = flagString(args, "match");
  const [home, away] = matchRaw ? parseMatchup(matchRaw) : ["A", "B"];
  const letters = teamsLib.basketballTeamLetters(teamCount);
  if (!letters.includes(home as never) || !letters.includes(away as never) || home === away) {
    throw new CliError(`Lineup ${lineup.lineupId} has teams ${letters.join(", ")}; --match must pick two of them.`);
  }
  return {
    teamByPlayerId: assignments,
    matchup: { home, away } as BasketballMatchup,
    label: `using lineup ${lineup.lineupId}, ${home} vs ${away}`,
  };
}

async function cmdRound(sub: string | undefined, args: ParsedArgs) {
  const game = await gameFromArgs(args);
  switch (sub) {
    case "add": {
      assertOpen(game);
      const payload = await buildRound(game, args);
      if (flagBool(args, "dry-run")) {
        emit({ dryRun: true, ...payload }, () => out(`dry run (not saved): ${payload.summaryText}`));
        return;
      }
      const res = await write<{ roundId: string; roundNumber: number }>("create_round", {
        gameId: game.id,
        gameTypeId: game.gameTypeId,
        ...payload,
      });
      emit({ ...res, ...payload }, () => out(`r${res.roundNumber} saved: ${payload.summaryText}`));
      return;
    }
    case "delete": {
      assertOpen(game);
      const ref = args.positionals[0];
      if (!ref) throw new CliError("Usage: round delete <round number|last>");
      const rounds = [...game.rounds].sort((a, b) => a.roundNumber - b.roundNumber);
      const round =
        ref === "last"
          ? rounds.at(-1)
          : rounds.find((r) => String(r.roundNumber) === ref.replace(/^r/i, "") || r.id === ref);
      if (!round) throw new CliError(`No round "${ref}" in ${shortId(game.id)}.`);
      await write("delete_round", { gameId: game.id, roundId: round.id });
      emit({ deletedRoundId: round.id }, () =>
        out(`deleted r${round.roundNumber}: ${round.summaryText}`),
      );
      return;
    }
    case "list": {
      const rounds = [...game.rounds].sort((a, b) => a.roundNumber - b.roundNumber);
      emit(rounds, () => {
        for (const r of rounds) out(`r${r.roundNumber} ${day(r.createdAt)} ${r.summaryText}`);
      });
      return;
    }
    default:
      throw new CliError("round subcommands: add, delete, list");
  }
}

// ---------------------------------------------------------------------------
// Leaderboards and seasons
// ---------------------------------------------------------------------------

async function cmdLeaderboard(args: ParsedArgs) {
  // No cross-game "all" leaderboard (the site dropped it); default basketball.
  const typeRaw = flagString(args, "type");
  const type = typeRaw ? normalizeGameType(typeRaw) : "basketball";
  let seasonId = flagInt(args, "season", { min: 1 });
  if (type === "basketball" && seasonId === undefined) {
    seasonId = (await api.fetchBasketballSeasons()).activeSeasonId;
  }
  if (hasCalendarSeasons(type) && seasonId === undefined) {
    seasonId = (await api.fetchCalendarSeasons(type)).activeSeasonId;
  }
  const seasonOption =
    seasonId === undefined
      ? {}
      : hasCalendarSeasons(type)
        ? { calendarSeasonId: seasonId }
        : { basketballSeasonId: seasonId };
  const data = await api.fetchLeaderboards(type, {
    ...seasonOption,
    // As on the site, hold'em has no minimum-rounds filter.
    applyMinRoundsFilter: type !== "texas-holdem" && !flagBool(args, "all"),
    ...(type === "fight-the-landlord" ? { minRounds: FTL_LEADERBOARD_MIN_ROUNDS } : {}),
  });
  const limit = flagInt(args, "limit", { min: 1 }) ?? 20;
  const rows = [...data.players].sort((a, b) => b.totalPoints - a.totalPoints).slice(0, limit);
  emit({ ...data, players: rows }, () => {
    out(`leaderboard ${type}${seasonId !== undefined ? ` season ${seasonId}` : ""}  name points${type === "fight-the-landlord" ? " avg/rnd" : ""} money roundsW-L gamesW-L`);
    rows.forEach((r, i) =>
      out(
        `  ${i + 1}. ${r.displayName} ${signedPoints(r.totalPoints)}${r.avgPointsPerRound === null ? "" : ` ${r.avgPointsPerRound.toFixed(2)}`} ${money(r.totalMoneyCents)} ${r.roundsWon}-${r.roundsLost} ${r.gamesWon}-${r.gamesLost}`,
      ),
    );
  });
}

async function cmdSeason(sub: string | undefined, args: ParsedArgs) {
  const typeRaw = flagString(args, "type");
  const type = typeRaw ? normalizeGameType(typeRaw) : "basketball";
  if (type !== "basketball" && !hasCalendarSeasons(type)) {
    throw new CliError("Only basketball, fight-the-landlord and texas-holdem have seasons.");
  }
  if (hasCalendarSeasons(type)) {
    if (sub === "rollover") {
      throw new CliError(
        "Fight the Landlord and Texas Hold'em seasons are calendar years and roll over on their own on Jan 1; there is nothing to roll over.",
      );
    }
    const calendar = await api.fetchCalendarSeasons(type);
    emit(calendar, () => {
      for (const s of calendar.seasons) {
        out(
          `  #${s.id} ${s.displayName} ${s.startsAt.slice(0, 10)}..${s.endsAt.slice(0, 10)}${s.id === calendar.activeSeasonId ? " [active]" : ""}`,
        );
      }
    });
    return;
  }
  if (sub === "rollover") {
    if (!flagBool(args, "yes")) {
      throw new CliError("Rolling over starts a new basketball season for everyone. Re-run with --yes.");
    }
    const res = await write<{ activeSeasonId: number }>("rollover_basketball_season", { force: true });
    emit(res, () => out(`new active basketball season id ${res.activeSeasonId}`));
    return;
  }
  const data = await api.fetchBasketballSeasons();
  emit(data, () => {
    for (const s of data.seasons) {
      out(
        `  #${s.id} ${s.displayName} ${s.startsAt.slice(0, 10)}..${s.endsAt.slice(0, 10)}${s.id === data.activeSeasonId ? " [active]" : ""}`,
      );
    }
  });
}

// ---------------------------------------------------------------------------
// Dispatch
// ---------------------------------------------------------------------------

const HELP = `mulberry agent CLI — full reference: docs/agent-cli.md
Refs: players by name, unique prefix, or #id. Games by short id, name, or \`last\`.
Global: --json (machine output)  -g/--game <game>  -n/--dry-run (rounds)
  auth                                   check MULBERRY_ADMIN_PASSWORD
  players [--ghosts]                     list players
  player add <name> [--family F] [--ghost on] | rename <p> <name> | family <p> <F|none>
  player ghost <p> on|off | delete <p> --yes
  games [--type T] [--open|--settled] [--limit N]
  game new <type> [--name N] [--basis N] [--cents N] [players...] [--create]
  game show [--rounds N] | set [--name N] [--basis N] [--cents N]
  game add <players...> [--create] | remove <players...>
  game ghost [count]   add one-time ghost fill-ins (always 0 pts)
  game lock|unlock <players...>|--all | only <players...>   (unlocked = playing)
  game settle | unsettle | delete --yes
  teams pick [--teams 2-6] | teams list  (basketball)
  round add <type args> [--dry-run] | round delete <n|last> | round list
    texas-holdem:  Alice=+20 Bob=-5 Carol=0        (0/omitted = auto-split)
    dixit:         Alice=3 Bob=0 Carol=5           (raw scores) | --manual p=+N
    ftl:           --landlord Alice[*2] --won|--lost [--caller Alice] [--bombs N] [--mult N]
                   | --see-bottom Alice | --manual p=+N ...
    werewolves:    --wolves A,B [--neutral C] --survived A,C --winners werewolf
                   | --manual p=+N ...
    basketball:    --score 21-15 [--lineup B] [--match A-C] [--system 2/3]
                   | --a P,Q --b R,S --score 21-15 | --manual p=+N (with teams)
  leaderboard [--type T] [--season N] [--all] [--limit N]
  season [--type basketball|ftl|holdem] | season rollover --yes
  use <game>                             set current game (shell mode)
  shell                                  read commands from stdin, one per line
Types: ${"texas-holdem fight-the-landlord(ftl) werewolves dixit basketball"}`;

async function run(rawTokens: string[]): Promise<void> {
  const tokens = hoistGlobalFlags(rawTokens);
  const [command, maybeSub, ...restTokens] = tokens;
  const hasSub = ["player", "game", "round", "teams", "season"].includes(command ?? "");
  const sub = hasSub && maybeSub && !maybeSub.startsWith("-") ? maybeSub : undefined;
  const argTokens = hasSub
    ? sub
      ? restTokens
      : tokens.slice(1)
    : tokens.slice(1);
  const args = parseArgs(argTokens);
  const prevJson = session.json;
  if (flagBool(args, "json")) session.json = true;

  try {
    switch (command) {
      case undefined:
      case "help":
      case "--help":
      case "-h":
        out(HELP);
        return;
      case "auth":
        await admin.verifyAdminPassword(password());
        session.verified = true;
        emit({ ok: true }, () => out("ok: admin password accepted"));
        return;
      case "players":
        return await cmdPlayers(args);
      case "player":
        return await cmdPlayer(sub, args);
      case "games":
        return await cmdGames(args);
      case "game":
        return await cmdGame(sub, args);
      case "teams":
      case "lineups":
        return await cmdTeams(command === "lineups" ? "list" : sub, args);
      case "round":
        return await cmdRound(sub, args);
      case "leaderboard":
        return await cmdLeaderboard(args);
      case "season":
        return await cmdSeason(sub, args);
      case "use": {
        const ref = args.positionals[0];
        if (!ref) throw new CliError("Usage: use <game>");
        const game = resolveGame(ref, await api.fetchGames());
        session.currentGameId = game.id;
        emit({ gameId: game.id }, () => out(`using ${shortId(game.id)} "${game.displayName}" (${game.gameTypeId})`));
        return;
      }
      default:
        throw new CliError(`Unknown command "${command}". Run \`help\`.`);
    }
  } finally {
    session.json = prevJson;
  }
}

function reportError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (session.json) {
    out(JSON.stringify({ error: message }));
  } else {
    process.stderr.write(`error: ${message}\n`);
  }
}

async function shell() {
  const rl = createInterface({ input: process.stdin, terminal: false });
  let failures = 0;
  const interactive = process.stdin.isTTY;
  if (interactive) process.stdout.write("mulberry> ");
  for await (const line of rl) {
    const trimmed = line.trim();
    if (trimmed && !trimmed.startsWith("#")) {
      if (trimmed === "exit" || trimmed === "quit") break;
      if (!interactive) out(`> ${trimmed}`);
      try {
        await run(tokenize(trimmed));
      } catch (error) {
        failures += 1;
        reportError(error);
      }
    }
    if (interactive) process.stdout.write("mulberry> ");
  }
  return failures;
}

async function main() {
  const argv = hoistGlobalFlags(process.argv.slice(2));
  const jsonIndex = argv.indexOf("--json");
  if (argv[0] === "shell" || argv[0] === "repl") {
    if (jsonIndex >= 0) session.json = true;
    process.exitCode = (await shell()) > 0 ? 1 : 0;
    return;
  }
  try {
    await run(argv);
  } catch (error) {
    reportError(error);
    process.exitCode = 1;
  }
}

await main();
