import { useState } from "react";
import type { PlayerSummary } from "../../lib/api/types";
import { copy } from "../ui/copy";
import { Sheet } from "../ui/Sheet";
import type { NewPlayer, PlayerDraft } from "./useSavePlayers";

const MAX_NAME_LENGTH = 25;

function NameAndFamilyFields({
  displayName,
  familyName,
  onChange,
}: NewPlayer & { onChange: (changes: Partial<NewPlayer>) => void }) {
  return (
    <>
      <label className="stack-xs">
        <span>{copy.admin.name}</span>
        <input
          maxLength={MAX_NAME_LENGTH}
          value={displayName}
          onChange={(event) => onChange({ displayName: event.target.value })}
          placeholder={copy.admin.namePlaceholder}
        />
      </label>
      <label className="stack-xs">
        <span>{copy.admin.family}</span>
        <input
          value={familyName}
          onChange={(event) => onChange({ familyName: event.target.value })}
          placeholder={copy.admin.noFamily}
        />
      </label>
    </>
  );
}

type AddPlayerSheetProps = {
  initial: NewPlayer;
  onAdd: (player: NewPlayer) => void;
  onClose: () => void;
};

export function AddPlayerSheet({ initial, onAdd, onClose }: AddPlayerSheetProps) {
  const [draft, setDraft] = useState(initial);

  return (
    <Sheet title={copy.admin.addPlayer} onClose={onClose}>
      <form
        className="stack-sm"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.displayName.trim()) {
            onAdd(draft);
          }
        }}
      >
        <NameAndFamilyFields
          {...draft}
          onChange={(changes) => setDraft((current) => ({ ...current, ...changes }))}
        />
        <button
          type="submit"
          className="primary-button"
          disabled={!draft.displayName.trim()}
        >
          {copy.admin.addPlayer}
        </button>
      </form>
    </Sheet>
  );
}

type EditPlayerSheetProps = {
  player: PlayerSummary;
  onSave: (draft: PlayerDraft) => void;
  onDelete: () => void;
  onClose: () => void;
};

export function EditPlayerSheet({
  player,
  onSave,
  onDelete,
  onClose,
}: EditPlayerSheetProps) {
  const [draft, setDraft] = useState<PlayerDraft>({
    displayName: player.displayName,
    familyName: player.familyName ?? "",
    isScoreNeutralHidden: player.isScoreNeutralHidden,
  });
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  return (
    <Sheet title={copy.admin.editPlayer} onClose={onClose}>
      <form
        className="stack-sm"
        onSubmit={(event) => {
          event.preventDefault();
          onSave(draft);
        }}
      >
        <NameAndFamilyFields
          displayName={draft.displayName}
          familyName={draft.familyName}
          onChange={(changes) => setDraft((current) => ({ ...current, ...changes }))}
        />
        <label className="ghost-toggle">
          <span>
            <strong>{copy.admin.ghost}</strong>
            <span className="muted">{copy.admin.ghostHint}</span>
          </span>
          <input
            type="checkbox"
            checked={draft.isScoreNeutralHidden}
            onChange={(event) => {
              const isScoreNeutralHidden = event.target.checked;
              setDraft((current) => ({ ...current, isScoreNeutralHidden }));
            }}
          />
        </label>
        <button type="submit" className="primary-button">
          {copy.common.save}
        </button>
      </form>

      {confirmingDelete ? (
        <div className="stack-sm" role="group" aria-label={copy.admin.deletePlayer}>
          <p className="sheet-text">{copy.admin.deleteConfirm(player.displayName)}</p>
          <div className="sheet-actions">
            <button
              type="button"
              className="secondary-button"
              onClick={() => setConfirmingDelete(false)}
            >
              {copy.admin.keepPlayer}
            </button>
            <button type="button" className="danger-button" onClick={onDelete}>
              {copy.admin.confirmDelete}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="danger-text-button"
          onClick={() => setConfirmingDelete(true)}
        >
          {copy.admin.deletePlayer}
        </button>
      )}
    </Sheet>
  );
}
