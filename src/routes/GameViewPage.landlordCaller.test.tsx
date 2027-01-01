import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSessionProvider } from "../features/admin/AdminSessionContext";
import { adminWrite, verifyAdminPassword } from "../lib/api/admin";
import {
  fetchBasketballSeasons,
  fetchGameDetails,
  fetchPlayerRoundCountsByGameType,
  fetchPlayers,
  syncBasketballSeasonActive,
} from "../lib/api/read";
import { GameViewPage } from "./GameViewPage";

vi.mock("../lib/api/read", () => ({
  fetchBasketballRoundHistory: vi.fn(),
  fetchBasketballSeasons: vi.fn(),
  fetchGameDetails: vi.fn(),
  fetchPlayerRoundCountsByGameType: vi.fn(),
  fetchPlayers: vi.fn(),
  syncBasketballSeasonActive: vi.fn(),
}));
vi.mock("../lib/api/admin", () => ({
  adminWrite: vi.fn(),
  verifyAdminPassword: vi.fn(),
}));

const adminWriteMock = vi.mocked(adminWrite);
const names = ["Ann", "Ben", "Cal", "Dee"];

async function openRoundForm(now: string) {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AdminSessionProvider>
        <MemoryRouter initialEntries={["/games/game-1"]}>
          <Routes>
            <Route path="/games/:gameId" element={<GameViewPage />} />
          </Routes>
        </MemoryRouter>
      </AdminSessionProvider>
    </QueryClientProvider>,
  );
  const open = await screen.findByRole("button", { name: /new round/i });
  await waitFor(() => expect(open).toBeEnabled());
  await user.click(open);
  return user;
}

const plus = (name: string) =>
  screen.getByRole("button", { name: `Increase landlord side selections for ${name}` });
const tick = (name: string) =>
  screen.getByRole("checkbox", { name: `${name} called Landlord` });

describe("GameViewPage: who called Landlord", () => {
  beforeEach(() => {
    window.localStorage.setItem("mulberry.admin-password", "test-password");
    vi.mocked(verifyAdminPassword).mockResolvedValue(undefined);
    vi.mocked(fetchBasketballSeasons).mockResolvedValue({ seasons: [], activeSeasonId: 1 });
    vi.mocked(syncBasketballSeasonActive).mockResolvedValue(1);
    vi.mocked(fetchPlayerRoundCountsByGameType).mockResolvedValue(new Map());
    vi.mocked(fetchPlayers).mockResolvedValue([]);
    vi.mocked(fetchGameDetails).mockResolvedValue({
      id: "game-1",
      displayName: "Cards",
      gameTypeId: "fight-the-landlord",
      status: "open",
      pointBasis: 1,
      moneyPerPointCents: 0,
      createdAt: "2027-01-02T00:00:00.000Z",
      updatedAt: "2027-01-02T00:00:00.000Z",
      endedAt: null,
      players: names.map((displayName, index) => ({
        gamePlayerId: `gp-${index + 1}`,
        playerId: index + 1,
        displayName,
        familyId: null,
        joinOrder: index + 1,
        isLocked: false,
        isScoreNeutralHidden: false,
        total: 0,
      })),
      rounds: [],
      settlement: null,
      basketballTeamPresets: [],
    });
    adminWriteMock.mockReset();
    adminWriteMock.mockResolvedValue({});
  });
  afterEach(() => vi.useRealTimers());

  it("ticks the first +1, allows one tick at a time, and saves it", async () => {
    const user = await openRoundForm("2027-01-02T20:00:00Z");
    expect(tick("Ben")).toBeDisabled();

    await user.click(plus("Ben"));
    await user.click(plus("Ann"));
    expect(tick("Ben")).toBeChecked();
    expect(tick("Ann")).not.toBeChecked();

    await user.click(tick("Ann"));
    expect(tick("Ann")).toBeChecked();
    expect(tick("Ben")).not.toBeChecked();

    await user.click(screen.getByRole("button", { name: "Save round" }));
    await waitFor(() => expect(adminWriteMock).toHaveBeenCalled());
    expect(adminWriteMock.mock.calls[0]![0]).toMatchObject({
      action: "create_round",
      metadata: { landlordCallerId: 1, landlordSideSelections: [1, 2] },
    });
  });

  it("does not ask or record it in the 2026 season", async () => {
    const user = await openRoundForm("2027-01-01T05:00:00Z");
    expect(screen.queryByRole("checkbox", { name: /called Landlord/ })).toBeNull();
    await user.click(plus("Ben"));
    await user.click(screen.getByRole("button", { name: "Save round" }));
    await waitFor(() => expect(adminWriteMock).toHaveBeenCalled());
    const [payload] = adminWriteMock.mock.calls[0]!;
    expect((payload as unknown as { metadata: object }).metadata).not.toHaveProperty("landlordCallerId");
  });
});
