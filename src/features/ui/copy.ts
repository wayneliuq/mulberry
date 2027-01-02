/** Centralized user-facing copy (Material sentence case, verb-first actions). */
export const copy = {
  app: {
    name: "Mulberry",
  },
  nav: {
    games: "Games",
    leaderboards: "Leaderboards",
    dashboards: "Dashboards",
    admin: "Admin",
  },
  editMode: {
    viewOnly: "View only",
    editing: "Editing",
    unlock: "Unlock editing",
    signOut: "Sign out",
    passwordLabel: "Admin password",
    passwordPlaceholder: "Enter password",
    checkingSession: "Checking saved session…",
    signedIn: "You can edit scores and settings",
    adminLocked: "Sign in on Games to unlock admin tools",
  },
  games: {
    eyebrow: "Games",
    title: "Games",
    previousPage: "Previous",
    nextPage: "Next",
    pageStatus: (page: number, total: number) => `Page ${page} of ${total}`,
    newGame: "New game",
    createGame: "Create game",
    cancel: "Cancel",
    emptyAll: "No games yet. Create the first one while editing.",
    emptyFilter: "No games for this type.",
    loading: "Loading games…",
    deleteConfirm:
      "Delete this game? Leaderboard stats from its rounds will be removed.",
  },
  gameView: {
    savingRound: "Saving…",
    playerStillSaving:
      "A player you just added is still being saved. Try again in a moment.",
    back: "Back to games",
    settled: "Settled",
    readOnly: "View only",
    editing: "Editing",
    newRound: "New round",
    addPlayers: "Add players",
    addGhost: "+ Ghost",
    addGhostHint:
      "Add a one-time fill-in player. Ghosts always score 0 and never appear on leaderboards.",
    settings: "Settings",
    exportScores: "Export",
    exporting: "Exporting…",
    exportFailed: "Could not export the scores.",
    saveSettings: "Save",
    roster: "Roster",
    history: "Round history",
    historyOrder: "Newest first",
    noRounds: "No rounds yet.",
    settle: "Settle game",
    undoSettlement: "Undo settlement",
    settlementEyebrow: "Settlement",
    settlementUndoConfirm: "Undo this settlement and reopen the game?",
    settleConfirmNoMoney: "End this game and mark as settled? (No money to exchange.)",
    settleConfirm: "End this game and calculate settlement?",
    pickTeams: "Pick teams",
    pickTeamsConfirm: "Pick teams",
    basketballTeamCountLabel: "Number of teams",
    pickTeamsDialogHelp: (playerCount: number) =>
      `Split the ${playerCount} unlocked ${playerCount === 1 ? "player" : "players"} into balanced teams.`,
    /** Team sizes are always within one of each other — see `basketballTeamSizes`. */
    pickTeamsSizePreview: (sizes: number[]) =>
      `Teams of ${sizes.join(" · ")}`,
    pickTeamsNeedPlayers: (teamCount: number) =>
      `Unlock at least ${teamCount} players to pick ${teamCount} teams.`,
    basketballRoundHelp: (teamCount: number) =>
      teamCount > 2
        ? `Assign players across Teams A–${String.fromCharCode(64 + teamCount)}, choose which two play this round, enter scores, then submit. Teams sitting out score nothing. Point deltas scale by game length and margin (capped at 2×).`
        : "Assign players to Team A or B, enter scores, then submit. Point deltas scale by game length and margin (capped at 2×). Use Pick teams to split into up to 6 teams.",
    basketballMatchupNeedsBothTeams: (matchup: {
      home: string;
      away: string;
    }) =>
      `Put at least one unlocked player on Team ${matchup.home} and Team ${matchup.away}.`,
    basketballManualHelp: (matchup: { home: string; away: string }) =>
      `Manual points for Team ${matchup.home} / Team ${matchup.away} players only. These rounds do not affect basketball rating predictions.`,
    pickTeamsHistoryLoading: "Loading season ratings…",
    pickTeamsTooManyPlayers: "Too many unlocked players to auto-balance (max 12).",
    pickTeamsFailed: "Could not balance teams for this roster.",
    lineupsLoading: "Loading lineups…",
    lineupsEmpty: "No lineups picked yet — tap Pick teams to make lineup A.",
    lineupClearedLive: "Teams edited — no longer matches a picked lineup",
  },
  failedEdits: {
    notSaved: (label: string, message: string) =>
      `Not saved: ${label}. ${message.replace(/\.$/, "")}. Check what is on screen before entering it again.`,
    dismiss: "Dismiss",
  },
  leaderboards: {
    eyebrow: "Leaderboards",
    title: "Standings",
    showMoney: "Show money",
    winRate: "Win rate",
    avgPerRound: "Avg/rnd",
    avgPerRoundNote:
      "Avg/rnd is average points per round, not counting See Bottom Card payments.",
    loading: "Loading standings…",
    familiesEyebrow: "Families",
    familiesEmpty:
      "Families appear when at least two players share a family name.",
    emptyPlayers: "No standings for this filter yet.",
    emptyFtlPlayers: (minRounds: number) =>
      `No one has played more than ${minRounds} rounds this season yet. Players show up here once they do.`,
  },
  dashboards: {
    eyebrow: "Dashboards",
    title: "Basketball analytics",
    subtitle: "Season stats from recorded rounds",
    back: "Back to leaderboards",
    jump: "Jump to section",
    loading: "Loading dashboard…",
    roundsAnalyzed: (n: number) => `${n} rounds analyzed`,
  },
  admin: {
    tabsLabel: "Admin sections",
    playersTab: "Players",
    toolsTab: "Tools",
    viewOnlyNote: "View only. Sign in to make changes.",
    signIn: "Sign in",
    signInDetail: "Unlock editing with the admin password",
    searchPlaceholder: "Search name or family",
    playerCount: (shown: number, total: number) =>
      shown === total ? `${total} players` : `${shown} of ${total} players`,
    sortLabel: "Sort players",
    sortNameAsc: "A to Z",
    sortNameDesc: "Z to A",
    sortId: "By ID",
    noMatches: "No players match that search.",
    noPlayers: "No players yet.",
    addPlayer: "Add player",
    editPlayer: "Edit player",
    name: "Name",
    namePlaceholder: "Player name",
    family: "Family (optional)",
    noFamily: "No family",
    ghost: "Ghost player",
    ghostTag: "Ghost",
    ghostHint: "Always 0 points, hidden from leaderboards",
    deletePlayer: "Delete player",
    deleteConfirm: (name: string) =>
      `Delete ${name}? This will deactivate the player and remove them from player lists.`,
    keepPlayer: "Keep",
    confirmDelete: "Delete",
    seasonsGroup: "Seasons",
    startSeason: "Start next basketball season",
    startSeasonDetail: "Ends the current season",
    startSeasonTitle: "Start next basketball season?",
    startSeasonConfirm:
      "This ends the current basketball season now and starts the next one. It can't be undone here.",
    startSeasonAction: "Start season",
    seasonStarted: "New season started",
    accessGroup: "Access",
    agentCliLink: "Agent CLI help",
  },
  agentCli: {
    eyebrow: "Admin",
    title: "Agent CLI",
    subtitle: "Run Mulberry from a terminal or an AI agent",
    back: "Back to admin",
    fullReference: "Full command reference (docs/agent-cli.md)",
  },
  common: {
    done: "Done",
    save: "Save",
    cancel: "Cancel",
    add: "Add",
    close: "Close",
    loading: "Loading…",
  },
  addPlayers: {
    title: "Add players",
    searchPlaceholder: "Search players",
    allInGame: "All players are already in this game.",
    noSearchMatch: "No players match your search.",
    addSelected: "Add",
  },
} as const;

export type PageTitleKey =
  | "games"
  | "leaderboards"
  | "dashboards"
  | "admin"
  | "game";

export function pageTitleForPath(pathname: string): PageTitleKey {
  if (pathname.startsWith("/games/")) return "game";
  if (pathname.startsWith("/leaderboards")) return "leaderboards";
  if (pathname.startsWith("/dashboards")) return "dashboards";
  if (pathname.startsWith("/admin")) return "admin";
  return "games";
}

export function pageTitleLabel(key: PageTitleKey): string {
  switch (key) {
    case "games":
      return copy.nav.games;
    case "leaderboards":
      return copy.nav.leaderboards;
    case "dashboards":
      return copy.nav.dashboards;
    case "admin":
      return copy.nav.admin;
    case "game":
      return "Game";
  }
}
