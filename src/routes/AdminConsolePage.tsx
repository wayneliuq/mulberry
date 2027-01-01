import { useState } from "react";
import {
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { useAdminSession } from "../features/admin/AdminSessionContext";
import {
  PlayerSortButtons,
  useSortedPlayers,
} from "../features/players/SortablePlayerList";
import {
  playersWithNewPlayer,
  playersWithSavedPlayer,
} from "../features/players/optimisticPlayers";
import { IconGlyph } from "../features/ui/IconGlyph";
import { copy } from "../features/ui/copy";
import { SectionHeader } from "../features/ui/SectionHeader";
import { adminWrite } from "../lib/api/admin";
import { fetchPlayers } from "../lib/api/read";
import type { PlayerSummary } from "../lib/api/types";
import {
  createTempPlayerId,
  useWithPendingEdits,
} from "../lib/optimistic/pendingEdits";
import { useOptimisticWrite } from "../lib/optimistic/useOptimisticWrite";

export function AdminConsolePage() {
  const queryClient = useQueryClient();
  const { isAdmin, password } = useAdminSession();
  const [renameValues, setRenameValues] = useState<Record<number, string>>({});
  const [familyValues, setFamilyValues] = useState<Record<number, string>>({});
  const [createPlayerValues, setCreatePlayerValues] = useState({
    displayName: "",
    familyName: "",
  });

  const playersQuery = useQuery({
    queryKey: ["players"],
    queryFn: fetchPlayers,
  });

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

  const replacePlayer = (
    players: PlayerSummary[],
    playerId: number,
    changes: Partial<PlayerSummary>,
  ) =>
    players.map((player) =>
      player.id === playerId ? { ...player, ...changes } : player,
    );

  const renameMutation = useOptimisticWrite<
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

  // The list doesn't show families, so there is nothing to change on screen.
  const setFamilyMutation = useOptimisticWrite<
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
    apply: (players) => players,
    refreshOthers,
  });

  const createPlayerMutation = useOptimisticWrite<
    PlayerSummary[],
    { tempId: number; displayName: string; familyName: string },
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
    onShown: () => setCreatePlayerValues({ displayName: "", familyName: "" }),
    onFailed: (_error, { displayName, familyName }) =>
      setCreatePlayerValues({ displayName, familyName }),
    refreshOthers,
  });

  const toggleGhostMutation = useOptimisticWrite<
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

  const deletePlayerMutation = useOptimisticWrite<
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

  const players =
    useWithPendingEdits<PlayerSummary[]>(["players"], playersQuery.data) ?? [];
  const [sortedPlayers, sortMode, setSortMode] = useSortedPlayers(players);

  return (
    <section className="stack-lg">
      <article className="card stack-sm">
        <SectionHeader
          eyebrow={copy.admin.eyebrow}
          title={copy.admin.title}
          subtitle={copy.admin.subtitle}
          actions={
            <Link to="/admin/agent-cli" className="secondary-button link-button">
              {copy.admin.agentCliLink}
            </Link>
          }
          status={
            <span className={isAdmin ? "pill pill-success" : "pill"}>
              {isAdmin ? copy.admin.ready : copy.admin.locked}
            </span>
          }
        />

        {!isAdmin ? (
          <p className="muted">{copy.editMode.adminLocked}</p>
        ) : null}
        {playersQuery.isLoading ? (
          <p className="muted">Loading players...</p>
        ) : null}
        {playersQuery.error ? (
          <p className="form-error">{playersQuery.error.message}</p>
        ) : null}

        {isAdmin ? (
          <form
            className="card-subsection stack-sm"
            onSubmit={(event) => {
              event.preventDefault();
              createPlayerMutation.mutate({
                tempId: createTempPlayerId(),
                ...createPlayerValues,
              });
            }}
          >
            <strong>Create player</strong>
            <label className="stack-xs">
              <span>Name</span>
              <input
                maxLength={25}
                value={createPlayerValues.displayName}
                onChange={(event) =>
                  setCreatePlayerValues((current) => ({
                    ...current,
                    displayName: event.target.value,
                  }))
                }
                placeholder="New player name"
              />
            </label>
            <label className="stack-xs">
              <span>Family name (optional)</span>
              <input
                value={createPlayerValues.familyName}
                onChange={(event) =>
                  setCreatePlayerValues((current) => ({
                    ...current,
                    familyName: event.target.value,
                  }))
                }
                placeholder="Optional family"
              />
            </label>
            {createPlayerMutation.error ? (
              <p className="form-error">{createPlayerMutation.error.message}</p>
            ) : null}
            <button type="submit" className="secondary-button">
              Create player
            </button>
          </form>
        ) : null}

        <div className="stack-sm">
          <PlayerSortButtons sortMode={sortMode} onSortChange={setSortMode} />
          <div className="player-list-two-col">
            {sortedPlayers.map((player) => (
              <article key={player.id} className="card-subsection stack-sm">
                <div className="card-header">
                  <div>
                    <div className="inline-actions">
                      <strong className="text-wrap-safe">{player.displayName}</strong>
                      <span className="player-id-muted"> #{player.id}</span>
                      <button
                        type="button"
                        className="icon-button"
                        disabled={!isAdmin || player.id < 0}
                        aria-label={`Delete ${player.displayName}`}
                        onClick={() => {
                          const shouldDelete = window.confirm(
                            `Delete ${player.displayName}? This will deactivate the player and remove them from player lists.`,
                          );

                          if (!shouldDelete) {
                            return;
                          }

                          deletePlayerMutation.mutate({
                            playerId: player.id,
                            displayName: player.displayName,
                          });
                        }}
                      >
                        <IconGlyph name="trash" />
                      </button>
                    </div>
                    <p className="muted">
                      {player.familyId ? `Family linked` : "No family set"}
                      {player.isScoreNeutralHidden ? " · Ghost (0 pts, hidden)" : ""}
                    </p>
                  </div>
                </div>

              <label className="checkbox-item">
                <input
                  type="checkbox"
                  checked={player.isScoreNeutralHidden}
                  disabled={!isAdmin || player.id < 0}
                  onChange={(event) => {
                    toggleGhostMutation.mutate({
                      displayName: player.displayName,
                      playerId: player.id,
                      isScoreNeutralHidden: event.target.checked,
                    });
                  }}
                />
                <span>
                  Ghost player (always 0 points, hidden from leaderboards)
                </span>
              </label>

              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  const nextDisplayName =
                    renameValues[player.id]?.trim() || player.displayName;
                  renameMutation.mutate({
                    playerId: player.id,
                    displayName: nextDisplayName,
                  });
                }}
              >
                <label className="stack-xs">
                  <span>Rename player</span>
                  <input
                    maxLength={25}
                    value={renameValues[player.id] ?? player.displayName}
                    onChange={(event) =>
                      setRenameValues((current) => ({
                        ...current,
                        [player.id]: event.target.value,
                      }))
                    }
                    disabled={!isAdmin || player.id < 0}
                  />
                </label>
                <div className="align-end">
                  <button
                    type="submit"
                    className="secondary-button"
                    disabled={!isAdmin || player.id < 0}
                  >
                    Save name
                  </button>
                </div>
              </form>

              <form
                className="form-grid"
                onSubmit={(event) => {
                  event.preventDefault();
                  const rawFamilyName = familyValues[player.id];
                  setFamilyMutation.mutate({
                    displayName: player.displayName,
                    playerId: player.id,
                    familyName: rawFamilyName?.trim() ? rawFamilyName.trim() : null,
                  });
                }}
              >
                <label className="stack-xs">
                  <span>Family name</span>
                  <input
                    value={familyValues[player.id] ?? ""}
                    onChange={(event) =>
                      setFamilyValues((current) => ({
                        ...current,
                        [player.id]: event.target.value,
                      }))
                    }
                    placeholder="Leave blank to clear"
                    disabled={!isAdmin || player.id < 0}
                  />
                </label>
                <div className="align-end">
                  <button
                    type="submit"
                    className="secondary-button"
                    disabled={!isAdmin || player.id < 0}
                  >
                    Save family
                  </button>
                </div>
              </form>
            </article>
          ))}
          </div>
        </div>

        {renameMutation.error ? (
          <p className="form-error">{renameMutation.error.message}</p>
        ) : null}
        {setFamilyMutation.error ? (
          <p className="form-error">{setFamilyMutation.error.message}</p>
        ) : null}
        {toggleGhostMutation.error ? (
          <p className="form-error">{toggleGhostMutation.error.message}</p>
        ) : null}
        {deletePlayerMutation.error ? (
          <p className="form-error">{deletePlayerMutation.error.message}</p>
        ) : null}
      </article>
    </section>
  );
}
