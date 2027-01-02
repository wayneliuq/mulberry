import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import { AdminSessionProvider } from "../features/admin/AdminSessionContext";
import { FailedEditsBanner } from "../features/ui/FailedEditsBanner";
import { adminWrite, verifyAdminPassword } from "../lib/api/admin";
import { fetchPlayers } from "../lib/api/read";
import { resetEditsForTests } from "../lib/optimistic/pendingEdits";
import { AdminConsolePage } from "./AdminConsolePage";

vi.mock("../lib/api/read", () => ({ fetchPlayers: vi.fn() }));
vi.mock("../lib/api/admin", () => ({
  verifyAdminPassword: vi.fn(),
  adminWrite: vi.fn(),
}));

const adminWriteMock = vi.mocked(adminWrite);

const players = [
  { id: 1, displayName: "Zoe", familyId: "f1", familyName: "Reed", isScoreNeutralHidden: false },
  { id: 2, displayName: "Ann", familyId: null, familyName: null, isScoreNeutralHidden: false },
  { id: 3, displayName: "Moe", familyId: null, familyName: null, isScoreNeutralHidden: true },
];

function renderAdmin({ signedIn = true, path = "/admin" } = {}) {
  if (signedIn) {
    window.localStorage.setItem("mulberry.admin-password", "pw");
  }
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <AdminSessionProvider>
        <MemoryRouter initialEntries={[path]}>
          <FailedEditsBanner />
          <AdminConsolePage />
        </MemoryRouter>
      </AdminSessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

const rowNames = () =>
  within(screen.getByRole("list"))
    .getAllByRole("button")
    .map((row) => row.querySelector("strong")?.textContent);

async function openPlayer(user: ReturnType<typeof userEvent.setup>, name: RegExp) {
  await screen.findByRole("button", { name: "Add player" });
  await user.click(await screen.findByRole("button", { name }));
  return within(screen.getByRole("dialog", { name: "Edit player" }));
}

const sentWrites = () =>
  adminWriteMock.mock.calls.map(([{ password: _password, ...write }]) => write);

describe("AdminConsolePage", () => {
  beforeEach(() => {
    vi.mocked(fetchPlayers).mockResolvedValue(players);
    vi.mocked(verifyAdminPassword).mockResolvedValue(undefined);
    adminWriteMock.mockReset();
    adminWriteMock.mockResolvedValue({});
    resetEditsForTests();
  });

  afterEach(() => {
    window.localStorage.clear();
  });

  it("lists players A to Z, re-sorts, and searches names and families", async () => {
    const user = renderAdmin();
    await screen.findByText("3 players");
    expect(rowNames()).toEqual(["Ann", "Moe", "Zoe"]);

    await user.selectOptions(screen.getByLabelText("Sort players"), "By ID");
    expect(rowNames()).toEqual(["Zoe", "Ann", "Moe"]);

    await user.type(screen.getByLabelText("Search players"), "reed");
    expect(rowNames()).toEqual(["Zoe"]);
    expect(screen.getByText("1 of 3 players")).toBeInTheDocument();
  });

  it("saves only the fields that changed and keeps the family", async () => {
    const user = renderAdmin();
    const sheet = await openPlayer(user, /^Zoe/);
    expect(sheet.getByLabelText("Family (optional)")).toHaveValue("Reed");

    await user.clear(sheet.getByLabelText("Name"));
    await user.type(sheet.getByLabelText("Name"), "Zoey");
    await user.click(sheet.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(adminWriteMock).toHaveBeenCalled());
    expect(sentWrites()).toEqual([
      { action: "rename_player", playerId: 1, displayName: "Zoey" },
    ]);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("saves name, family and ghost together, and clears a family", async () => {
    const user = renderAdmin();
    const sheet = await openPlayer(user, /^Zoe/);
    await user.type(sheet.getByLabelText("Name"), "y");
    await user.clear(sheet.getByLabelText("Family (optional)"));
    await user.click(sheet.getByRole("checkbox"));
    await user.click(sheet.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(adminWriteMock).toHaveBeenCalledTimes(3));
    expect(sentWrites()).toEqual([
      { action: "rename_player", playerId: 1, displayName: "Zoey" },
      { action: "set_player_family", playerId: 1, familyName: null },
      {
        action: "toggle_player_score_neutral_hidden",
        playerId: 1,
        isScoreNeutralHidden: true,
      },
    ]);
  });

  it("deletes only after a second tap", async () => {
    const user = renderAdmin();
    const sheet = await openPlayer(user, /^Ann/);
    await user.click(sheet.getByRole("button", { name: "Delete player" }));
    expect(adminWriteMock).not.toHaveBeenCalled();
    await user.click(sheet.getByRole("button", { name: "Delete" }));

    await waitFor(() =>
      expect(sentWrites()).toEqual([{ action: "delete_player", playerId: 2 }]),
    );
  });

  it("adds a player, and gives the typed name back if it fails", async () => {
    adminWriteMock.mockRejectedValue(new Error("Name taken"));
    const user = renderAdmin();
    await user.click(await screen.findByRole("button", { name: "Add player" }));
    const sheet = within(screen.getByRole("dialog"));
    await user.type(sheet.getByLabelText("Name"), "Bea");
    await user.type(sheet.getByLabelText("Family (optional)"), "Lane");
    await user.click(sheet.getByRole("button", { name: "Add player" }));

    expect(await screen.findByText(/Name taken/)).toBeInTheDocument();
    expect(sentWrites()).toEqual([
      { action: "create_player", displayName: "Bea", familyName: "Lane" },
    ]);
    await user.click(screen.getByRole("button", { name: "Add player" }));
    expect(screen.getByLabelText("Name")).toHaveValue("Bea");
  });

  it("is read-only until signed in, and signs in from the page", async () => {
    const user = renderAdmin({ signedIn: false });
    expect(await screen.findByRole("button", { name: /^Ann/ })).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Add player" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Sign in" }));
    await user.type(screen.getByLabelText("Admin password"), "pw");
    await user.click(screen.getByRole("button", { name: "Unlock editing" }));

    expect(await screen.findByRole("button", { name: "Add player" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("starts a season from Tools only after confirming, and signs out", async () => {
    const user = renderAdmin({ path: "/admin?tab=tools" });
    await screen.findByRole("button", { name: /^Sign out/ });
    expect(screen.getByRole("link", { name: /Agent CLI help/ })).toHaveAttribute(
      "href",
      "/admin/agent-cli",
    );

    await user.click(screen.getByRole("button", { name: /Start next basketball season/ }));
    expect(adminWriteMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Start season" }));
    await screen.findByText("New season started");
    expect(sentWrites()).toEqual([
      { action: "rollover_basketball_season", force: true },
    ]);

    await user.click(screen.getByRole("button", { name: /^Sign out/ }));
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
  });
});
