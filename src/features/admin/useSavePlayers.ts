import { useQueryClient } from "@tanstack/react-query";
import { adminWrite } from "../../lib/api/admin";
import type { PlayerSummary } from "../../lib/api/types";
import { useOptimisticWrite } from "../../lib/optimistic/useOptimisticWrite";
import {
  playersWithNewPlayer,
  playersWithSavedPlayer,
} from "../players/optimisticPlayers";
import { useAdminSession } from "./AdminSessionContext";

export type PlayerDraft = {
  displayName: string;
  familyName: string;
  isScoreNeutralHidden: boolean;
};

export type NewPlayer = { displayName: string; familyName: string };

function replacePlayer(
  players: PlayerSummary[],
  playerId: number,
  changes: Partial<PlayerSummary>,
) {
  return players.map((player) =>
    player.id === playerId ? { ...player, ...changes } : player,
  );
}

/** Every write the Admin player list makes. */
export function useSavePlayers({
  onCreateFailed,
}: {
  /** Gives back what was typed, so it can be corrected and sent again. */
  onCreateFailed: (player: NewPlayer) => void;
}) {
  const queryClient = useQueryClient();
  const { password } = useAdminSession();

  const requireAdminPassword = () => {
    if (!password) {
      throw new Error("Admin session has expired. Please log in again.");
    }
    return password;
  };

  const refreshOthers = () => {
    for (const key of ["game", "leaderboards", "dashboards"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };

  const create = useOptimisticWrite<
    PlayerSummary[],
    NewPlayer & { tempId: number },
    { player?: { id: number; display_name: string; family_id: string | null } }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `New player ${displayName}`,
    write: ({ displayName, familyName }) =>
      adminWrite({
        action: "create_player",
        password: requireAdminPassword(),
        displayName,
        familyName: familyName || null,
      }),
    apply: playersWithNewPlayer,
    applySaved: playersWithSavedPlayer,
    onFailed: (_error, { displayName, familyName }) =>
      onCreateFailed({ displayName, familyName }),
    refreshOthers,
  });

  const rename = useOptimisticWrite<
    PlayerSummary[],
    { playerId: number; displayName: string }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `Renaming to ${displayName}`,
    write: (variables) =>
      adminWrite({
        action: "rename_player",
        password: requireAdminPassword(),
        ...variables,
      }),
    apply: (players, { playerId, displayName }) =>
      replacePlayer(players, playerId, { displayName }),
    refreshOthers,
  });

  const setFamily = useOptimisticWrite<
    PlayerSummary[],
    { playerId: number; familyName: string | null; displayName: string }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `Family of ${displayName}`,
    write: ({ playerId, familyName }) =>
      adminWrite({
        action: "set_player_family",
        password: requireAdminPassword(),
        playerId,
        familyName,
      }),
    apply: (players, { playerId, familyName }) =>
      replacePlayer(players, playerId, { familyName }),
    refreshOthers,
  });

  const setGhost = useOptimisticWrite<
    PlayerSummary[],
    { playerId: number; isScoreNeutralHidden: boolean; displayName: string }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `Ghost setting of ${displayName}`,
    write: ({ playerId, isScoreNeutralHidden }) =>
      adminWrite({
        action: "toggle_player_score_neutral_hidden",
        password: requireAdminPassword(),
        playerId,
        isScoreNeutralHidden,
      }),
    apply: (players, { playerId, isScoreNeutralHidden }) =>
      replacePlayer(players, playerId, { isScoreNeutralHidden }),
    refreshOthers,
  });

  const remove = useOptimisticWrite<
    PlayerSummary[],
    { playerId: number; displayName: string }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `Deleting ${displayName}`,
    write: ({ playerId }) =>
      adminWrite({
        action: "delete_player",
        password: requireAdminPassword(),
        playerId,
      }),
    apply: (players, { playerId }) =>
      players.filter((player) => player.id !== playerId),
    refreshOthers,
  });

  return {
    createPlayer: create.mutate,
    deletePlayer: remove.mutate,
    /** Sends only what changed since `original`. A blank name keeps the old one. */
    updatePlayer(original: PlayerSummary, draft: PlayerDraft) {
      const playerId = original.id;
      const displayName = draft.displayName.trim() || original.displayName;
      const familyName = draft.familyName.trim() || null;
      const { isScoreNeutralHidden } = draft;

      if (displayName !== original.displayName) {
        rename.mutate({ playerId, displayName });
      }
      if (familyName !== original.familyName) {
        setFamily.mutate({ playerId, familyName, displayName });
      }
      if (isScoreNeutralHidden !== original.isScoreNeutralHidden) {
        setGhost.mutate({ playerId, isScoreNeutralHidden, displayName });
      }
    },
  };
}
