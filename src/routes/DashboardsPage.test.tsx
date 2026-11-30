import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchBasketballDashboardData,
  fetchBasketballSeasons,
  fetchFtlDashboardData,
  fetchFtlSeasons,
} from "../lib/api/read";
import { buildFtlSeasons } from "../features/ftl/seasons";
import {
  NBA_COMP_ANCHOR_STORAGE_KEY,
  NBA_COMPARISON_SECTION_TITLE,
} from "../features/dashboards/basketball/constants";
import { AdminSessionProvider } from "../features/admin/AdminSessionContext";
import { copy } from "../features/ui/copy";
import { DashboardsPage } from "./DashboardsPage";

vi.mock("../lib/api/read", () => ({
  fetchBasketballDashboardData: vi.fn(),
  fetchBasketballSeasons: vi.fn(),
  fetchFtlDashboardData: vi.fn(),
  fetchFtlSeasons: vi.fn(),
}));

const fetchBasketballDashboardDataMock = vi.mocked(fetchBasketballDashboardData);
const fetchBasketballSeasonsMock = vi.mocked(fetchBasketballSeasons);
const fetchFtlDashboardDataMock = vi.mocked(fetchFtlDashboardData);
const fetchFtlSeasonsMock = vi.mocked(fetchFtlSeasons);

const mockSeasonsPayload = {
  seasons: [
    {
      id: 1,
      seasonNumber: 1,
      displayName: "Season 1",
      startsAt: "1970-01-01T00:00:00.000Z",
      endsAt: "2026-06-21T07:00:00.000Z",
      isActive: true,
      schemaVersion: 1,
    },
  ],
  activeSeasonId: 1,
};

function renderDashboardsPage() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AdminSessionProvider>
        <MemoryRouter>
          <DashboardsPage />
        </MemoryRouter>
      </AdminSessionProvider>
    </QueryClientProvider>,
  );
}

describe("DashboardsPage", () => {
  beforeEach(() => {
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(NBA_COMP_ANCHOR_STORAGE_KEY);
    }
    fetchBasketballSeasonsMock.mockResolvedValue(mockSeasonsPayload);
  });

  it("renders basketball sections and jump chips", async () => {
    fetchBasketballDashboardDataMock.mockResolvedValue({
      seasonId: 1,
      players: [
        { id: 1, displayName: "A", familyId: "f1" },
        { id: 2, displayName: "B", familyId: "f2" },
        { id: 3, displayName: "C", familyId: "f3" },
        { id: 4, displayName: "D", familyId: "f4" },
      ],
      rounds: Array.from({ length: 24 }).map((_, idx) => ({
        roundId: `r-${idx + 1}`,
        gameId: "g-1",
        roundNumber: idx + 1,
        createdAt: `2026-02-${String((idx % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
        teamAPlayerIds: [1, 2],
        teamBPlayerIds: [3, 4],
        scoreTeamA: idx % 2 === 0 ? 11 : 8,
        scoreTeamB: idx % 2 === 0 ? 8 : 11,
      })),
      roundEntries: Array.from({ length: 24 }).flatMap((_, idx) => {
        const roundId = `r-${idx + 1}`;
        const aWon = idx % 2 === 0;
        return [
          { roundId, playerId: 1, pointDelta: aWon ? 1 : -1 },
          { roundId, playerId: 2, pointDelta: aWon ? 1 : -1 },
          { roundId, playerId: 3, pointDelta: aWon ? -1 : 1 },
          { roundId, playerId: 4, pointDelta: aWon ? -1 : 1 },
        ];
      }),
      ghostPlayerIds: [],
    });

    renderDashboardsPage();

    expect(
      await screen.findByRole("heading", { name: NBA_COMPARISON_SECTION_TITLE }),
    ).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Player" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Pro match" })).toBeInTheDocument();
    expect(screen.getByRole("columnheader", { name: "Fit" })).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Best / Worst Combos" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: copy.dashboards.back })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Pro match" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Upset Machine" })).toBeInTheDocument();
    expect(screen.getByText(/New season starts on/i)).toBeInTheDocument();
  });

  it("never renders a ghost player in the basketball dashboard", async () => {
    // Ghost 64 fills in on team A for half the season. It is absent from
    // `players` (the fetcher already excludes ghosts there) but still named by
    // the round rosters and entries — the shape that used to render a "player"
    // called 64 in every ranked section.
    const ghostId = 64;
    fetchBasketballDashboardDataMock.mockResolvedValue({
      seasonId: 1,
      players: [
        { id: 1, displayName: "Alice", familyId: "f1" },
        { id: 2, displayName: "Bob", familyId: "f2" },
        { id: 3, displayName: "Cara", familyId: "f3" },
        { id: 4, displayName: "Duke", familyId: "f4" },
      ],
      rounds: Array.from({ length: 24 }).map((_, idx) => ({
        roundId: `r-${idx + 1}`,
        gameId: "g-1",
        roundNumber: idx + 1,
        createdAt: `2026-02-${String((idx % 28) + 1).padStart(2, "0")}T10:00:00.000Z`,
        teamAPlayerIds: idx % 2 === 0 ? [1, 2, ghostId] : [1, 2],
        teamBPlayerIds: [3, 4],
        scoreTeamA: idx % 2 === 0 ? 11 : 8,
        scoreTeamB: idx % 2 === 0 ? 8 : 11,
      })),
      roundEntries: Array.from({ length: 24 }).flatMap((_, idx) => {
        const roundId = `r-${idx + 1}`;
        const aWon = idx % 2 === 0;
        return [
          { roundId, playerId: 1, pointDelta: aWon ? 1 : -1 },
          { roundId, playerId: 2, pointDelta: aWon ? 1 : -1 },
          { roundId, playerId: 3, pointDelta: aWon ? -1 : 1 },
          { roundId, playerId: 4, pointDelta: aWon ? -1 : 1 },
          ...(idx % 2 === 0
            ? [{ roundId, playerId: ghostId, pointDelta: 0 }]
            : []),
        ];
      }),
      ghostPlayerIds: [ghostId],
    });

    const { container } = renderDashboardsPage();

    expect(
      await screen.findByRole("heading", { name: "Best / Worst Combos" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Alice").length).toBeGreaterThan(0);
    expect(container.textContent).not.toContain(String(ghostId));
  });

  it("shows an error state when data fetch fails", async () => {
    fetchBasketballDashboardDataMock.mockRejectedValue(new Error("dashboard failed"));

    renderDashboardsPage();

    expect(await screen.findByText("dashboard failed")).toBeInTheDocument();
  });

  it("scopes the Fight the Landlord dashboard to the picked calendar-year season", async () => {
    fetchFtlSeasonsMock.mockResolvedValue(
      buildFtlSeasons("2025-03-01T20:00:00Z", new Date("2026-11-30T20:00:00Z")),
    );
    fetchFtlDashboardDataMock.mockResolvedValue({
      players: [],
      rounds: [],
      roundEntries: [],
      ghostPlayerIds: [],
    });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const user = userEvent.setup();
    render(
      <QueryClientProvider client={queryClient}>
        <AdminSessionProvider>
          <MemoryRouter initialEntries={["/dashboards/ftl"]}>
            <Routes>
              <Route path="/dashboards/:dashboardType" element={<DashboardsPage />} />
            </Routes>
          </MemoryRouter>
        </AdminSessionProvider>
      </QueryClientProvider>,
    );

    await waitFor(() => {
      expect(fetchFtlDashboardDataMock).toHaveBeenCalledWith(2026);
    });
    expect(
      await screen.findByText(/New season starts on January 1, 2027/),
    ).toBeInTheDocument();

    await user.selectOptions(
      await screen.findByRole("combobox", { name: /season/i }),
      "2025",
    );
    await waitFor(() => {
      expect(fetchFtlDashboardDataMock).toHaveBeenLastCalledWith(2025);
    });
    expect(await screen.findByText("Viewing 2025 Season")).toBeInTheDocument();
  });
});
