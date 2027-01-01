import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it } from "vitest";
import {
  restoreSavedQueries,
  SAVED_QUERIES_KEY,
  startSavingQueries,
} from "./savedQueries";

function saveFrom(fill: (client: QueryClient) => void) {
  const client = new QueryClient();
  const stop = startSavingQueries(client);
  fill(client);
  window.dispatchEvent(new Event("pagehide"));
  stop();
}

function restored(now?: number) {
  const client = new QueryClient();
  restoreSavedQueries(client, now);
  return client;
}

describe("saved queries", () => {
  beforeEach(() => window.localStorage.removeItem(SAVED_QUERIES_KEY));

  it("brings leaderboards back on the next visit", () => {
    saveFrom((client) =>
      client.setQueryData(["leaderboards", "dixit", null, false], { players: [1] }),
    );
    expect(
      restored().getQueryData(["leaderboards", "dixit", null, false]),
    ).toEqual({ players: [1] });
  });

  it("never saves the history basketball rounds are scored from", () => {
    saveFrom((client) => {
      client.setQueryData(["basketball-round-history", 3], [{ roundId: "r" }]);
      client.setQueryData(["games"], []);
    });
    const client = restored();
    expect(client.getQueryData(["games"])).toEqual([]);
    expect(client.getQueryData(["basketball-round-history", 3])).toBeUndefined();
  });

  it("drops a season list once its current season has ended", () => {
    const endsAt = "2027-01-01T08:00:00.000Z";
    saveFrom((client) =>
      client.setQueryData(
        ["ftl-seasons"],
        { seasons: [{ id: 2026, endsAt }], activeSeasonId: 2026 },
        { updatedAt: Date.parse("2027-01-01T07:00:00.000Z") },
      ),
    );
    const justBefore = restored(Date.parse("2027-01-01T07:59:00.000Z"));
    expect(justBefore.getQueryData(["ftl-seasons"])).toBeDefined();
    expect(
      restored(Date.parse(endsAt)).getQueryData(["ftl-seasons"]),
    ).toBeUndefined();
  });

  it("starts empty when the saved copy is unreadable", () => {
    window.localStorage.setItem(SAVED_QUERIES_KEY, "{nope");
    expect(restored().getQueryCache().getAll()).toEqual([]);
  });
});
