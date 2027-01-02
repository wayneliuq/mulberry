import { useAdminSession } from "../admin/AdminSessionContext";
import type { BasketballSeasonSummary } from "../../lib/api/types";
import { SeasonToolbar } from "../seasons/SeasonToolbar";
import { useBasketballSeasonRollover } from "./useBasketballSeasonRollover";

type BasketballSeasonToolbarProps = {
  seasons: BasketballSeasonSummary[];
  selectedSeasonId: number | null;
  onSeasonChange: (seasonId: number) => void;
  noticeText: string | null;
  isLoading?: boolean;
};

export function BasketballSeasonToolbar({
  seasons,
  selectedSeasonId,
  onSeasonChange,
  noticeText,
  isLoading = false,
}: BasketballSeasonToolbarProps) {
  const { isAdmin } = useAdminSession();
  const rolloverMutation = useBasketballSeasonRollover();

  return (
    <SeasonToolbar
      seasons={seasons}
      selectedSeasonId={selectedSeasonId}
      onSeasonChange={onSeasonChange}
      noticeText={noticeText}
      isLoading={isLoading}
      actions={
        isAdmin ? (
          <button
            type="button"
            className="secondary-button"
            disabled={rolloverMutation.isPending}
            onClick={() => rolloverMutation.mutate()}
          >
            {rolloverMutation.isPending ? "Starting season…" : "Start next season"}
          </button>
        ) : null
      }
      footer={
        rolloverMutation.isError ? (
          <p className="error-text">
            {rolloverMutation.error instanceof Error
              ? rolloverMutation.error.message
              : "Could not start next season."}
          </p>
        ) : null
      }
    />
  );
}
