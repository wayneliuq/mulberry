import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchPlayers } from "../../lib/api/read";
import type { PlayerSummary } from "../../lib/api/types";
import {
  createTempPlayerId,
  useWithPendingEdits,
} from "../../lib/optimistic/pendingEdits";
import {
  useSortedPlayers,
  type PlayerSortMode,
} from "../players/SortablePlayerList";
import { copy } from "../ui/copy";
import { IconGlyph } from "../ui/IconGlyph";
import { useAdminSession } from "./AdminSessionContext";
import { AddPlayerSheet, EditPlayerSheet } from "./PlayerSheets";
import { useSavePlayers } from "./useSavePlayers";

const EMPTY_PLAYER = { displayName: "", familyName: "" };

const SORT_OPTIONS: Array<{ mode: PlayerSortMode; label: string }> = [
  { mode: "name-asc", label: copy.admin.sortNameAsc },
  { mode: "name-desc", label: copy.admin.sortNameDesc },
  { mode: "id", label: copy.admin.sortId },
];

function matches(player: PlayerSummary, search: string) {
  return [player.displayName, player.familyName ?? ""].some((text) =>
    text.toLowerCase().includes(search),
  );
}

/** Searchable player list. Tapping a player opens everything that can change. */
export function PlayersPanel() {
  const { isAdmin } = useAdminSession();
  const [search, setSearch] = useState("");
  const [isAdding, setIsAdding] = useState(false);
  const [newPlayer, setNewPlayer] = useState(EMPTY_PLAYER);
  const [editingId, setEditingId] = useState<number | null>(null);

  const playersQuery = useQuery({ queryKey: ["players"], queryFn: fetchPlayers });
  const players =
    useWithPendingEdits<PlayerSummary[]>(["players"], playersQuery.data) ?? [];
  const [sortedPlayers, sortMode, setSortMode] = useSortedPlayers(
    players,
    "name-asc",
  );
  const { createPlayer, updatePlayer, deletePlayer } = useSavePlayers({
    onCreateFailed: setNewPlayer,
  });

  const needle = search.trim().toLowerCase();
  const shownPlayers = needle
    ? sortedPlayers.filter((player) => matches(player, needle))
    : sortedPlayers;
  const editing = isAdmin
    ? players.find((player) => player.id === editingId)
    : undefined;

  return (
    <div className="stack-sm">
      <div className="player-search-row">
        <div className="player-search">
          <IconGlyph name="search" size={18} />
          <input
            type="search"
            aria-label={copy.addPlayers.searchPlaceholder}
            placeholder={copy.admin.searchPlaceholder}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
        {isAdmin ? (
          <button
            type="button"
            className="primary-button"
            aria-label={copy.admin.addPlayer}
            onClick={() => setIsAdding(true)}
          >
            {copy.common.add}
          </button>
        ) : null}
      </div>

      <div className="space-between">
        <span className="player-count" aria-live="polite">
          {playersQuery.data
            ? copy.admin.playerCount(shownPlayers.length, players.length)
            : null}
        </span>
        <select
          className="player-sort-select"
          aria-label={copy.admin.sortLabel}
          value={sortMode}
          onChange={(event) => setSortMode(event.target.value as PlayerSortMode)}
        >
          {SORT_OPTIONS.map(({ mode, label }) => (
            <option key={mode} value={mode}>
              {label}
            </option>
          ))}
        </select>
      </div>

      {playersQuery.isLoading ? (
        <p className="muted">Loading players...</p>
      ) : null}
      {playersQuery.error ? (
        <p className="form-error">{playersQuery.error.message}</p>
      ) : null}
      {playersQuery.data && shownPlayers.length === 0 ? (
        <p className="muted">
          {needle ? copy.admin.noMatches : copy.admin.noPlayers}
        </p>
      ) : null}

      {shownPlayers.length > 0 ? (
        <ul className="row-list">
          {shownPlayers.map((player) => (
            <li key={player.id}>
              <button
                type="button"
                className="row-button"
                disabled={!isAdmin || player.id < 0}
                onClick={() => setEditingId(player.id)}
              >
                <span className="row-button-main">
                  <strong className="text-wrap-safe">{player.displayName}</strong>
                  {player.id > 0 ? (
                    <span className="player-id-muted"> #{player.id}</span>
                  ) : null}
                </span>
                {player.isScoreNeutralHidden ? (
                  <span className="pill pill-compact">{copy.admin.ghostTag}</span>
                ) : null}
                {player.familyName ? (
                  <span className="row-button-detail">{player.familyName}</span>
                ) : null}
                {isAdmin ? <IconGlyph name="chevron-right" size={18} /> : null}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {isAdding && isAdmin ? (
        <AddPlayerSheet
          initial={newPlayer}
          onClose={() => setIsAdding(false)}
          onAdd={(player) => {
            setNewPlayer(EMPTY_PLAYER);
            setIsAdding(false);
            createPlayer({ tempId: createTempPlayerId(), ...player });
          }}
        />
      ) : null}

      {editing ? (
        <EditPlayerSheet
          key={editing.id}
          player={editing}
          onClose={() => setEditingId(null)}
          onSave={(draft) => {
            setEditingId(null);
            updatePlayer(editing, draft);
          }}
          onDelete={() => {
            setEditingId(null);
            deletePlayer({
              playerId: editing.id,
              displayName: editing.displayName,
            });
          }}
        />
      ) : null}
    </div>
  );
}
