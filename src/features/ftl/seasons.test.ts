import { describe, expect, it } from "vitest";
import {
  buildFtlSeasons,
  ftlSeasonForYear,
  ftlSeasonWindow,
  ftlSeasonYearForInstant,
} from "./seasons";

describe("Fight the Landlord calendar-year seasons", () => {
  it("bounds a season at local midnight on Jan 1 in America/Los_Angeles", () => {
    expect(ftlSeasonWindow(2026)).toEqual({
      startsAt: "2026-01-01T08:00:00.000Z",
      endsAt: "2027-01-01T08:00:00.000Z",
    });
  });

  it("puts a New Year's Eve evening round in the old year", () => {
    // 11:30 PM Dec 31 2026 Pacific is already Jan 1 in UTC.
    expect(ftlSeasonYearForInstant(new Date("2027-01-01T07:30:00Z"))).toBe(2026);
    expect(ftlSeasonYearForInstant(new Date("2027-01-01T08:00:00Z"))).toBe(2027);
  });

  it("lists every year from the first round through the current one", () => {
    const payload = buildFtlSeasons(
      "2024-07-04T03:00:00Z",
      new Date("2026-11-30T20:00:00Z"),
    );
    expect(payload.activeSeasonId).toBe(2026);
    expect(payload.seasons.map((s) => [s.id, s.displayName, s.isActive])).toEqual([
      [2024, "2024 Season", false],
      [2025, "2025 Season", false],
      [2026, "2026 Season", true],
    ]);
    expect(payload.seasons[2]!.endsAt).toBe(ftlSeasonForYear(2026, 2026).endsAt);
  });

  it("has just the current season when there are no rounds yet", () => {
    const payload = buildFtlSeasons(null, new Date("2026-11-30T20:00:00Z"));
    expect(payload.seasons.map((s) => s.id)).toEqual([2026]);
  });
});
