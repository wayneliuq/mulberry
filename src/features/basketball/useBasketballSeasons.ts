import { fetchBasketballSeasons } from "../../lib/api/read";
import { useGameSeasons } from "../seasons/useGameSeasons";

export function useBasketballSeasons(enabled = true) {
  return useGameSeasons("basketball-seasons", fetchBasketballSeasons, enabled);
}
