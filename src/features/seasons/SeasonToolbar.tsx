import type { ReactNode } from "react";
import type { GameSeasonSummary } from "../../lib/api/types";

type SeasonToolbarProps = {
  seasons: GameSeasonSummary[];
  selectedSeasonId: number | null;
  onSeasonChange: (seasonId: number) => void;
  noticeText: string | null;
  isLoading?: boolean;
  /** Extra controls beside the season picker (e.g. basketball's admin rollover). */
  actions?: ReactNode;
  /** Shown under the controls (e.g. a failed rollover). */
  footer?: ReactNode;
};

/** Season notice + season picker, shared by every seasoned game type. */
export function SeasonToolbar({
  seasons,
  selectedSeasonId,
  onSeasonChange,
  noticeText,
  isLoading = false,
  actions,
  footer,
}: SeasonToolbarProps) {
  return (
    <div className="basketball-season-toolbar stack-sm">
      {noticeText ? (
        <p className="basketball-season-notice" aria-live="polite">
          {noticeText}
        </p>
      ) : null}
      <div className="inline-actions wrap">
        <label className="basketball-season-select-label">
          <span className="muted">Season</span>
          <select
            className="basketball-season-select"
            value={selectedSeasonId ?? ""}
            disabled={isLoading || seasons.length === 0}
            onChange={(event) => {
              const nextId = Number(event.target.value);
              if (Number.isFinite(nextId)) {
                onSeasonChange(nextId);
              }
            }}
          >
            {seasons.map((season) => (
              <option key={season.id} value={season.id}>
                {season.displayName}
                {season.isActive ? " (current)" : ""}
              </option>
            ))}
          </select>
        </label>
        {actions}
      </div>
      {footer}
    </div>
  );
}
