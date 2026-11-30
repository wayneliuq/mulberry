import { BASKETBALL_SEASON_TIMEZONE, zonedDateTimeToUtc } from "../basketball/seasons";
import type { GameSeasonSummary, GameSeasonsPayload } from "../../lib/api/types";

/**
 * Fight the Landlord seasons are calendar years in America/Los_Angeles (the
 * same zone as basketball seasons): Season 2026 runs from Jan 1 2026 00:00 to
 * Jan 1 2027 00:00 local time, half-open. They are derived from round
 * `created_at` timestamps, so they need no table and never need a rollover:
 * a round simply belongs to the year it was recorded in.
 *
 * A season's id and number are its year.
 */
export const FTL_SEASON_TIMEZONE = BASKETBALL_SEASON_TIMEZONE;

/** Calendar year of `instant` in the FTL season time zone. */
export function ftlSeasonYearForInstant(instant: Date): number {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: FTL_SEASON_TIMEZONE,
    year: "numeric",
  }).format(instant);
  return Number(year);
}

export function ftlSeasonForYear(year: number, activeYear: number): GameSeasonSummary {
  return {
    id: year,
    seasonNumber: year,
    displayName: `${year} Season`,
    startsAt: zonedDateTimeToUtc(year, 1, 1, 0, 0, 0).toISOString(),
    endsAt: zonedDateTimeToUtc(year + 1, 1, 1, 0, 0, 0).toISOString(),
    isActive: year === activeYear,
    schemaVersion: 1,
  };
}

/**
 * Every season from the year of the first recorded FTL round through the
 * current year (just the current year when there are no rounds yet).
 */
export function buildFtlSeasons(
  firstRoundAt: string | null,
  now: Date = new Date(),
): GameSeasonsPayload {
  const activeYear = ftlSeasonYearForInstant(now);
  const firstYear = firstRoundAt
    ? Math.min(ftlSeasonYearForInstant(new Date(firstRoundAt)), activeYear)
    : activeYear;
  const seasons: GameSeasonSummary[] = [];
  for (let year = firstYear; year <= activeYear; year += 1) {
    seasons.push(ftlSeasonForYear(year, activeYear));
  }
  return { seasons, activeSeasonId: activeYear };
}

/** Half-open UTC window `[startsAt, endsAt)` for an FTL season id (its year). */
export function ftlSeasonWindow(seasonId: number): { startsAt: string; endsAt: string } {
  const season = ftlSeasonForYear(seasonId, seasonId);
  return { startsAt: season.startsAt, endsAt: season.endsAt };
}
