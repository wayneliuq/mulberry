import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import type {
  GameSeasonSummary,
  GameSeasonsPayload,
} from "../../lib/api/types";
import {
  formatNextSeasonNotice,
  isInstantInSeason,
} from "../basketball/seasons";

/**
 * Season selection shared by every seasoned game type: loads the seasons,
 * snaps to the active one on each route load, and builds the notice text
 * ("New season starts on …" for the active season, "Viewing …" otherwise).
 */
export function useGameSeasons(
  queryKey: string,
  fetchSeasons: () => Promise<GameSeasonsPayload>,
  enabled = true,
) {
  const location = useLocation();
  const seasonsQuery = useQuery({
    queryKey: [queryKey],
    queryFn: fetchSeasons,
    staleTime: 60_000,
    enabled,
  });

  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);

  // Snap to the current season on each route load; preserve choice until navigation away.
  useEffect(() => {
    if (!enabled) {
      setSelectedSeasonId(null);
      return;
    }
    const activeId = seasonsQuery.data?.activeSeasonId;
    if (activeId != null) {
      setSelectedSeasonId(activeId);
    }
  }, [enabled, location.key, seasonsQuery.data?.activeSeasonId]);

  const resolvedSeasonId =
    selectedSeasonId ?? seasonsQuery.data?.activeSeasonId ?? null;

  const selectedSeason = useMemo((): GameSeasonSummary | null => {
    if (!seasonsQuery.data || resolvedSeasonId === null) {
      return null;
    }
    return (
      seasonsQuery.data.seasons.find((season) => season.id === resolvedSeasonId) ??
      null
    );
  }, [resolvedSeasonId, seasonsQuery.data]);

  const activeSeason = useMemo((): GameSeasonSummary | null => {
    if (!seasonsQuery.data) return null;
    return (
      seasonsQuery.data.seasons.find(
        (season) => season.id === seasonsQuery.data.activeSeasonId,
      ) ?? null
    );
  }, [seasonsQuery.data]);

  const isViewingActiveSeason =
    selectedSeason !== null &&
    activeSeason !== null &&
    selectedSeason.id === activeSeason.id;

  const noticeText = useMemo(() => {
    if (!selectedSeason) return null;
    if (!isViewingActiveSeason) {
      return `Viewing ${selectedSeason.displayName}`;
    }
    const nextStart = new Date(selectedSeason.endsAt);
    return formatNextSeasonNotice(nextStart);
  }, [isViewingActiveSeason, selectedSeason]);

  const viewingHistoricalSeason =
    selectedSeason !== null &&
    activeSeason !== null &&
    !isInstantInSeason(new Date(), selectedSeason) &&
    selectedSeason.id !== activeSeason.id;

  return {
    seasonsQuery,
    seasons: seasonsQuery.data?.seasons ?? [],
    activeSeasonId: seasonsQuery.data?.activeSeasonId ?? null,
    selectedSeasonId: resolvedSeasonId,
    setSelectedSeasonId,
    selectedSeason,
    activeSeason,
    isViewingActiveSeason,
    viewingHistoricalSeason,
    noticeText,
  };
}
