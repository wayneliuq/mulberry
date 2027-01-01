import { fetchHoldemSeasons } from "../../lib/api/read";
import { useGameSeasons } from "../seasons/useGameSeasons";

/** Texas Hold'em calendar-year seasons (see `features/seasons/calendarSeasons.ts`). */
export function useHoldemSeasons(enabled = true) {
  return useGameSeasons("holdem-seasons", fetchHoldemSeasons, enabled);
}
