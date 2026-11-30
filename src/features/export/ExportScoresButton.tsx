import { useState } from "react";
import type { GameDetails } from "../../lib/api/types";
import { formatDateTime } from "../../lib/format";
import { copy } from "../ui/copy";
import { deliverImage, renderScoreboardPng } from "./exportScoreboard";
import { buildScoreboard, scoreboardFileName } from "./scoreboard";

type ExportScoresButtonProps = {
  game: GameDetails;
};

/** Exports the game's ranked scores (ghosts excluded) as a PNG. Open to everyone. */
export function ExportScoresButton({ game }: ExportScoresButtonProps) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const hasPlayers = game.players.some((player) => !player.isScoreNeutralHidden);

  async function handleExport() {
    setBusy(true);
    setError(null);
    try {
      const scoreboard = buildScoreboard(game);
      const blob = await renderScoreboardPng(
        scoreboard,
        formatDateTime(new Date().toISOString()),
      );
      await deliverImage(blob, scoreboardFileName(game.displayName), scoreboard.title);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : copy.gameView.exportFailed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className="secondary-button"
        disabled={busy || !hasPlayers}
        onClick={() => void handleExport()}
      >
        {busy ? copy.gameView.exporting : copy.gameView.exportScores}
      </button>
      {error ? (
        <span className="form-error" role="alert">
          {error}
        </span>
      ) : null}
    </>
  );
}
