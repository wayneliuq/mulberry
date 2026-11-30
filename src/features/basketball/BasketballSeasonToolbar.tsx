import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAdminSession } from "../admin/AdminSessionContext";
import { adminWrite } from "../../lib/api/admin";
import type { BasketballSeasonSummary } from "../../lib/api/types";
import { SeasonToolbar } from "../seasons/SeasonToolbar";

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
  const { isAdmin, password } = useAdminSession();
  const queryClient = useQueryClient();

  const rolloverMutation = useMutation({
    mutationFn: async () => {
      if (!password) {
        throw new Error("Admin password required.");
      }
      return adminWrite({
        action: "rollover_basketball_season",
        password,
        force: true,
      });
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["basketball-seasons"] }),
        queryClient.invalidateQueries({ queryKey: ["basketball-round-history"] }),
        queryClient.invalidateQueries({ queryKey: ["dashboards"] }),
        queryClient.invalidateQueries({ queryKey: ["leaderboards"] }),
      ]);
    },
  });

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
