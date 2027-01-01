import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { vi } from "vitest";
import { AdminSessionProvider } from "../features/admin/AdminSessionContext";
import { buildFtlSeasons } from "../features/ftl/seasons";
import {
  fetchBasketballSeasons,
  fetchFtlSeasons,
  fetchHoldemSeasons,
  fetchLeaderboards,
} from "../lib/api/read";
import type { LeaderboardData } from "../lib/api/types";
import { LeaderboardsPage } from "./LeaderboardsPage";

vi.mock("../lib/api/read", () => ({
  fetchLeaderboards: vi.fn(),
  fetchBasketballSeasons: vi.fn(),
  fetchFtlSeasons: vi.fn(),
  fetchHoldemSeasons: vi.fn(),
}));

const fetchLeaderboardsMock = vi.mocked(fetchLeaderboards);
const fetchBasketballSeasonsMock = vi.mocked(fetchBasketballSeasons);
const fetchFtlSeasonsMock = vi.mocked(fetchFtlSeasons);
const fetchHoldemSeasonsMock = vi.mocked(fetchHoldemSeasons);

function renderLeaderboards(initialEntry: string = "/leaderboards") {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminSessionProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <Routes>
            <Route path="/leaderboards" element={<LeaderboardsPage />} />
            <Route
              path="/leaderboards/:gameTypeId"
              element={<LeaderboardsPage />}
            />
          </Routes>
        </MemoryRouter>
      </AdminSessionProvider>
    </QueryClientProvider>,
  );
}

const samplePlayers: LeaderboardData["players"] = [
  {
    playerId: 1,
    displayName: "Delta",
    familyId: null,
    totalPoints: 80,
    avgPointsPerRound: 3.5,
    totalMoneyCents: 100,
    roundsWon: 1,
    roundsLost: 1,
    gamesWon: 0,
    gamesLost: 0,
    playedMoneyRound: true,
  },
  {
    playerId: 2,
    displayName: "Bravo",
    familyId: null,
    totalPoints: 90,
    avgPointsPerRound: -1.25,
    totalMoneyCents: 200,
    roundsWon: 2,
    roundsLost: 0,
    gamesWon: 0,
    gamesLost: 0,
    playedMoneyRound: true,
  },
  {
    playerId: 3,
    displayName: "Charlie",
    familyId: null,
    totalPoints: 90,
    avgPointsPerRound: 0.4,
    totalMoneyCents: 300,
    roundsWon: 1,
    roundsLost: 1,
    gamesWon: 0,
    gamesLost: 0,
    playedMoneyRound: true,
  },
  {
    playerId: 4,
    displayName: "Alpha",
    familyId: null,
    totalPoints: 100,
    avgPointsPerRound: 2,
    totalMoneyCents: 400,
    roundsWon: 3,
    roundsLost: 0,
    gamesWon: 0,
    gamesLost: 0,
    playedMoneyRound: true,
  },
];

const sampleFamilies: LeaderboardData["families"] = [
  {
    familyId: "f1",
    familyName: "Family Low",
    memberNames: ["A"],
    totalPoints: 50,
    totalMoneyCents: 50,
    roundsWon: 1,
    roundsLost: 0,
    gamesWon: 0,
    gamesLost: 0,
  },
  {
    familyId: "f2",
    familyName: "Family Tie A",
    memberNames: ["B", "C"],
    totalPoints: 120,
    totalMoneyCents: 120,
    roundsWon: 2,
    roundsLost: 1,
    gamesWon: 0,
    gamesLost: 0,
  },
  {
    familyId: "f3",
    familyName: "Family Tie B",
    memberNames: ["D"],
    totalPoints: 120,
    totalMoneyCents: 130,
    roundsWon: 1,
    roundsLost: 0,
    gamesWon: 0,
    gamesLost: 0,
  },
  {
    familyId: "f4",
    familyName: "Family Top",
    memberNames: ["E"],
    totalPoints: 200,
    totalMoneyCents: 200,
    roundsWon: 3,
    roundsLost: 0,
    gamesWon: 0,
    gamesLost: 0,
  },
];

describe("LeaderboardsPage", () => {
  beforeEach(() => {
    window.localStorage.clear();
    fetchLeaderboardsMock.mockReset();
    fetchBasketballSeasonsMock.mockReset();
    fetchFtlSeasonsMock.mockReset();
    fetchFtlSeasonsMock.mockResolvedValue(
      buildFtlSeasons("2025-03-01T20:00:00Z", new Date("2026-11-30T20:00:00Z")),
    );
    fetchHoldemSeasonsMock.mockReset();
    fetchHoldemSeasonsMock.mockResolvedValue(
      buildFtlSeasons("2026-02-01T20:00:00Z", new Date("2027-01-02T20:00:00Z")),
    );
    fetchLeaderboardsMock.mockResolvedValue({
      players: samplePlayers,
      families: sampleFamilies,
    });
    // Default: no seasons loaded (activeSeasonId === null → filter off).
    fetchBasketballSeasonsMock.mockResolvedValue({
      seasons: [],
      activeSeasonId: 0 as unknown as number,
    });
  });

  it("hides $ column by default and shows it when Show $ is toggled", async () => {
    const user = userEvent.setup();
    renderLeaderboards();

    await screen.findByRole("columnheader", { name: "Player" });

    expect(
      screen.queryByRole("columnheader", { name: "$" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("checkbox", { name: /show money/i }));

    expect(
      screen.getAllByRole("columnheader", { name: "$" }).length,
    ).toBeGreaterThanOrEqual(1);
  });

  it("shows a sortable Avg/rnd column for Fight the Landlord", async () => {
    const user = userEvent.setup();
    renderLeaderboards("/leaderboards/fight-the-landlord");

    const sortButton = await screen.findByRole("button", { name: "Avg/rnd" });
    await screen.findByText("3.50");
    const names = () =>
      within(screen.getAllByRole("table")[0]!)
        .getAllByRole("row")
        .slice(1)
        .map((row) => within(row).getAllByRole("cell")[1]!.textContent);

    await user.click(sortButton);
    expect(names()).toEqual(["Delta", "Alpha", "Charlie", "Bravo"]);
    await user.click(sortButton);
    expect(names()).toEqual(["Bravo", "Charlie", "Alpha", "Delta"]);
  });

  it("explains the minimum rounds when no Fight the Landlord player has enough", async () => {
    fetchLeaderboardsMock.mockResolvedValue({ players: [], families: [] });
    renderLeaderboards("/leaderboards/fight-the-landlord");

    expect(
      await screen.findByText(/more than 15 rounds this season yet/i),
    ).toBeInTheDocument();
  });

  it("has no Avg/rnd column for other games", async () => {
    renderLeaderboards("/leaderboards/texas-holdem");

    await screen.findByText("Delta");
    expect(
      screen.queryByRole("button", { name: "Avg/rnd" }),
    ).not.toBeInTheDocument();
  });

  it("persists Show $ from localStorage on mount", async () => {
    window.localStorage.setItem("mulberry.leaderboards.show-money", "true");
    renderLeaderboards();

    await screen.findByRole("columnheader", { name: "$" });

    expect(screen.getByRole("checkbox", { name: /show money/i })).toBeChecked();
  });

  it("writes Show $ preference to localStorage when toggled", async () => {
    const user = userEvent.setup();
    renderLeaderboards();

    await screen.findByRole("columnheader", { name: "Player" });

    await user.click(screen.getByRole("checkbox", { name: /show money/i }));

    expect(window.localStorage.getItem("mulberry.leaderboards.show-money")).toBe(
      "true",
    );
  });

  describe("players without a $ round", () => {
    const listedPlayers = async () => {
      const header = await screen.findByRole("columnheader", { name: "Player" });
      await screen.findAllByRole("cell", { name: "Alpha" });
      return within(header.closest("table")!)
        .getAllByRole("row")
        .slice(1)
        .map((row) =>
          within(row)
            .getAllByRole("cell")
            .slice(0, 2)
            .map((cell) => cell.textContent)
            .join(" "),
        );
    };
    const withMoneyPlayers = (...names: string[]) =>
      fetchLeaderboardsMock.mockResolvedValue({
        players: samplePlayers.map((player) => ({
          ...player,
          // Played for money but came out even: still listed.
          totalMoneyCents: 0,
          playedMoneyRound: names.includes(player.displayName),
        })),
        families: sampleFamilies,
      });
    const everyone = ["1 Alpha", "2 Bravo", "2 Charlie", "4 Delta"];

    it.each(["texas-holdem", "fight-the-landlord"])(
      "hides them on %s while Show $ is on, keeping ranks",
      async (gameType) => {
        withMoneyPlayers("Alpha", "Delta");
        const user = userEvent.setup();
        renderLeaderboards(`/leaderboards/${gameType}`);
        expect(await listedPlayers()).toEqual(everyone);

        await user.click(screen.getByRole("checkbox", { name: /show money/i }));
        expect(await listedPlayers()).toEqual(["1 Alpha", "4 Delta"]);
      },
    );

    it("lists everyone when nobody has a $ round", async () => {
      window.localStorage.setItem("mulberry.leaderboards.show-money", "true");
      withMoneyPlayers();
      renderLeaderboards("/leaderboards/texas-holdem");
      expect(await listedPlayers()).toEqual(everyone);
    });

    it("leaves other game types alone", async () => {
      window.localStorage.setItem("mulberry.leaderboards.show-money", "true");
      withMoneyPlayers("Alpha");
      renderLeaderboards("/leaderboards/dixit");
      expect(await listedPlayers()).toEqual(everyone);
    });
  });

  it("uses competition ranking by points regardless of table sort", async () => {
    const user = userEvent.setup();
    renderLeaderboards();

    const playerTable = (await screen.findByRole("columnheader", {
      name: "Player",
    })).closest("table")!;

    await user.click(
      within(playerTable).getByRole("button", { name: "Player" }),
    );

    const rows = within(playerTable).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);

    const getRankForName = (name: string) => {
      const row = rows.find((r) =>
        within(r).queryByText(name, { selector: "td" }),
      );
      expect(row).toBeTruthy();
      const cells = within(row!).getAllByRole("cell");
      return cells[0]!.textContent;
    };

    expect(getRankForName("Alpha")).toBe("1");
    expect(getRankForName("Bravo")).toBe("2");
    expect(getRankForName("Charlie")).toBe("2");
    expect(getRankForName("Delta")).toBe("4");
  });

  it("ranks families by points with competition ties", async () => {
    renderLeaderboards();

    const familyHeader = await screen.findByRole("columnheader", {
      name: "Family",
    });
    const familyTable = familyHeader.closest("table")!;

    const rows = within(familyTable).getAllByRole("row").slice(1);
    expect(rows).toHaveLength(4);

    const rankByFamily = (familyName: string) => {
      const row = rows.find((r) =>
        within(r).queryByText(familyName, { selector: "td" }),
      );
      expect(row).toBeTruthy();
      const cells = within(row!).getAllByRole("cell");
      return cells[0]!.textContent;
    };

    expect(rankByFamily("Family Top")).toBe("1");
    expect(rankByFamily("Family Tie A")).toBe("2");
    expect(rankByFamily("Family Tie B")).toBe("2");
    expect(rankByFamily("Family Low")).toBe("4");
  });

  it("passes applyMinRoundsFilter when viewing the active basketball season", async () => {
    fetchBasketballSeasonsMock.mockResolvedValue({
      seasons: [
        {
          id: 1,
          seasonNumber: 1,
          displayName: "Season 1",
          startsAt: "2024-01-01",
          endsAt: "2024-06-20",
          isActive: false,
          schemaVersion: 1,
        },
        {
          id: 2,
          seasonNumber: 2,
          displayName: "Season 2",
          startsAt: "2024-06-21",
          endsAt: "2024-12-20",
          isActive: true,
          schemaVersion: 1,
        },
      ],
      activeSeasonId: 2,
    });

    renderLeaderboards("/leaderboards/basketball");

    await screen.findByRole("columnheader", { name: "Player" });

    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenCalledWith(
        "basketball",
        expect.objectContaining({
          basketballSeasonId: 2,
          applyMinRoundsFilter: true,
        }),
      );
    });
  });

  it("passes applyMinRoundsFilter when viewing a past basketball season", async () => {
    fetchBasketballSeasonsMock.mockResolvedValue({
      seasons: [
        {
          id: 1,
          seasonNumber: 1,
          displayName: "Season 1",
          startsAt: "2024-01-01",
          endsAt: "2024-06-20",
          isActive: false,
          schemaVersion: 1,
        },
        {
          id: 2,
          seasonNumber: 2,
          displayName: "Season 2",
          startsAt: "2024-06-21",
          endsAt: "2024-12-20",
          isActive: true,
          schemaVersion: 1,
        },
      ],
      activeSeasonId: 2,
    });

    const user = userEvent.setup();
    renderLeaderboards("/leaderboards/basketball");

    await screen.findByRole("columnheader", { name: "Player" });

    // Wait for initial active-season fetch.
    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenCalledWith(
        "basketball",
        expect.objectContaining({ applyMinRoundsFilter: true }),
      );
    });

    // Switch to season 1 (past).
    await user.selectOptions(
      screen.getByRole("combobox", { name: /season/i }),
      "1",
    );

    await waitFor(() => {
      const calls = fetchLeaderboardsMock.mock.calls;
      const lastCall = calls[calls.length - 1]!;
      const opts = lastCall[1] as { applyMinRoundsFilter?: boolean } | undefined;
      expect(opts?.applyMinRoundsFilter).toBe(true);
    });
  });

  it("scopes the Fight the Landlord leaderboard to the current calendar-year season", async () => {
    renderLeaderboards("/leaderboards/fight-the-landlord");

    await screen.findByRole("columnheader", { name: "Player" });
    expect(
      await screen.findByText(/New season starts on January 1, 2027/),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenCalledWith(
        "fight-the-landlord",
        expect.objectContaining({
          calendarSeasonId: 2026,
          applyMinRoundsFilter: true,
          minRounds: 15,
        }),
      );
    });
  });

  it("shows a past Fight the Landlord season when picked", async () => {
    const user = userEvent.setup();
    renderLeaderboards("/leaderboards/fight-the-landlord");

    const picker = await screen.findByRole("combobox", { name: /season/i });
    await waitFor(() => {
      expect(
        within(picker).getByRole("option", { name: "2026 Season (current)" }),
      ).toBeInTheDocument();
    });
    await user.selectOptions(picker, "2025");

    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenLastCalledWith(
        "fight-the-landlord",
        expect.objectContaining({ calendarSeasonId: 2025 }),
      );
    });
    expect(screen.getByText("Viewing 2025 Season")).toBeInTheDocument();
  });

  it("scopes the Texas Hold'em leaderboard to a season, with no minimum rounds", async () => {
    const user = userEvent.setup();
    renderLeaderboards("/leaderboards/texas-holdem");

    expect(
      await screen.findByText(/New season starts on January 1, 2028/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenLastCalledWith("texas-holdem", {
        calendarSeasonId: 2027,
        applyMinRoundsFilter: false,
      });
    });

    await user.selectOptions(
      screen.getByRole("combobox", { name: /season/i }),
      "2026",
    );
    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenLastCalledWith(
        "texas-holdem",
        expect.objectContaining({ calendarSeasonId: 2026 }),
      );
    });
    expect(screen.getByText("Viewing 2026 Season")).toBeInTheDocument();
    expect(fetchFtlSeasonsMock).not.toHaveBeenCalled();
  });

  it("has no All leaderboard and opens on basketball", async () => {
    renderLeaderboards("/leaderboards");
    await screen.findByRole("columnheader", { name: "Player" });
    expect(
      screen.queryByRole("button", { name: "All" }),
    ).not.toBeInTheDocument();
    await waitFor(() => {
      expect(fetchLeaderboardsMock).toHaveBeenCalledWith(
        "basketball",
        expect.anything(),
      );
    });
    expect(fetchLeaderboardsMock).not.toHaveBeenCalledWith(
      "all",
      expect.anything(),
    );
    expect(fetchLeaderboardsMock).not.toHaveBeenCalledWith("all", undefined);
    expect(fetchFtlSeasonsMock).not.toHaveBeenCalled();
  });
});
