import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AdminSessionProvider } from "../features/admin/AdminSessionContext";
import { FailedEditsBanner } from "../features/ui/FailedEditsBanner";
import { copy } from "../features/ui/copy";
import { adminWrite, verifyAdminPassword } from "../lib/api/admin";
import {
  fetchGameDetails,
  fetchPlayerRoundCountsByGameType,
  fetchPlayers,
} from "../lib/api/read";
import type { GameDetails } from "../lib/api/types";
import { resetEditsForTests } from "../lib/optimistic/pendingEdits";
import { GameViewPage } from "./GameViewPage";

vi.mock("../lib/api/read", () => ({
  fetchBasketballRoundHistory: vi.fn(),
  fetchBasketballSeasons: vi.fn(),
  fetchGameDetails: vi.fn(),
  fetchPlayerRoundCountsByGameType: vi.fn(),
  fetchPlayers: vi.fn(),
}));
vi.mock("../lib/api/admin", () => ({
  adminWrite: vi.fn(),
  verifyAdminPassword: vi.fn(),
}));

const names = ["Ann", "Ben", "Cam"];

/** What the pretend server has; the page reloads it after each write. */
let server: GameDetails;

/** A write the test answers by hand. */
function holdNextWrite() {
  let settle!: { resolve: (value: unknown) => void; reject: (e: Error) => void };
  vi.mocked(adminWrite).mockImplementationOnce(
    () =>
      new Promise((resolve, reject) => {
        settle = { resolve, reject };
      }),
  );
  return {
    resolve: (value: unknown) => settle.resolve(value),
    reject: (message: string) => settle.reject(new Error(message)),
  };
}

async function openGame() {
  const user = userEvent.setup();
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AdminSessionProvider>
        <FailedEditsBanner />
        <MemoryRouter initialEntries={["/games/game-1"]}>
          <Routes>
            <Route path="/games/:gameId" element={<GameViewPage />} />
          </Routes>
        </MemoryRouter>
      </AdminSessionProvider>
    </QueryClientProvider>,
  );
  const newRound = await screen.findByRole("button", { name: /new round/i });
  await waitFor(() => expect(newRound).toBeEnabled());
  return user;
}

async function enterRound(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /new round/i }));
  await user.click(screen.getByRole("button", { name: /increase ann/i }));
  await user.click(screen.getByRole("button", { name: /save round/i }));
}

describe("GameViewPage: edits show before the server replies", () => {
  beforeEach(() => {
    resetEditsForTests();
    window.localStorage.setItem("mulberry.admin-password", "test-password");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(verifyAdminPassword).mockResolvedValue(undefined);
    vi.mocked(fetchPlayerRoundCountsByGameType).mockResolvedValue(new Map());
    vi.mocked(fetchPlayers).mockResolvedValue([]);
    vi.mocked(adminWrite).mockReset();
    server = {
      id: "game-1",
      displayName: "Cards",
      gameTypeId: "texas-holdem",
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
      rounds: [
        {
          id: "round-1",
          roundNumber: 1,
          createdAt: "2027-01-02T00:00:00.000Z",
          summaryText: "First",
          entries: [],
        },
      ],
      settlement: null,
    };
    vi.mocked(fetchGameDetails).mockImplementation(async () => server);
  });

  it("shows a new round while it saves, then the server's copy, once", async () => {
    const user = await openGame();
    const write = holdNextWrite();
    await enterRound(user);

    expect(await screen.findByText("Round 2")).toBeInTheDocument();
    expect(screen.getByText("Saving…")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Delete round 2" })).toBeDisabled();
    expect(screen.getByRole("button", { name: copy.gameView.settle })).toBeDisabled();
    expect(screen.queryByRole("button", { name: /save round/i })).toBeNull();

    server = {
      ...server,
      rounds: [
        { ...server.rounds[0]!, id: "round-2", roundNumber: 2 },
        ...server.rounds,
      ],
    };
    write.resolve({ roundId: "round-2" });

    await waitFor(() => expect(screen.queryByText("Saving…")).toBeNull());
    await waitFor(() => expect(fetchGameDetails).toHaveBeenCalledTimes(2));
    expect(screen.getAllByText(/^Round \d$/)).toHaveLength(2);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: copy.gameView.settle })).toBeEnabled(),
    );
  });

  it("takes a round that failed back off, says so, and keeps what was typed", async () => {
    const user = await openGame();
    const write = holdNextWrite();
    await enterRound(user);
    expect(await screen.findByText("Round 2")).toBeInTheDocument();

    write.reject("Cannot add a round to a settled game.");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      /Not saved: New round in Cards.*settled game/,
    );
    expect(screen.queryByText("Round 2")).toBeNull();
    expect(screen.getByRole("button", { name: /save round/i })).toBeEnabled();
    expect(screen.getAllByRole("spinbutton")[0]).toHaveValue(1);
  });

  it("removes a deleted round at once and undoes only that edit if it fails", async () => {
    const user = await openGame();
    const deletion = holdNextWrite();
    const lock = holdNextWrite();
    await user.click(screen.getByRole("button", { name: "Delete round 1" }));
    await user.click(screen.getByRole("button", { name: "Lock Ben" }));
    await waitFor(() => expect(screen.queryByText("Round 1")).toBeNull());
    expect(screen.getByRole("button", { name: "Unlock Ben" })).toBeInTheDocument();
    // Sent one at a time, in order.
    expect(adminWrite).toHaveBeenCalledTimes(1);

    deletion.reject("Undo settlement before deleting rounds from this game.");

    expect(await screen.findByText("Round 1")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Unlock Ben" })).toBeInTheDocument();
    await waitFor(() => expect(adminWrite).toHaveBeenCalledTimes(2));
    lock.resolve({});
  });
});
