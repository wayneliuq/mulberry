import { BASKETBALL_SEASON_TIMEZONE, zonedDateTimeToUtc } from "../basketball/seasons";
import type { GameSeasonSummary, GameSeasonsPayload } from "../../lib/api/types";

/**
 * Calendar-year seasons, used by Fight the Landlord and Texas Hold'em. They
 * run in America/Los_Angeles (the same zone as basketball seasons): Season
 * 2026 runs from Jan 1 2026 00:00 to Jan 1 2027 00:00 local time, half-open.
 * They are derived from round `created_at` timestamps, so they need no table
 * and never need a rollover: a round simply belongs to the year it was
 * recorded in.
 *
 * A season's id and number are its year.
 */
export const CALENDAR_SEASON_TIMEZONE = BASKETBALL_SEASON_TIMEZONE;

/** Game types whose seasons are calendar years. */
export type CalendarSeasonGameTypeId = "fight-the-landlord" | "texas-holdem";

export function hasCalendarSeasons(
  gameTypeId: string,
): gameTypeId is CalendarSeasonGameTypeId {
  return gameTypeId === "fight-the-landlord" || gameTypeId === "texas-holdem";
}

/** Calendar year of `instant` in the season time zone. */
export function calendarSeasonYearForInstant(instant: Date): number {
  const year = new Intl.DateTimeFormat("en-US", {
    timeZone: CALENDAR_SEASON_TIMEZONE,
    year: "numeric",
  }).format(instant);
  return Number(year);
}

export function calendarSeasonForYear(
  year: number,
  activeYear: number,
): GameSeasonSummary {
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
 * Every season from the year of the game type's first recorded round through
 * the current year (just the current year when there are no rounds yet).
 */
export function buildCalendarSeasons(
  firstRoundAt: string | null,
  now: Date = new Date(),
): GameSeasonsPayload {
  const activeYear = calendarSeasonYearForInstant(now);
  const firstYear = firstRoundAt
    ? Math.min(calendarSeasonYearForInstant(new Date(firstRoundAt)), activeYear)
    : activeYear;
  const seasons: GameSeasonSummary[] = [];
  for (let year = firstYear; year <= activeYear; year += 1) {
    seasons.push(calendarSeasonForYear(year, activeYear));
  }
  return { seasons, activeSeasonId: activeYear };
}

/** Half-open UTC window `[startsAt, endsAt)` for a season id (its year). */
export function calendarSeasonWindow(seasonId: number): {
  startsAt: string;
  endsAt: string;
} {
  const season = calendarSeasonForYear(seasonId, seasonId);
  return { startsAt: season.startsAt, endsAt: season.endsAt };
}
