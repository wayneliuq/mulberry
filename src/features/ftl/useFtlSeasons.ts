import { fetchFtlSeasons } from "../../lib/api/read";
import { useGameSeasons } from "../seasons/useGameSeasons";

/** Fight the Landlord calendar-year seasons (see `features/ftl/seasons.ts`). */
export function useFtlSeasons(enabled = true) {
  return useGameSeasons("ftl-seasons", fetchFtlSeasons, enabled);
}
