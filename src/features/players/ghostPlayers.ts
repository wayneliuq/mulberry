/**
 * On-the-spot ghost players: one-time, score-neutral fill-ins created inside a
 * game ("+ Ghost" in the game view, `game ghost` in the agent CLI).
 *
 * A ghost is an ordinary player row with `is_score_neutral_hidden` on, so it
 * locks, unlocks, sits on teams and is removed like any other game player,
 * while every round builder forces it to 0 points and every leaderboard and
 * dashboard hides it. Each call makes fresh ghosts rather than reusing old
 * ones, so a ghost never carries a basketball rating from one game to another.
 *
 * Built from existing `admin-write` actions (create_player →
 * toggle_player_score_neutral_hidden → add_players_to_game), so it needs no
 * edge function change. The ghost flag is set before the player joins the
 * game, so a ghost is never in a game as a scoring player.
 */

export const GHOST_NAME_PREFIX = "Ghost";
export const MAX_GHOSTS_PER_ADD = 20;

const GHOST_NAME_PATTERN = new RegExp(`^${GHOST_NAME_PREFIX}\\s+(\\d+)$`, "i");

/**
 * Next `count` free "Ghost N" names, numbered after the highest "Ghost N"
 * already taken (by any active player), so numbers are never reused while
 * older ghosts still exist.
 */
export function nextGhostNames(existingNames: string[], count: number): string[] {
  let highest = 0;
  const taken = new Set<string>();
  for (const name of existingNames) {
    const trimmed = name.trim();
    taken.add(trimmed.toLowerCase());
    const match = GHOST_NAME_PATTERN.exec(trimmed);
    if (match) {
      highest = Math.max(highest, Number(match[1]));
    }
  }

  const names: string[] = [];
  let next = highest + 1;
  while (names.length < count) {
    const candidate = `${GHOST_NAME_PREFIX} ${next}`;
    if (!taken.has(candidate.toLowerCase())) {
      names.push(candidate);
    }
    next += 1;
  }
  return names;
}

/** Sends one `admin-write` action (password already bound by the caller). */
export type GhostAdminWrite = <TResponse = unknown>(
  action: string,
  payload: Record<string, unknown>,
) => Promise<TResponse>;

export type CreatedGhost = { id: number; displayName: string };

export async function addGhostPlayersToGame({
  write,
  gameId,
  count,
  existingPlayerNames,
}: {
  write: GhostAdminWrite;
  gameId: string;
  count: number;
  existingPlayerNames: string[];
}): Promise<CreatedGhost[]> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_GHOSTS_PER_ADD) {
    throw new Error(`Add between 1 and ${MAX_GHOSTS_PER_ADD} ghosts at a time.`);
  }

  const created: CreatedGhost[] = [];
  for (const displayName of nextGhostNames(existingPlayerNames, count)) {
    const res = await write<{ player: { id: number; display_name: string } }>(
      "create_player",
      { displayName, familyName: null },
    );
    await write("toggle_player_score_neutral_hidden", {
      playerId: res.player.id,
      isScoreNeutralHidden: true,
    });
    created.push({ id: res.player.id, displayName: res.player.display_name });
  }

  await write("add_players_to_game", {
    gameId,
    playerIds: created.map((ghost) => ghost.id),
  });
  return created;
}
