import type { PlayerSummary } from "../../lib/api/types";

/** The player list with a player the server has not confirmed yet. */
export function playersWithNewPlayer(
  players: PlayerSummary[],
  { tempId, displayName }: { tempId: number; displayName: string },
): PlayerSummary[] {
  return [
    ...players,
    {
      id: tempId,
      displayName: displayName.trim(),
      familyId: null,
      isScoreNeutralHidden: false,
    },
  ];
}

/** The same, once the server has replied with the real player. */
export function playersWithSavedPlayer(
  players: PlayerSummary[],
  {
    player,
  }: {
    player?: { id: number; display_name: string; family_id: string | null };
  },
): PlayerSummary[] {
  if (!player || players.some((existing) => existing.id === player.id)) {
    return players;
  }
  return [
    ...players,
    {
      id: player.id,
      displayName: player.display_name,
      familyId: player.family_id,
      isScoreNeutralHidden: false,
    },
  ];
}
