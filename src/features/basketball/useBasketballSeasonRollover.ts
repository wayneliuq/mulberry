import { useMutation, useQueryClient } from "@tanstack/react-query";
import { adminWrite } from "../../lib/api/admin";
import { useAdminSession } from "../admin/AdminSessionContext";

/** Ends the current basketball season and starts the next one. */
export function useBasketballSeasonRollover() {
  const { password } = useAdminSession();
  const queryClient = useQueryClient();

  return useMutation({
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
}
