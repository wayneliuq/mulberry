import {
  dehydrate,
  hydrate,
  type DehydratedState,
  type Query,
  type QueryClient,
} from "@tanstack/react-query";
import type { GameSeasonsPayload } from "./api/types";
import { SAVED_DATA_MAX_AGE_MS } from "./query-client";

/**
 * Keeps the last loaded leaderboards, games and players on the device, so the
 * next visit draws them at once and then refreshes them in the background.
 *
 * Only data the server sent is saved: edits still waiting for the server live
 * in `optimistic/pendingEdits`, outside the query cache. Basketball round
 * history is left out on purpose, because new rounds are scored from it and a
 * saved copy could be missing someone else's rounds.
 *
 * Bump the version when the shape of any saved query changes.
 */
export const SAVED_QUERIES_KEY = "mulberry.saved-queries.v1";
const MAX_SAVED_GAMES = 8;
const SAVE_DELAY_MS = 1_000;

const SEASON_KEYS = new Set(["basketball-seasons", "ftl-seasons", "holdem-seasons"]);
const SAVED_KEYS = new Set(["leaderboards", "games", "players", "game", ...SEASON_KEYS]);

/** A saved season list is useless once its current season has ended. */
function isOutdatedSeasonList(key: unknown, data: unknown, now: number): boolean {
  if (!SEASON_KEYS.has(String(key))) {
    return false;
  }
  const { seasons, activeSeasonId } = data as GameSeasonsPayload;
  const active = seasons.find((season) => season.id === activeSeasonId);
  return !active || new Date(active.endsAt).getTime() <= now;
}

export function restoreSavedQueries(
  queryClient: QueryClient,
  now: number = Date.now(),
): void {
  try {
    const raw = window.localStorage.getItem(SAVED_QUERIES_KEY);
    if (!raw) {
      return;
    }
    const saved = JSON.parse(raw) as DehydratedState;
    hydrate(queryClient, {
      mutations: [],
      queries: saved.queries.filter(
        (query) =>
          now - query.state.dataUpdatedAt < SAVED_DATA_MAX_AGE_MS &&
          !isOutdatedSeasonList(query.queryKey[0], query.state.data, now),
      ),
    });
  } catch {
    // Unreadable or blocked storage: load everything from the server.
  }
}

function saveQueries(queryClient: QueryClient): void {
  const recentGames = new Set(
    queryClient
      .getQueryCache()
      .findAll({ queryKey: ["game"] })
      .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt)
      .slice(0, MAX_SAVED_GAMES)
      .map((query) => query.queryHash),
  );
  const shouldSave = (query: Query) =>
    query.state.data !== undefined &&
    SAVED_KEYS.has(String(query.queryKey[0])) &&
    (query.queryKey[0] !== "game" || recentGames.has(query.queryHash));

  try {
    const state = dehydrate(queryClient, {
      shouldDehydrateQuery: shouldSave,
      shouldDehydrateMutation: () => false,
    });
    // A reload that was failing when the page closed is not worth keeping.
    for (const query of state.queries) {
      query.state = {
        ...query.state,
        status: "success",
        fetchStatus: "idle",
        error: null,
        fetchFailureCount: 0,
        fetchFailureReason: null,
      };
      delete query.promise;
    }
    window.localStorage.setItem(SAVED_QUERIES_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: drop the copy rather than keep an old one.
    try {
      window.localStorage.removeItem(SAVED_QUERIES_KEY);
    } catch {
      /* nothing left to do */
    }
  }
}

/** Saves shortly after data changes, and when the page is put away. */
export function startSavingQueries(queryClient: QueryClient): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const flush = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
      saveQueries(queryClient);
    }
  };
  const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
    const changed =
      event.type === "removed" ||
      (event.type === "updated" && event.action.type === "success");
    if (changed && timer === undefined && SAVED_KEYS.has(String(event.query.queryKey[0]))) {
      timer = setTimeout(flush, SAVE_DELAY_MS);
    }
  });
  window.addEventListener("pagehide", flush);
  return () => {
    unsubscribe();
    window.removeEventListener("pagehide", flush);
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  };
}
