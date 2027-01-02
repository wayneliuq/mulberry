import {
  type Dispatch,
  type SetStateAction,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";
import { useAdminSession } from "../features/admin/AdminSessionContext";
import { BasketballSeasonToolbar } from "../features/basketball/BasketballSeasonToolbar";
import { BasketballPickedTeamsPanel } from "../features/basketball/BasketballPickedTeamsPanel";
import { BasketballPickTeamsDialog } from "../features/basketball/BasketballPickTeamsDialog";
import { BasketballLineupRow } from "../features/basketball/BasketballLineupRow";
import { BasketballTeamPickerSection } from "../features/basketball/BasketballTeamPickerSection";
import { basketballLineupApplication } from "../features/basketball/basketballLineups";
import {
  assignmentsClampedToTeamCount,
  basketballMatchupRosters,
  basketballMatchupWithSide,
  basketballTeamLetters,
  clampBasketballTeamCount,
  DEFAULT_BASKETBALL_MATCHUP,
  MIN_BASKETBALL_TEAM_COUNT,
  normalizeBasketballMatchup,
  type BasketballMatchup,
  type BasketballTeamChoice,
  type BasketballTeamLetter,
} from "../features/basketball/basketballTeams";
import { useBasketballSeasons } from "../features/basketball/useBasketballSeasons";
import {
  setLandlordSelection,
  tracksLandlordCallerAt,
} from "../features/ftl/landlordCaller";
import { FTL_SEE_BOTTOM_CARD_COST } from "../features/game-types/fightTheLandlord";
import { getGameTypeOption } from "../features/game-types";
import { buildBasketballScoredRoundEntries } from "../features/game-types/basketballRoundDraft";
import { clampToTwoDecimals } from "../features/game-types/manualPointBalance";
import { ManualRoundForm } from "../features/rounds/ManualRoundForm";
import { RoundFormFooter } from "../features/rounds/RoundFormFooter";
import {
  RoundBuildError,
  buildBasketballManualRound,
  buildBasketballRound,
  buildDixitRound,
  buildFightTheLandlordRound,
  buildFtlSeeBottomCardRound,
  buildManualModeRound,
  buildTexasHoldemRound,
  buildWerewolvesRound,
  type RoundPayload,
} from "../features/rounds/roundBuilders";
import {
  type WerewolfTeamId,
  WEREWOLF_TEAMS,
} from "../features/game-types/werewolves";
import {
  balanceBasketballTeams,
  BASKETBALL_TEAM_BALANCE_MAX_PLAYERS,
  formatSignedPoints,
  parseBasketballMatchFromRoundSnapshot,
  predictBasketballMatchWinProbabilities,
  priorBasketballMatchesFromSeasonHistory,
} from "../features/game-types/basketball";
import { AddPlayersDrawer } from "../features/players/AddPlayersDrawer";
import {
  addGhostPlayersToGame,
  nextGhostNames,
} from "../features/players/ghostPlayers";
import {
  createPendingId,
  gameWithLineup,
  gameWithoutPlayer,
  gameWithoutRound,
  gameWithPlayerLock,
  gameWithPlayers,
  gameWithRound,
  isPendingId,
} from "../features/games/optimisticGame";
import { prefetchLeaderboards } from "../features/leaderboards/leaderboardQuery";
import {
  createTempPlayerId,
  resolvePlayerId,
  setRealPlayerId,
  useHasPendingEdits,
  useWithPendingEdits,
} from "../lib/optimistic/pendingEdits";
import {
  ADMIN_WRITE_SCOPE,
  useOptimisticWrite,
} from "../lib/optimistic/useOptimisticWrite";
import {
  playersWithNewPlayer,
  playersWithSavedPlayer,
} from "../features/players/optimisticPlayers";
import {
  PlayerSortButtons,
  type PlayerSortMode,
  useSortedPlayers,
} from "../features/players/SortablePlayerList";
import { OptionPillGroup } from "../features/ui/OptionPillGroup";
import { PlayerPill } from "../features/ui/PlayerPill";
import { IconGlyph } from "../features/ui/IconGlyph";
import { copy } from "../features/ui/copy";
import { SectionHeader } from "../features/ui/SectionHeader";
import { ExportScoresButton } from "../features/export/ExportScoresButton";
import { warmAdminWrite } from "../lib/api/warmup";
import { adminWrite } from "../lib/api/admin";
import type {
  AdminWriteAction,
  BasketballTeamPreset,
  GameDetails,
  PlayerSummary,
} from "../lib/api/types";
import {
  fetchBasketballRoundHistory,
  fetchPlayerRoundCountsByGameType,
  fetchGameDetails,
  fetchPlayers,
} from "../lib/api/read";
import { formatDateTime, formatMoneyCents, formatPoints } from "../lib/format";

function sumPointTotals(values: number[]) {
  return values.reduce((sum, value) => sum + value, 0);
}

export function GameViewPage() {
  const { gameId = "" } = useParams();
  // Keyed, so a save still on its way never picks up another game's id.
  return <GameView key={gameId} gameId={gameId} />;
}

function GameView({ gameId }: { gameId: string }) {
  const queryClient = useQueryClient();
  const { isAdmin, password } = useAdminSession();
  const [showAddPlayers, setShowAddPlayers] = useState(false);
  /** The "Pick teams" dialog, where the team count is chosen. */
  const [showPickTeamsDialog, setShowPickTeamsDialog] = useState(false);
  /** The result panel showing the lineup the last pick produced. */
  const [showPickTeams, setShowPickTeams] = useState(false);
  /**
   * Team count the user confirmed while season ratings were still loading; the
   * pick runs as soon as the history query settles. Null when nothing is
   * waiting. Carried as a number rather than a flag so the pick uses the count
   * that was confirmed, not whatever state has drifted to since.
   */
  const [pickTeamsPendingCount, setPickTeamsPendingCount] = useState<
    number | null
  >(null);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [latestPickedPreset, setLatestPickedPreset] =
    useState<BasketballTeamPreset | null>(null);
  const applyingPresetRef = useRef(false);
  const [presetClearedNotice, setPresetClearedNotice] = useState(false);
  const [showGameSettings, setShowGameSettings] = useState(false);
  const [showRoundForm, setShowRoundForm] = useState(false);
  const [selectedPlayerIds, setSelectedPlayerIds] = useState<number[]>([]);
  const [createPlayerValues, setCreatePlayerValues] = useState({
    displayName: "",
    familyName: "",
  });
  const [settingsValues, setSettingsValues] = useState({
    displayName: "",
    pointBasis: "1",
    moneyPerPointCents: "0",
  });
  const [texasPointInputs, setTexasPointInputs] = useState<Record<number, string>>(
    {},
  );
  const [dixitPointInputs, setDixitPointInputs] = useState<Record<number, string>>(
    {},
  );
  const [landlordValues, setLandlordValues] = useState({
    outcome: "won" as "won" | "lost",
    gameMultiplier: 1,
    numBombs: 0,
    selections: {} as Record<number, number>,
    callerId: null as number | null,
  });
  const [ftlManualMode, setFtlManualMode] = useState(false);
  const [ftlSeeBottomCardMode, setFtlSeeBottomCardMode] = useState(false);
  const [ftlSeeBottomCardPlayerId, setFtlSeeBottomCardPlayerId] = useState<
    number | null
  >(null);
  const [ftlManualInputs, setFtlManualInputs] = useState<Record<number, string>>(
    {},
  );
  const [werewolvesManualMode, setWerewolvesManualMode] = useState(false);
  const [werewolfManualInputs, setWerewolfManualInputs] = useState<
    Record<number, string>
  >({});
  const [dixitManualMode, setDixitManualMode] = useState(false);
  const [dixitManualInputs, setDixitManualInputs] = useState<
    Record<number, string>
  >({});
  const [basketballManualMode, setBasketballManualMode] = useState(false);
  const [basketballManualInputs, setBasketballManualInputs] = useState<
    Record<number, string>
  >({});
  const [werewolfValues, setWerewolfValues] = useState<{
    playerTeams: Record<number, WerewolfTeamId>;
    survivedIds: number[];
    winningTeamIds: WerewolfTeamId[];
  }>({
    playerTeams: {},
    survivedIds: [],
    winningTeamIds: [],
  });
  const [basketballTeamByPlayerId, setBasketballTeamByPlayerId] = useState<
    Record<number, BasketballTeamChoice>
  >({});
  const [basketballScoringSystem, setBasketballScoringSystem] = useState<
    "1/2" | "2/3"
  >("1/2");
  /**
   * How many teams the lineup is split into (2–6). Drives "Pick teams"
   * balancing, the team pills in the round form, and which letters can be
   * matched up.
   */
  const [basketballTeamCount, setBasketballTeamCount] = useState<number>(
    MIN_BASKETBALL_TEAM_COUNT,
  );
  /** The two teams playing the round being entered; the rest sit it out. */
  const [basketballMatchup, setBasketballMatchup] = useState<BasketballMatchup>(
    DEFAULT_BASKETBALL_MATCHUP,
  );
  const [basketballScores, setBasketballScores] = useState({
    teamA: "",
    teamB: "",
  });

  const gameQuery = useQuery({
    queryKey: ["game", gameId],
    queryFn: () => fetchGameDetails(gameId),
    enabled: Boolean(gameId),
  });
  const playersQuery = useQuery({
    queryKey: ["players"],
    queryFn: fetchPlayers,
  });
  const gameQueryKey = ["game", gameId];
  /** What the server has, plus edits it has not confirmed yet. */
  const game = useWithPendingEdits<GameDetails>(gameQueryKey, gameQuery.data);
  const hasUnsavedGameEdits = useHasPendingEdits(gameQueryKey);
  const loadedPlayers = useWithPendingEdits<PlayerSummary[]>(
    ["players"],
    playersQuery.data,
  );
  const isBasketballGame = gameQuery.data?.gameTypeId === "basketball";
  const {
    seasons,
    selectedSeasonId,
    setSelectedSeasonId,
    noticeText,
    seasonsQuery,
    activeSeasonId,
  } = useBasketballSeasons(Boolean(isBasketballGame));

  const basketballHistoryQuery = useQuery({
    queryKey: ["basketball-round-history", selectedSeasonId],
    queryFn: () => fetchBasketballRoundHistory(selectedSeasonId!),
    enabled: isBasketballGame && selectedSeasonId !== null,
  });

  const allPlayers = loadedPlayers ?? [];
  /**
   * Scored basketball rounds are computed from the season's earlier rounds, so
   * the next one has to wait until the last one is saved and loaded back.
   */
  const isBasketballHistorySettling =
    isBasketballGame &&
    (hasUnsavedGameEdits ||
      seasonsQuery.isFetching ||
      basketballHistoryQuery.isFetching);
  const ghostPlayerIds = useMemo(
    () =>
      new Set(
        [
          ...allPlayers,
          // A ghost just added here may not be in the player list yet.
          ...(game?.players ?? []).map((player) => ({
            id: player.playerId,
            isScoreNeutralHidden: player.isScoreNeutralHidden,
          })),
        ]
          .filter((player) => player.isScoreNeutralHidden)
          .map((player) => player.id),
      ),
    [allPlayers, game?.players],
  );
  const currentGamePlayerIds = new Set(game?.players.map((player) => player.playerId) ?? []);

  // Per-game-type round counts — the same window the leaderboard uses.
  // For basketball, scope to the active season; for other game types, all games.
  const gameTypeRoundCountsQuery = useQuery({
    queryKey: [
      "player-round-counts",
      game?.gameTypeId,
      isBasketballGame ? activeSeasonId : null,
    ],
    queryFn: () =>
      fetchPlayerRoundCountsByGameType(game!.gameTypeId, {
        ...(isBasketballGame && activeSeasonId != null
          ? { seasonId: activeSeasonId }
          : {}),
      }),
    enabled: Boolean(game?.gameTypeId),
  });

  const gameRoundCountByPlayerId = useMemo(
    () => gameTypeRoundCountsQuery.data ?? new Map<number, number>(),
    [gameTypeRoundCountsQuery.data],
  );
  const availablePlayers = useMemo(
    () =>
      allPlayers
        .filter((player) => !currentGamePlayerIds.has(player.id))
        .map((player) => ({
          ...player,
          roundsPlayed: gameRoundCountByPlayerId.get(player.id) ?? 0,
        })),
    [allPlayers, currentGamePlayerIds, gameRoundCountByPlayerId],
  );
  const unlockedPlayers = game?.players.filter((player) => !player.isLocked) ?? [];
  const basketballTeamPresets = game?.basketballTeamPresets ?? [];
  const playerDisplayNameById = useMemo(
    () =>
      new Map(
        (game?.players ?? []).map((player) => [
          player.playerId,
          player.displayName,
        ]),
      ),
    [game?.players],
  );

  const [addPlayersSort, setAddPlayersSort] =
    useState<PlayerSortMode>("rounds-desc");
  const [sortedGamePlayers, gamePlayersSort, setGamePlayersSort] =
    useSortedPlayers(game?.players ?? [], "id");
  const [sortedUnlockedPlayers, unlockedSort, setUnlockedSort] =
    useSortedPlayers(unlockedPlayers);

  const basketballRosterKey = useMemo(
    () =>
      [...sortedUnlockedPlayers.map((player) => player.playerId)].sort(
        (a, b) => a - b,
      ).join(","),
    [sortedUnlockedPlayers],
  );

  useEffect(() => {
    if (!game || game.gameTypeId !== "basketball") {
      return;
    }

    const ids = basketballRosterKey
      ? basketballRosterKey.split(",").map((id) => Number(id))
      : [];

    const next: Record<number, "none" | "A" | "B"> = {};
    ids.forEach((id) => {
      next[id] = "none";
    });
    setBasketballTeamByPlayerId(next);
    setSelectedPresetId(null);
  }, [game?.gameTypeId, basketballRosterKey]);

  useEffect(() => {
    if (!showRoundForm) {
      setSelectedPresetId(null);
    }
  }, [showRoundForm]);

  // A save is likely soon (game opened, round form opened): boot the write
  // function now rather than on submit. Throttled inside warmAdminWrite.
  useEffect(() => {
    if (isAdmin) {
      warmAdminWrite();
    }
  }, [isAdmin, gameId, showRoundForm]);

  const basketballDraft = useMemo(() => {
    if (
      !game ||
      game.gameTypeId !== "basketball" ||
      basketballHistoryQuery.isLoading
    ) {
      return null;
    }

    const { teamAPlayerIds, teamBPlayerIds } = basketballMatchupRosters(
      sortedUnlockedPlayers.map((player) => player.playerId),
      basketballTeamByPlayerId,
      basketballMatchup,
    );

    return buildBasketballScoredRoundEntries({
      seasonHistory: basketballHistoryQuery.data ?? [],
      teamAPlayerIds,
      teamBPlayerIds,
      scoreTeamA: Number(basketballScores.teamA),
      scoreTeamB: Number(basketballScores.teamB),
      ghostPlayerIds,
      scoringSystem: basketballScoringSystem,
    });
  }, [
    game,
    basketballHistoryQuery.isLoading,
    basketballHistoryQuery.data,
    basketballTeamByPlayerId,
    basketballMatchup,
    basketballScores.teamA,
    basketballScores.teamB,
    sortedUnlockedPlayers,
    ghostPlayerIds,
    basketballScoringSystem,
  ]);

  const basketballDisplayEntries = basketballDraft?.entries ?? null;

  /**
   * Marks everything else a write can touch as stale and reloads what is on
   * screen in the background. The edited game itself is reloaded by
   * `useOptimisticWrite`.
   */
  const refreshOtherData = () => {
    const background = [
      queryClient.invalidateQueries({ queryKey: ["games"] }),
      queryClient.invalidateQueries({ queryKey: ["players"] }),
      queryClient.invalidateQueries({ queryKey: ["basketball-seasons"] }),
      queryClient.invalidateQueries({ queryKey: ["basketball-round-history"] }),
      queryClient
        .invalidateQueries({ queryKey: ["leaderboards"] })
        // Ready before the leaderboard is opened.
        .then(() => prefetchLeaderboards(queryClient)),
      queryClient.invalidateQueries({ queryKey: ["dashboards"] }),
      queryClient.invalidateQueries({ queryKey: ["player-round-counts"] }),
    ];
    for (const task of background) {
      void task.catch(() => undefined);
    }
  };

  /** After writes that are not shown ahead of the server (settlements). */
  const invalidateGameData = async () => {
    refreshOtherData();
    await queryClient.invalidateQueries({ queryKey: gameQueryKey });
  };

  const inThisGame = game ? ` in ${game.displayName}` : "";

  const requireAdminPassword = () => {
    if (!password) {
      throw new Error("Admin session has expired. Please log in again.");
    }

    return password;
  };

  const createPlayerMutation = useOptimisticWrite<
    PlayerSummary[],
    { tempId: number; displayName: string; familyName: string },
    { player?: { id: number; display_name: string; family_id: string | null } }
  >({
    queryKey: ["players"],
    label: ({ displayName }) => `New player ${displayName}`,
    write: ({ displayName, familyName }) =>
      adminWrite({
        action: "create_player",
        password: requireAdminPassword(),
        displayName,
        familyName: familyName || null,
      }),
    apply: playersWithNewPlayer,
    applySaved: playersWithSavedPlayer,
    onShown: () => setCreatePlayerValues({ displayName: "", familyName: "" }),
    onSaved: ({ player }, { tempId }) => {
      if (player) {
        setRealPlayerId(tempId, player.id);
      }
    },
    onFailed: (_error, { tempId, displayName, familyName }) => {
      setSelectedPlayerIds((current) => current.filter((id) => id !== tempId));
      setCreatePlayerValues({ displayName, familyName });
    },
    refreshOthers: refreshOtherData,
  });

  const addPlayersMutation = useOptimisticWrite<GameDetails, PlayerSummary[]>({
    queryKey: gameQueryKey,
    label: (added) =>
      `Adding ${added.map((player) => player.displayName).join(", ")}${inThisGame}`,
    write: (added) => {
      const playerIds = added.map((player) => resolvePlayerId(player.id));
      if (playerIds.some((id) => id < 0)) {
        throw new Error("A player you just created could not be saved");
      }
      return adminWrite({
        action: "add_players_to_game",
        password: requireAdminPassword(),
        gameId,
        playerIds,
      });
    },
    apply: gameWithPlayers,
    onShown: () => {
      setSelectedPlayerIds([]);
      setShowAddPlayers(false);
    },
    refreshOthers: refreshOtherData,
  });

  const addGhostMutation = useOptimisticWrite<
    GameDetails,
    { tempId: number; displayName: string; existingPlayerNames: string[] },
    Array<{ id: number; displayName: string }>
  >({
    queryKey: gameQueryKey,
    label: ({ displayName }) => `Adding ${displayName}${inThisGame}`,
    write: ({ existingPlayerNames }) => {
      const adminPassword = requireAdminPassword();
      return addGhostPlayersToGame({
        write: (action, payload) =>
          adminWrite({
            action: action as AdminWriteAction,
            password: adminPassword,
            ...payload,
          }),
        gameId,
        count: 1,
        existingPlayerNames,
      });
    },
    apply: (current, { tempId, displayName }) =>
      gameWithPlayers(current, [
        {
          id: tempId,
          displayName,
          familyId: null,
          familyName: null,
          isScoreNeutralHidden: true,
        },
      ]),
    onSaved: ([ghost], { tempId }) => {
      if (ghost) {
        setRealPlayerId(tempId, ghost.id);
      }
    },
    refreshOthers: refreshOtherData,
  });

  function addGhost() {
    const existingPlayerNames = [
      ...allPlayers.map((player) => player.displayName),
      ...(game?.players ?? []).map((player) => player.displayName),
    ];
    addGhostMutation.mutate({
      tempId: createTempPlayerId(),
      displayName: nextGhostNames(existingPlayerNames, 1)[0]!,
      existingPlayerNames,
    });
  }

  const updateSettingsMutation = useOptimisticWrite<
    GameDetails,
    { displayName: string; pointBasis: number; moneyPerPointCents: number }
  >({
    queryKey: gameQueryKey,
    label: () => `Game settings${inThisGame}`,
    write: (settings) =>
      adminWrite({
        action: "update_game_settings",
        password: requireAdminPassword(),
        gameId,
        ...settings,
      }),
    apply: (current, settings) => ({ ...current, ...settings }),
    onShown: () => setShowGameSettings(false),
    onFailed: (_error, settings) => {
      setSettingsValues({
        displayName: settings.displayName,
        pointBasis: String(settings.pointBasis),
        moneyPerPointCents: String(settings.moneyPerPointCents),
      });
      setShowGameSettings(true);
    },
    refreshOthers: refreshOtherData,
  });

  const togglePlayerLockMutation = useOptimisticWrite<
    GameDetails,
    { gamePlayerId: string; isLocked: boolean; displayName: string }
  >({
    queryKey: gameQueryKey,
    label: ({ isLocked, displayName }) =>
      `${isLocked ? "Locking" : "Unlocking"} ${displayName}${inThisGame}`,
    write: ({ gamePlayerId, isLocked }) =>
      adminWrite({
        action: "toggle_game_player_lock",
        password: requireAdminPassword(),
        gameId,
        gamePlayerId,
        isLocked,
      }),
    apply: (current, { gamePlayerId, isLocked }) =>
      gameWithPlayerLock(current, gamePlayerId, isLocked),
    refreshOthers: refreshOtherData,
  });

  const removeGamePlayerMutation = useOptimisticWrite<
    GameDetails,
    { gamePlayerId: string; displayName: string }
  >({
    queryKey: gameQueryKey,
    label: ({ displayName }) => `Removing ${displayName}${inThisGame}`,
    write: ({ gamePlayerId }) =>
      adminWrite({
        action: "remove_game_player",
        password: requireAdminPassword(),
        gameId,
        gamePlayerId,
      }),
    apply: (current, { gamePlayerId }) =>
      gameWithoutPlayer(current, gamePlayerId),
    refreshOthers: refreshOtherData,
  });

  /** Empties the round form; the returned function fills it back in. */
  function resetRoundForm() {
    const restore = () => {
      setTexasPointInputs(texasPointInputs);
      setDixitPointInputs(dixitPointInputs);
      setLandlordValues(landlordValues);
      setWerewolfValues(werewolfValues);
      setFtlManualMode(ftlManualMode);
      setFtlManualInputs(ftlManualInputs);
      setFtlSeeBottomCardMode(ftlSeeBottomCardMode);
      setFtlSeeBottomCardPlayerId(ftlSeeBottomCardPlayerId);
      setWerewolvesManualMode(werewolvesManualMode);
      setWerewolfManualInputs(werewolfManualInputs);
      setDixitManualMode(dixitManualMode);
      setDixitManualInputs(dixitManualInputs);
      setBasketballManualMode(basketballManualMode);
      setBasketballManualInputs(basketballManualInputs);
      setBasketballScores(basketballScores);
      setBasketballTeamByPlayerId(basketballTeamByPlayerId);
      setBasketballMatchup(basketballMatchup);
      setShowRoundForm(true);
    };
    setShowRoundForm(false);
    setTexasPointInputs({});
    setDixitPointInputs({});
    setLandlordValues({
      outcome: "won",
      gameMultiplier: 1,
      numBombs: 0,
      selections: {},
      callerId: null,
    });
    setWerewolfValues({
      playerTeams: {},
      survivedIds: [],
      winningTeamIds: [],
    });
    setFtlManualMode(false);
    setFtlManualInputs({});
    setFtlSeeBottomCardMode(false);
    setFtlSeeBottomCardPlayerId(null);
    setWerewolvesManualMode(false);
    setWerewolfManualInputs({});
    setDixitManualMode(false);
    setDixitManualInputs({});
    setBasketballManualMode(false);
    setBasketballManualInputs({});
    if (!basketballManualMode) {
      setBasketballScores({ teamA: "", teamB: "" });
    }
    setSelectedPresetId(null);
    return restore;
  }

  const createRoundMutation = useOptimisticWrite<
    GameDetails,
    {
      payload: RoundPayload;
      pendingId: string;
      createdAt: string;
      restoreForm: () => void;
    },
    { roundId?: string }
  >({
    queryKey: gameQueryKey,
    label: ({ payload }) => `New round${inThisGame} (${payload.summaryText})`,
    write: ({ payload }) =>
      adminWrite({
        action: "create_round",
        password: requireAdminPassword(),
        gameId,
        gameTypeId: game?.gameTypeId,
        ...payload,
      }),
    apply: (current, { payload, pendingId, createdAt }) =>
      gameWithRound(current, { ...payload, id: pendingId, createdAt }),
    applySaved: (current, response, { payload, pendingId, createdAt }) =>
      gameWithRound(current, {
        ...payload,
        id: response?.roundId ?? pendingId,
        createdAt,
      }),
    onFailed: (_error, { restoreForm }) => restoreForm(),
    refreshOthers: refreshOtherData,
  });

  const saveBasketballTeamPresetMutation = useOptimisticWrite<
    GameDetails,
    BasketballTeamPreset & { teamAWinProb: number },
    { preset?: BasketballTeamPreset; deletedPresetIds?: string[] }
  >({
    queryKey: gameQueryKey,
    label: () => `Picked teams${inThisGame}`,
    write: ({ teamAPlayerIds, teamBPlayerIds, teams, teamAWinProb }) =>
      adminWrite({
        action: "save_basketball_team_preset",
        password: requireAdminPassword(),
        gameId,
        teamAPlayerIds,
        teamBPlayerIds,
        teams,
        teamAWinProb,
      }),
    apply: gameWithLineup,
    applySaved: (current, response, lineup) =>
      gameWithLineup(current, response?.preset ?? lineup),
    onShown: setLatestPickedPreset,
    onSaved: (response, lineup) => {
      const saved = response?.preset;
      if (saved) {
        setLatestPickedPreset(saved);
        setSelectedPresetId((current) =>
          current === lineup.id ? saved.id : current,
        );
      }
    },
    onFailed: () => setLatestPickedPreset(null),
    refreshOthers: refreshOtherData,
  });

  const runPickTeamsSave = useCallback(
    (teamCount: number) => {
      const playerIds = sortedUnlockedPlayers.map((player) => player.playerId);
      const priors = priorBasketballMatchesFromSeasonHistory(
        basketballHistoryQuery.data ?? [],
      );
      const balanced = balanceBasketballTeams(playerIds, priors, teamCount);
      if (!balanced) {
        window.alert(copy.gameView.pickTeamsFailed);
        return;
      }

      saveBasketballTeamPresetMutation.mutate({
        id: createPendingId(),
        labelNumber:
          (game?.basketballTeamPresets ?? []).reduce(
            (highest, lineup) => Math.max(highest, lineup.labelNumber),
            0,
          ) + 1,
        createdAt: new Date().toISOString(),
        teamAPlayerIds: balanced.teamAPlayerIds,
        teamBPlayerIds: balanced.teamBPlayerIds,
        teams: balanced.teams,
        teamAWinProb: balanced.teamAWinProb,
      });
    },
    [
      basketballHistoryQuery.data,
      game?.basketballTeamPresets,
      saveBasketballTeamPresetMutation,
      sortedUnlockedPlayers,
    ],
  );

  useEffect(() => {
    if (pickTeamsPendingCount === null || basketballHistoryQuery.isLoading) {
      return;
    }

    setPickTeamsPendingCount(null);
    runPickTeamsSave(pickTeamsPendingCount);
  }, [
    basketballHistoryQuery.isLoading,
    pickTeamsPendingCount,
    runPickTeamsSave,
  ]);

  const deleteRoundMutation = useOptimisticWrite<
    GameDetails,
    { roundId: string; roundNumber: number }
  >({
    queryKey: gameQueryKey,
    label: ({ roundNumber }) => `Deleting round ${roundNumber}${inThisGame}`,
    write: ({ roundId }) =>
      adminWrite({
        action: "delete_round",
        password: requireAdminPassword(),
        gameId,
        roundId,
      }),
    apply: (current, { roundId }) => gameWithoutRound(current, roundId),
    refreshOthers: refreshOtherData,
  });

  const calculateSettlementMutation = useMutation({
    // After any round still being saved, so it is included.
    scope: ADMIN_WRITE_SCOPE,
    mutationFn: async () =>
      adminWrite<"calculate_settlement", { transfers: Array<{ fromUnitId: string; toUnitId: string; amountCents: number }> }>({
        action: "calculate_settlement",
        password: requireAdminPassword(),
        gameId,
      }),
    onSuccess: async () => {
      await invalidateGameData();
    },
  });

  const undoSettlementMutation = useMutation({
    // After any round still being saved, so it is included.
    scope: ADMIN_WRITE_SCOPE,
    mutationFn: async () =>
      adminWrite({
        action: "undo_settlement",
        password: requireAdminPassword(),
        gameId,
      }),
    onSuccess: async () => {
      await invalidateGameData();
    },
  });

  const totalPoints = useMemo(
    () => sumPointTotals((game?.players ?? []).map((player) => player.total)),
    [game?.players],
  );

  const basketballRoundPredictionSuffixByRoundId = useMemo(() => {
    const g = game;
    if (!g || g.gameTypeId !== "basketball") {
      return new Map<string, string>();
    }
    const globalHistory = basketballHistoryQuery.data ?? [];
    const parsedGlobal = globalHistory
      .map((row) => ({
        roundId: row.roundId,
        match: parseBasketballMatchFromRoundSnapshot(row.settingsSnapshot),
      }))
      .filter(
        (row): row is { roundId: string; match: NonNullable<typeof row.match> } =>
          row.match !== null,
      );

    const nameByPlayerId = new Map(
      g.players.map((player) => [player.playerId, player.displayName]),
    );
    const map = new Map<string, string>();
    for (const round of g.rounds) {
      const match = parseBasketballMatchFromRoundSnapshot(round.settingsSnapshot);
      if (!match) {
        continue;
      }
      const index = parsedGlobal.findIndex((r) => r.roundId === round.id);
      if (index < 0) {
        continue;
      }
      const priors = parsedGlobal.slice(0, index).map((r) => r.match);
      const probs = predictBasketballMatchWinProbabilities(priors, match);
      if (!probs) {
        continue;
      }
      const pctA = Math.round(probs.teamAWinProb * 100);
      const pctB = Math.round(probs.teamBWinProb * 100);
      let fragment: string;
      if (match.scoreTeamA > match.scoreTeamB) {
        fragment = `winning team's predicted win rate ${pctA}%`;
      } else if (match.scoreTeamB > match.scoreTeamA) {
        fragment = `winning team's predicted win rate ${pctB}%`;
      } else {
        const firstA = match.teamAPlayerIds[0];
        const name =
          firstA !== undefined
            ? (nameByPlayerId.get(firstA) ?? String(firstA))
            : "Team A";
        fragment = `${name}'s team predicted win rate ${pctA}%`;
      }
      map.set(round.id, fragment);
    }
    return map;
  }, [basketballHistoryQuery.data, game]);

  useEffect(() => {
    if (!game || showGameSettings) {
      return;
    }

    setSettingsValues({
      displayName: game.displayName,
      pointBasis: String(game.pointBasis),
      moneyPerPointCents: String(game.moneyPerPointCents),
    });
  }, [game, showGameSettings]);

  if (gameQuery.isLoading) {
    return <section className="card stack-sm"><p className="muted">Loading game...</p></section>;
  }

  if (gameQuery.error || !game) {
    return (
      <section className="card stack-sm">
        <p className="form-error">
          {gameQuery.error?.message ?? "Unable to load this game."}
        </p>
        <Link to="/" className="secondary-button link-button">
          Back to games
        </Link>
      </section>
    );
  }

  // Read on every render, so a page left open over New Year picks up the
  // 2027 season as soon as the form is touched.
  const tracksLandlordCaller = tracksLandlordCallerAt();

  const MANUAL_INPUT_HELPER =
    "0 = auto-split among players at 0; enter a non-zero value to fix that player's delta.";

  /**
   * Runs a pure round builder and saves its payload. Builder input errors are
   * shown as an alert, exactly as the inline handlers used to do. The builders
   * live in `features/rounds/roundBuilders.ts`, shared with the agent CLI.
   */
  async function submitBuiltRound(build: () => RoundPayload) {
    if (unlockedPlayers.some((player) => player.playerId < 0)) {
      window.alert(copy.gameView.playerStillSaving);
      return false;
    }
    let payload: RoundPayload;
    try {
      payload = build();
    } catch (error) {
      if (error instanceof RoundBuildError) {
        window.alert(error.message);
        return false;
      }
      throw error;
    }
    createRoundMutation.mutate({
      payload,
      pendingId: createPendingId(),
      createdAt: new Date().toISOString(),
      restoreForm: resetRoundForm(),
    });
    return true;
  }

  async function handleTexasHoldemRoundSubmit() {
    await submitBuiltRound(() =>
      buildTexasHoldemRound({
        players: unlockedPlayers,
        inputs: texasPointInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleDixitRoundSubmit() {
    await submitBuiltRound(() =>
      buildDixitRound({
        players: unlockedPlayers,
        inputs: dixitPointInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleFightTheLandlordRoundSubmit() {
    const currentGame = game;

    if (!currentGame) {
      return;
    }

    await submitBuiltRound(() =>
      buildFightTheLandlordRound({
        players: unlockedPlayers,
        ghostPlayerIds,
        pointBasis: currentGame.pointBasis,
        outcome: landlordValues.outcome,
        numBombs: landlordValues.numBombs,
        gameMultiplier: landlordValues.gameMultiplier,
        selections: landlordValues.selections,
        landlordCallerId: tracksLandlordCaller
          ? landlordValues.callerId
          : undefined,
      }),
    );
  }

  async function handleFtlSeeBottomCardSubmit() {
    if (!game) {
      return;
    }
    await submitBuiltRound(() =>
      buildFtlSeeBottomCardRound({
        players: unlockedPlayers,
        recipientOrder: sortedUnlockedPlayers,
        ghostPlayerIds,
        userPlayerId: ftlSeeBottomCardPlayerId,
      }),
    );
  }

  async function handleFtlManualSubmit() {
    if (!game) {
      return;
    }
    await submitBuiltRound(() =>
      buildManualModeRound({
        mode: "fight-the-landlord",
        players: unlockedPlayers,
        inputs: ftlManualInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleWerewolvesManualSubmit() {
    if (!game || unlockedPlayers.length < 3) {
      return;
    }
    await submitBuiltRound(() =>
      buildManualModeRound({
        mode: "werewolves",
        players: unlockedPlayers,
        inputs: werewolfManualInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleDixitManualSubmit() {
    if (!game) {
      return;
    }
    await submitBuiltRound(() =>
      buildManualModeRound({
        mode: "dixit",
        players: unlockedPlayers,
        inputs: dixitManualInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleBasketballManualSubmit() {
    if (!game) {
      return;
    }

    await submitBuiltRound(() =>
      buildBasketballManualRound({
        players: sortedUnlockedPlayers,
        teamByPlayerId: basketballTeamByPlayerId,
        matchup: basketballMatchup,
        inputs: basketballManualInputs,
        ghostPlayerIds,
      }),
    );
  }

  async function handleWerewolvesRoundSubmit() {
    if (!game || unlockedPlayers.length < 3) return;
    const currentGame = game;
    await submitBuiltRound(() =>
      buildWerewolvesRound({
        players: unlockedPlayers,
        ghostPlayerIds,
        pointBasis: currentGame.pointBasis,
        playerTeams: werewolfValues.playerTeams,
        survivedIds: werewolfValues.survivedIds,
        winningTeamIds: werewolfValues.winningTeamIds,
      }),
    );
  }

  async function handleBasketballRoundSubmit() {
    if (!game) {
      return;
    }

    if (basketballHistoryQuery.isLoading || isBasketballHistorySettling) {
      window.alert("Basketball history is still loading. Please try again.");
      return;
    }

    // Always recompute from the current teams/scores (see buildBasketballRound).
    await submitBuiltRound(() =>
      buildBasketballRound({
        players: sortedUnlockedPlayers,
        teamByPlayerId: basketballTeamByPlayerId,
        matchup: basketballMatchup,
        scoreTeamA: Number(basketballScores.teamA),
        scoreTeamB: Number(basketballScores.teamB),
        seasonHistory: basketballHistoryQuery.data ?? [],
        ghostPlayerIds,
        scoringSystem: basketballScoringSystem,
      }),
    );
  }

  const manualPointStep =
    game?.gameTypeId === "dixit" || game?.gameTypeId === "basketball"
      ? 0.01
      : (game?.pointBasis ?? 1);

  const manualRoundPlayers = sortedUnlockedPlayers.map((player) => ({
    playerId: player.playerId,
    displayName: player.displayName,
    forceZero: ghostPlayerIds.has(player.playerId),
  }));

  const basketballManualPlayers = sortedUnlockedPlayers
    .filter((player) => {
      const team = basketballTeamByPlayerId[player.playerId];
      return team === basketballMatchup.home || team === basketballMatchup.away;
    })
    .map((player) => ({
      playerId: player.playerId,
      displayName: player.displayName,
      forceZero: ghostPlayerIds.has(player.playerId),
    }));

  function adjustPointInput(
    setter: Dispatch<SetStateAction<Record<number, string>>>,
    playerId: number,
    delta: number,
  ) {
    setter((prev) => {
      const raw = Number(prev[playerId] ?? 0);
      const next = clampToTwoDecimals(raw + delta);
      return { ...prev, [playerId]: String(next) };
    });
  }

  function applyBasketballLineup(preset: BasketballTeamPreset) {
    applyingPresetRef.current = true;
    // A lineup carries its whole split, so restore every partition (not just
    // the two that played) and resize the picker to match what was saved.
    const { teamCount, assignments } = basketballLineupApplication(
      preset,
      sortedUnlockedPlayers.map((player) => player.playerId),
    );
    setBasketballTeamCount(teamCount);
    setBasketballMatchup((current) =>
      normalizeBasketballMatchup(current, teamCount),
    );
    setBasketballTeamByPlayerId(assignments);
    applyingPresetRef.current = false;
    setPresetClearedNotice(false);
  }

  function clearBasketballTeamAssignments() {
    const next: Record<number, BasketballTeamChoice> = {};
    for (const player of sortedUnlockedPlayers) {
      next[player.playerId] = "none";
    }
    setBasketballTeamByPlayerId(next);
  }

  function handleBasketballTeamChange(
    playerId: number,
    team: BasketballTeamChoice,
  ) {
    if (!applyingPresetRef.current && selectedPresetId !== null) {
      setSelectedPresetId(null);
      setPresetClearedNotice(true);
    }
    setBasketballTeamByPlayerId((current) => ({
      ...current,
      [playerId]: team,
    }));
  }

  function handleBasketballLineupSelect(preset: BasketballTeamPreset | null) {
    if (preset === null) {
      setSelectedPresetId(null);
      clearBasketballTeamAssignments();
      return;
    }

    setSelectedPresetId(preset.id);
    applyBasketballLineup(preset);
  }

  function handleBasketballTeamCountChange(count: number) {
    const nextCount = clampBasketballTeamCount(count);
    if (nextCount === basketballTeamCount) {
      return;
    }
    // Resizing the lineup no longer matches whatever preset was applied.
    if (selectedPresetId !== null) {
      setSelectedPresetId(null);
      setPresetClearedNotice(true);
    }
    setBasketballTeamCount(nextCount);
    setBasketballMatchup((current) =>
      normalizeBasketballMatchup(current, nextCount),
    );
    // Narrowing the lineup hides the trailing letters, so release anyone left
    // on them instead of keeping an invisible assignment around.
    setBasketballTeamByPlayerId((current) =>
      assignmentsClampedToTeamCount(current, nextCount),
    );
  }

  function handleBasketballMatchupChange(
    side: "home" | "away",
    letter: BasketballTeamLetter,
  ) {
    setBasketballMatchup((current) =>
      basketballMatchupWithSide(current, side, letter, basketballTeamCount),
    );
  }

  /**
   * "Pick teams" only opens the dialog now — the team count, and the roster
   * checks that depend on it, live inside. The dialog closes on confirm and the
   * picked lineup appears in the result panel below the header.
   */
  function handlePickTeamsConfirm(teamCount: number) {
    handleBasketballTeamCountChange(teamCount);
    setShowPickTeamsDialog(false);
    setShowPickTeams(true);

    if (basketballHistoryQuery.isLoading) {
      setPickTeamsPendingCount(teamCount);
      return;
    }

    runPickTeamsSave(teamCount);
  }

  const pickPanelPreset =
    latestPickedPreset ?? basketballTeamPresets[0] ?? null;
  const basketballEditingDisabled = !isAdmin || game.status === "settled";
  // The count-specific "unlock at least N players" check moved into the dialog,
  // so the button only guards what no team count can fix.
  const pickTeamsDisabled =
    basketballEditingDisabled ||
    sortedUnlockedPlayers.length < MIN_BASKETBALL_TEAM_COUNT ||
    sortedUnlockedPlayers.length > BASKETBALL_TEAM_BALANCE_MAX_PLAYERS;

  const basketballTeamLetterOptions = basketballTeamLetters(
    basketballTeamCount,
  ).map((letter) => ({ value: letter, label: `Team ${letter}` }));

  const basketballLineupRow = (
    <BasketballLineupRow
      lineups={basketballTeamPresets}
      selectedPresetId={selectedPresetId}
      onSelectLineup={handleBasketballLineupSelect}
      disabled={basketballEditingDisabled}
      isLoading={basketballHistoryQuery.isLoading}
      loadingMessage={copy.gameView.lineupsLoading}
      emptyMessage={copy.gameView.lineupsEmpty}
    />
  );

  return (
    <section className="stack-lg">
      {game.gameTypeId === "basketball" ? (
        <BasketballSeasonToolbar
          seasons={seasons}
          selectedSeasonId={selectedSeasonId}
          onSeasonChange={setSelectedSeasonId}
          noticeText={noticeText}
          isLoading={seasonsQuery.isLoading}
        />
      ) : null}
      <div className="inline-actions space-between">
        <Link to="/" className="secondary-button link-button">
          {copy.gameView.back}
        </Link>
        <span className="pill">
          {game.status === "settled"
            ? copy.gameView.settled
            : isAdmin
              ? copy.gameView.editing
              : copy.gameView.readOnly}
        </span>
      </div>

      <article className="card stack-sm">
        <SectionHeader
          title={game.displayName}
          subtitle={`${getGameTypeOption(game.gameTypeId)?.name ?? game.gameTypeId}${
            game.gameTypeId !== "dixit" && game.gameTypeId !== "basketball"
              ? ` · point basis ${game.pointBasis}`
              : ""
          } · ${formatMoneyCents(game.moneyPerPointCents)} per point`}
          actions={
            <>
              <button
                type="button"
                className="secondary-button"
                disabled={!isAdmin || game.status === "settled"}
                onClick={() => setShowRoundForm((current) => !current)}
              >
                {copy.gameView.newRound}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={!isAdmin || game.status === "settled"}
                onClick={() => setShowAddPlayers((current) => !current)}
              >
                {copy.gameView.addPlayers}
              </button>
              <button
                type="button"
                className="secondary-button"
                disabled={!isAdmin || game.status === "settled"}
                title={copy.gameView.addGhostHint}
                onClick={addGhost}
              >
                {copy.gameView.addGhost}
              </button>
              {game.gameTypeId === "basketball" ? (
                <button
                  type="button"
                  className="secondary-button"
                  disabled={pickTeamsDisabled}
                  aria-haspopup="dialog"
                  aria-expanded={showPickTeamsDialog}
                  onClick={() => setShowPickTeamsDialog(true)}
                >
                  {copy.gameView.pickTeams}
                </button>
              ) : null}
              <button
                type="button"
                className="secondary-button"
                disabled={!isAdmin || game.status === "settled"}
                onClick={() => setShowGameSettings((current) => !current)}
              >
                {copy.gameView.settings}
              </button>
              <ExportScoresButton game={game} />
            </>
          }
        />

        {addGhostMutation.error ? (
          <p className="form-error">{addGhostMutation.error.message}</p>
        ) : null}

        {game.gameTypeId === "basketball" && showPickTeamsDialog ? (
          <BasketballPickTeamsDialog
            playerCount={sortedUnlockedPlayers.length}
            maxPlayers={BASKETBALL_TEAM_BALANCE_MAX_PLAYERS}
            onConfirm={handlePickTeamsConfirm}
            onCancel={() => setShowPickTeamsDialog(false)}
          />
        ) : null}

        {game.gameTypeId === "basketball" && showPickTeams ? (
          <BasketballPickedTeamsPanel
            preset={pickPanelPreset}
            playersById={playerDisplayNameById}
            isLoading={
              pickTeamsPendingCount !== null ||
              (basketballHistoryQuery.isLoading && !pickPanelPreset)
            }
            loadingMessage={copy.gameView.pickTeamsHistoryLoading}
          />
        ) : null}

        {showGameSettings ? (
          <form
            className="card-subsection stack-sm"
            onSubmit={(event) => {
              event.preventDefault();
              updateSettingsMutation.mutate({
                displayName: settingsValues.displayName,
                pointBasis:
                  game.gameTypeId === "dixit" ||
                  game.gameTypeId === "basketball"
                    ? 1
                    : Number(settingsValues.pointBasis),
                moneyPerPointCents: Number(settingsValues.moneyPerPointCents),
              });
            }}
          >
              <label className="stack-xs">
                <span>Display name</span>
                <input
                  maxLength={25}
                  value={settingsValues.displayName}
                onChange={(event) =>
                  setSettingsValues((current) => ({
                    ...current,
                    displayName: event.target.value,
                  }))
                }
              />
            </label>
            <div className="form-grid">
              {game.gameTypeId !== "dixit" && game.gameTypeId !== "basketball" ? (
                <label className="stack-xs">
                  <span>Point basis</span>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={settingsValues.pointBasis}
                    onChange={(event) =>
                      setSettingsValues((current) => ({
                        ...current,
                        pointBasis: event.target.value,
                      }))
                    }
                  />
                </label>
              ) : null}
              <label className="stack-xs">
                <span>Money per point (cents)</span>
                <input
                  type="number"
                  min="0"
                  step="5"
                  value={settingsValues.moneyPerPointCents}
                  onChange={(event) =>
                    setSettingsValues((current) => ({
                      ...current,
                      moneyPerPointCents: event.target.value,
                    }))
                  }
                />
              </label>
            </div>
            {updateSettingsMutation.error ? (
              <p className="form-error">{updateSettingsMutation.error.message}</p>
            ) : null}
            <div className="inline-actions">
              <button type="submit" className="primary-button">
                {copy.gameView.saveSettings}
              </button>
              <button
                type="button"
                className="secondary-button"
                onClick={() => setShowGameSettings(false)}
              >
                Cancel
              </button>
            </div>
          </form>
        ) : null}

        {showAddPlayers ? (
          <AddPlayersDrawer
            players={availablePlayers}
            selectedIds={selectedPlayerIds.map(resolvePlayerId)}
            onSelectionChange={setSelectedPlayerIds}
            sortMode={addPlayersSort}
            onSortChange={setAddPlayersSort}
            onAddSelected={() => {
              const selected = new Set(selectedPlayerIds.map(resolvePlayerId));
              addPlayersMutation.mutate(
                allPlayers.filter((player) => selected.has(player.id)),
              );
            }}
            onDone={() => setShowAddPlayers(false)}
            addError={addPlayersMutation.error?.message}
          >
            <form
              className="stack-sm"
              onSubmit={(event) => {
                event.preventDefault();
                createPlayerMutation.mutate({
                  tempId: createTempPlayerId(),
                  ...createPlayerValues,
                });
              }}
            >
              <strong>Create player</strong>
              <label className="stack-xs">
                <span>Name</span>
                <input
                  maxLength={25}
                  value={createPlayerValues.displayName}
                  onChange={(event) =>
                    setCreatePlayerValues((current) => ({
                      ...current,
                      displayName: event.target.value,
                    }))
                  }
                  placeholder="New player name"
                />
              </label>
              <label className="stack-xs">
                <span>Family name (optional)</span>
                <input
                  value={createPlayerValues.familyName}
                  onChange={(event) =>
                    setCreatePlayerValues((current) => ({
                      ...current,
                      familyName: event.target.value,
                    }))
                  }
                  placeholder="Optional family"
                />
              </label>
              {createPlayerMutation.error ? (
                <p className="form-error">{createPlayerMutation.error.message}</p>
              ) : null}
              <button type="submit" className="secondary-button">
                Create player
              </button>
            </form>
          </AddPlayersDrawer>
        ) : null}

        {showRoundForm ? (
          <div className="card-subsection stack-sm">
            <strong>
              {game.gameTypeId === "texas-holdem"
                ? "Texas Hold'em round"
                : game.gameTypeId === "werewolves"
                  ? "Werewolves round"
                  : game.gameTypeId === "dixit"
                    ? "Dixit round"
                    : game.gameTypeId === "basketball"
                      ? "Basketball round"
                      : "Fight the Landlord round"}
            </strong>

            {game.gameTypeId === "werewolves" &&
            sortedUnlockedPlayers.length < 3 ? (
              <p className="muted">
                Unlock at least three players before creating a round.
              </p>
            ) : sortedUnlockedPlayers.length < 2 ? (
              <p className="muted">
                Unlock at least two players before creating a round.
              </p>
            ) : game.gameTypeId === "texas-holdem" ? (
              <ManualRoundForm
                players={manualRoundPlayers}
                inputs={texasPointInputs}
                onInputsChange={setTexasPointInputs}
                pointStep={manualPointStep}
                helperText={MANUAL_INPUT_HELPER}
                sortMode={unlockedSort}
                onSortChange={setUnlockedSort}
                onSubmit={() => void handleTexasHoldemRoundSubmit()}
                onCancel={() => setShowRoundForm(false)}
                submitError={createRoundMutation.error?.message}
              />
            ) : game.gameTypeId === "dixit" ? (
              dixitManualMode ? (
                <ManualRoundForm
                  players={manualRoundPlayers}
                  inputs={dixitManualInputs}
                  onInputsChange={setDixitManualInputs}
                  pointStep={manualPointStep}
                  helperText={MANUAL_INPUT_HELPER}
                  sortMode={unlockedSort}
                  onSortChange={setUnlockedSort}
                  onSubmit={() => void handleDixitManualSubmit()}
                  onCancel={() => setShowRoundForm(false)}
                  backLabel="Back to raw scores"
                  onBack={() => setDixitManualMode(false)}
                  submitError={createRoundMutation.error?.message}
                />
              ) : (
              <>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setDixitManualMode(true)}
                  >
                    Manual input
                  </button>
                </div>
<form
                className="stack-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleDixitRoundSubmit();
                }}
              >
                <p className="muted">
                  Enter raw scores. Saved points remove the per-player mean, scale by
                  (highest minus lowest raw score) divided by 10, then round so the
                  round still sums to zero.
                </p>
                {sortedUnlockedPlayers.map((player) => (
                  <label key={player.playerId} className="stack-xs">
                    <span>{player.displayName}</span>
                    <div className="inline-actions point-input-row">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Decrease ${player.displayName} by ${manualPointStep}`}
                        onClick={() =>
                          adjustPointInput(
                            setDixitPointInputs,
                            player.playerId,
                            -manualPointStep,
                          )
                        }
                      >
                        −
                      </button>
                      <input
                        type="number"
                        step="0.01"
                        value={dixitPointInputs[player.playerId] ?? "0"}
                        onChange={(event) =>
                          setDixitPointInputs((current) => ({
                            ...current,
                            [player.playerId]: event.target.value,
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Increase ${player.displayName} by ${manualPointStep}`}
                        onClick={() =>
                          adjustPointInput(
                            setDixitPointInputs,
                            player.playerId,
                            manualPointStep,
                          )
                        }
                      >
                        +
                      </button>
                    </div>
                  </label>
                ))}
                {createRoundMutation.error ? (
                  <p className="form-error">{createRoundMutation.error.message}</p>
                ) : null}
                <div className="inline-actions">
                  <button type="submit" className="primary-button">
                    Save round
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setShowRoundForm(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
              </>
              )
            ) : game.gameTypeId === "werewolves" ? (
              werewolvesManualMode ? (
                <ManualRoundForm
                  players={manualRoundPlayers}
                  inputs={werewolfManualInputs}
                  onInputsChange={setWerewolfManualInputs}
                  pointStep={manualPointStep}
                  helperText={MANUAL_INPUT_HELPER}
                  sortMode={unlockedSort}
                  onSortChange={setUnlockedSort}
                  onSubmit={() => void handleWerewolvesManualSubmit()}
                  onCancel={() => setShowRoundForm(false)}
                  backLabel="Back to roles"
                  onBack={() => setWerewolvesManualMode(false)}
                  submitError={createRoundMutation.error?.message}
                />
              ) : (
              <>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setWerewolvesManualMode(true)}
                  >
                    Manual input
                  </button>
                </div>
              <form
                className="stack-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleWerewolvesRoundSubmit();
                }}
              >
                <p className="muted">
                  Assign team per player, who survived, and which team(s) won.
                </p>
                <div className="stack-sm">
                  <span>Winning team(s)</span>
                  <div className="checkbox-list player-list-two-col">
                    {WEREWOLF_TEAMS.map((teamId) => (
                      <label key={teamId} className="checkbox-item">
                        <input
                          type="checkbox"
                          checked={werewolfValues.winningTeamIds.includes(teamId)}
                          onChange={(e) =>
                            setWerewolfValues((c) => ({
                              ...c,
                              winningTeamIds: e.target.checked
                                ? [...c.winningTeamIds, teamId]
                                : c.winningTeamIds.filter((t) => t !== teamId),
                            }))
                          }
                        />
                        <span>
                          {teamId.charAt(0).toUpperCase() + teamId.slice(1)}
                        </span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="stack-sm">
                  <span>Survived (alive at end)</span>
                  <div className="player-pill-grid">
                    {sortedUnlockedPlayers.map((player) => (
                      <PlayerPill
                        key={player.playerId}
                        displayName={player.displayName}
                        selected={werewolfValues.survivedIds.includes(
                          player.playerId,
                        )}
                        onToggle={() =>
                          setWerewolfValues((c) => ({
                            ...c,
                            survivedIds: c.survivedIds.includes(player.playerId)
                              ? c.survivedIds.filter(
                                  (id) => id !== player.playerId,
                                )
                              : [...c.survivedIds, player.playerId],
                          }))
                        }
                      />
                    ))}
                  </div>
                </div>
                <div className="stack-sm">
                  <span>Team per player</span>
                  <div className="player-list-two-col">
                    {sortedUnlockedPlayers.map((player) => (
                      <label key={player.playerId} className="stack-xs">
                        <span>{player.displayName}</span>
                        <select
                          value={
                            werewolfValues.playerTeams[player.playerId] ??
                            "villager"
                          }
                          onChange={(e) =>
                            setWerewolfValues((c) => ({
                              ...c,
                              playerTeams: {
                                ...c.playerTeams,
                                [player.playerId]: e.target
                                  .value as WerewolfTeamId,
                              },
                            }))
                          }
                        >
                          {WEREWOLF_TEAMS.map((teamId) => (
                            <option key={teamId} value={teamId}>
                              {teamId.charAt(0).toUpperCase() +
                                teamId.slice(1)}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  </div>
                </div>
                {createRoundMutation.error ? (
                  <p className="form-error">
                    {createRoundMutation.error.message}
                  </p>
                ) : null}
                <div className="inline-actions">
                  <button
                    type="submit"
                    className="primary-button"
                    disabled={werewolfValues.winningTeamIds.length === 0}
                  >
                    Save round
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setShowRoundForm(false)}
                  >
                    Cancel
                  </button>
                </div>
              </form>
              </>
              )
            ) : game.gameTypeId === "basketball" ? (
              basketballManualMode ? (
                <div className="stack-sm">
                  <p className="muted">
                    {copy.gameView.basketballManualHelp(basketballMatchup)}
                  </p>
                  <BasketballTeamPickerSection
                    players={sortedUnlockedPlayers}
                    teamByPlayerId={basketballTeamByPlayerId}
                    onTeamChange={handleBasketballTeamChange}
                    sortMode={unlockedSort}
                    onSortChange={setUnlockedSort}
                    numTeams={basketballTeamCount}
                  />
                  {presetClearedNotice ? (
                    <p className="muted" role="status" aria-live="polite">
                      {copy.gameView.lineupClearedLive}
                    </p>
                  ) : null}
                  {basketballLineupRow}
                  <ManualRoundForm
                    players={basketballManualPlayers}
                    inputs={basketballManualInputs}
                    onInputsChange={setBasketballManualInputs}
                    pointStep={manualPointStep}
                    helperText={MANUAL_INPUT_HELPER}
                    sortMode={unlockedSort}
                    onSortChange={setUnlockedSort}
                    onSubmit={() => void handleBasketballManualSubmit()}
                    onCancel={() => setShowRoundForm(false)}
                    backLabel="Back to scores"
                    onBack={() => setBasketballManualMode(false)}
                    submitError={createRoundMutation.error?.message}
                  />
                </div>
              ) : (
              <>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setBasketballManualMode(true)}
                  >
                    Manual input
                  </button>
                </div>
              <form
                className="stack-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleBasketballRoundSubmit();
                }}
              >
                <p className="muted">
                  {copy.gameView.basketballRoundHelp(basketballTeamCount)}
                </p>
                {basketballTeamCount > MIN_BASKETBALL_TEAM_COUNT ? (
                  <div className="form-grid">
                    <label className="stack-xs">
                      <span>Home team</span>
                      <OptionPillGroup
                        options={basketballTeamLetterOptions}
                        value={basketballMatchup.home}
                        onChange={(letter) => {
                          if (letter) {
                            handleBasketballMatchupChange("home", letter);
                          }
                        }}
                        ariaLabel="Home team for this round"
                      />
                    </label>
                    <label className="stack-xs">
                      <span>Away team</span>
                      <OptionPillGroup
                        options={basketballTeamLetterOptions}
                        value={basketballMatchup.away}
                        onChange={(letter) => {
                          if (letter) {
                            handleBasketballMatchupChange("away", letter);
                          }
                        }}
                        ariaLabel="Away team for this round"
                      />
                    </label>
                  </div>
                ) : null}
                <div className="form-grid">
                  <label className="stack-xs">
                    <span>Scoring</span>
                    <div className="inline-actions">
                      {(["1/2", "2/3"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          className={`pill-button${basketballScoringSystem === mode ? " pill-button--active" : ""}`}
                          onClick={() => setBasketballScoringSystem(mode)}
                        >
                          {mode === "1/2" ? "1s & 2s" : "2s & 3s"}
                        </button>
                      ))}
                    </div>
                  </label>
                </div>
                <div className="form-grid">
                  <label className="stack-xs">
                    <span>Team {basketballMatchup.home} score</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={basketballScores.teamA}
                      onChange={(event) =>
                        setBasketballScores((current) => ({
                          ...current,
                          teamA: event.target.value,
                        }))
                      }
                    />
                  </label>
                  <label className="stack-xs">
                    <span>Team {basketballMatchup.away} score</span>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={basketballScores.teamB}
                      onChange={(event) =>
                        setBasketballScores((current) => ({
                          ...current,
                          teamB: event.target.value,
                        }))
                      }
                    />
                  </label>
                </div>
                <BasketballTeamPickerSection
                  players={sortedUnlockedPlayers}
                  teamByPlayerId={basketballTeamByPlayerId}
                  onTeamChange={handleBasketballTeamChange}
                  sortMode={unlockedSort}
                  onSortChange={setUnlockedSort}
                  numTeams={basketballTeamCount}
                />
                {basketballDisplayEntries && basketballDisplayEntries.length > 0 ? (
                  <div className="stack-xs">
                    <span className="muted">Point preview</span>
                    <ul className="stack-xs muted basketball-point-preview">
                      {basketballDisplayEntries.map((entry) => {
                        const displayName =
                          sortedUnlockedPlayers.find(
                            (player) => player.playerId === entry.playerId,
                          )?.displayName ?? entry.playerId;
                        const rounded = clampToTwoDecimals(entry.pointDelta);
                        return (
                          <li key={entry.playerId}>
                            {displayName}{" "}
                            {rounded > 0 ? "+" : ""}
                            {formatPoints(rounded)}
                          </li>
                        );
                      })}
                      <li>House {formatSignedPoints(basketballDraft?.houseDelta ?? 0)}</li>
                    </ul>
                  </div>
                ) : null}
                {presetClearedNotice ? (
                  <p className="muted" role="status" aria-live="polite">
                    {copy.gameView.lineupClearedLive}
                  </p>
                ) : null}
                {basketballLineupRow}
                {/*
                  No imbalance warning or "Balance to zero" here: scored
                  basketball entries are deliberately not player-zero-sum (the
                  house line absorbs the drift) and are not user-editable, so
                  there is never anything to balance.
                */}
                <RoundFormFooter
                  submitDisabled={isBasketballHistorySettling}
                  onCancel={() => setShowRoundForm(false)}
                  submitError={createRoundMutation.error?.message}
                />
              </form>
              </>
              )
            ) : ftlSeeBottomCardMode ? (
              <form
                className="stack-sm"
                onSubmit={(event) => {
                  event.preventDefault();
                  void handleFtlSeeBottomCardSubmit();
                }}
              >
                <strong>See Bottom Card</strong>
                <p className="muted">
                  The player pays {FTL_SEE_BOTTOM_CARD_COST} points, split evenly
                  across everyone else. It does not count as a round win or loss.
                </p>
                <span>Who used it?</span>
                <OptionPillGroup
                  ariaLabel="Player who used See Bottom Card"
                  options={sortedUnlockedPlayers
                    .filter((player) => !ghostPlayerIds.has(player.playerId))
                    .map((player) => ({
                      value: String(player.playerId),
                      label: player.displayName,
                    }))}
                  value={
                    ftlSeeBottomCardPlayerId === null
                      ? null
                      : String(ftlSeeBottomCardPlayerId)
                  }
                  onChange={(value) =>
                    setFtlSeeBottomCardPlayerId(
                      value === null ? null : Number(value),
                    )
                  }
                />
                <RoundFormFooter
                  submitDisabled={
                    ftlSeeBottomCardPlayerId === null
                  }
                  onCancel={() => setShowRoundForm(false)}
                  backLabel="Use structured scoring"
                  onBack={() => {
                    setFtlSeeBottomCardMode(false);
                    setFtlSeeBottomCardPlayerId(null);
                  }}
                  submitError={createRoundMutation.error?.message}
                />
              </form>
            ) : ftlManualMode ? (
              <ManualRoundForm
                players={manualRoundPlayers}
                inputs={ftlManualInputs}
                onInputsChange={setFtlManualInputs}
                pointStep={manualPointStep}
                helperText={MANUAL_INPUT_HELPER}
                sortMode={unlockedSort}
                onSortChange={setUnlockedSort}
                onSubmit={() => void handleFtlManualSubmit()}
                onCancel={() => setShowRoundForm(false)}
                backLabel="Use structured scoring"
                onBack={() => setFtlManualMode(false)}
                submitError={createRoundMutation.error?.message}
              />
            ) : (
              <>
                <div className="inline-actions">
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setFtlManualMode(true)}
                  >
                    Manual input
                  </button>
                  <button
                    type="button"
                    className="secondary-button"
                    onClick={() => setFtlSeeBottomCardMode(true)}
                  >
                    See Bottom Card
                  </button>
                </div>
                <form
                  className="stack-sm"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void handleFightTheLandlordRoundSubmit();
                  }}
                >
                  <label className="stack-xs">
                    <span>Outcome</span>
                    <select
                      value={landlordValues.outcome}
                      onChange={(event) =>
                        setLandlordValues((current) => ({
                          ...current,
                          outcome: event.target.value as "won" | "lost",
                        }))
                      }
                    >
                      <option value="won">Landlord side won</option>
                      <option value="lost">Landlord side lost</option>
                    </select>
                  </label>
                  <div className="stack-sm">
                    <span>Landlord side (selections per player)</span>
                    {tracksLandlordCaller ? (
                      <p className="muted">
                        Tick the one player who called Landlord. The first
                        player you add is ticked for you; the others are
                        Landlord Friends.
                      </p>
                    ) : null}
                    <PlayerSortButtons
                      sortMode={unlockedSort}
                      onSortChange={setUnlockedSort}
                    />
                    <div className="player-list-two-col">
                      {sortedUnlockedPlayers.map((player) => (
                        <div key={player.playerId} className="stack-xs">
                          <span>{player.displayName}</span>
                          <div className="inline-actions point-input-row">
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Decrease landlord side selections for ${player.displayName}`}
                              onClick={() =>
                                setLandlordValues((c) => {
                                  const current =
                                    c.selections[player.playerId] ?? 0;
                                  const next = Math.max(0, current - 1);
                                  return setLandlordSelection(c, player.playerId, next);
                                })
                              }
                            >
                              −
                            </button>
                            <input
                              type="number"
                              min="0"
                              max="9"
                              aria-label={`Landlord side selections for ${player.displayName}`}
                              value={landlordValues.selections[player.playerId] ?? 0}
                              onChange={(e) =>
                                setLandlordValues((c) => {
                                  const raw = parseInt(e.target.value, 10);
                                  const next = Number.isNaN(raw)
                                    ? 0
                                    : Math.min(9, Math.max(0, raw));
                                  return setLandlordSelection(c, player.playerId, next);
                                })
                              }
                              className="input-landlord-count"
                            />
                            <button
                              type="button"
                              className="icon-button"
                              aria-label={`Increase landlord side selections for ${player.displayName}`}
                              onClick={() =>
                                setLandlordValues((c) => {
                                  const current =
                                    c.selections[player.playerId] ?? 0;
                                  const next = Math.min(9, current + 1);
                                  return setLandlordSelection(c, player.playerId, next);
                                })
                              }
                            >
                              +
                            </button>
                          </div>
                          {tracksLandlordCaller ? (
                            <label className="checkbox-item">
                              <input
                                type="checkbox"
                                aria-label={`${player.displayName} called Landlord`}
                                checked={
                                  landlordValues.callerId === player.playerId
                                }
                                disabled={
                                  (landlordValues.selections[player.playerId] ??
                                    0) < 1
                                }
                                onChange={(event) => {
                                  const { checked } = event.target;
                                  setLandlordValues((c) => ({
                                    ...c,
                                    callerId: checked ? player.playerId : null,
                                  }));
                                }}
                              />
                              <span>Landlord</span>
                            </label>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </div>
                  <label className="stack-xs">
                    <span>Game multiplier</span>
                    <div className="inline-actions point-input-row">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Decrease game multiplier"
                        onClick={() =>
                          setLandlordValues((c) => ({
                            ...c,
                            gameMultiplier: Math.max(1, c.gameMultiplier - 1),
                          }))
                        }
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="1"
                        value={landlordValues.gameMultiplier}
                        onChange={(e) =>
                          setLandlordValues((c) => ({
                            ...c,
                            gameMultiplier: Math.max(
                              1,
                              parseInt(e.target.value, 10) || 1,
                            ),
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Increase game multiplier"
                        onClick={() =>
                          setLandlordValues((c) => ({
                            ...c,
                            gameMultiplier: c.gameMultiplier + 1,
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </label>
                  <label className="stack-xs">
                    <span># of Bombs</span>
                    <div className="inline-actions point-input-row">
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Decrease number of bombs"
                        onClick={() =>
                          setLandlordValues((c) => ({
                            ...c,
                            numBombs: Math.max(0, c.numBombs - 1),
                          }))
                        }
                      >
                        −
                      </button>
                      <input
                        type="number"
                        min="0"
                        value={landlordValues.numBombs}
                        onChange={(e) =>
                          setLandlordValues((c) => ({
                            ...c,
                            numBombs: Math.max(
                              0,
                              parseInt(e.target.value, 10) || 0,
                            ),
                          }))
                        }
                      />
                      <button
                        type="button"
                        className="icon-button"
                        aria-label="Increase number of bombs"
                        onClick={() =>
                          setLandlordValues((c) => ({
                            ...c,
                            numBombs: c.numBombs + 1,
                          }))
                        }
                      >
                        +
                      </button>
                    </div>
                  </label>
                  {createRoundMutation.error ? (
                    <p className="form-error">{createRoundMutation.error.message}</p>
                  ) : null}
                  <div className="inline-actions">
                    <button type="submit" className="primary-button">
                      Save round
                    </button>
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => setShowRoundForm(false)}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              </>
            )}
          </div>
        ) : null}

        <div className="stack-xs">
          <PlayerSortButtons
            sortMode={gamePlayersSort}
            onSortChange={setGamePlayersSort}
          />
        </div>
        <ul className="list-reset stack-sm player-list-two-col">
          {sortedGamePlayers.map((player) => {
            const formattedTotal = formatPoints(player.total);
            return (
              <li
                key={player.gamePlayerId}
                className={player.isLocked ? "list-item player-list-item-locked" : "list-item"}
              >
                <div className="stack-xs">
                  <strong className="text-wrap-safe">
                    {player.displayName}
                    {player.isScoreNeutralHidden ? (
                      <span className="pill pill-small"> Ghost</span>
                    ) : null}
                  </strong>
                  <p
                    className={
                      player.isScoreNeutralHidden
                        ? "score-neutral"
                        : player.total > 0
                          ? "score-positive"
                          : player.total < 0
                            ? "score-negative"
                            : "score-neutral"
                    }
                  >
                    {player.isScoreNeutralHidden
                      ? "0 (ghost)"
                      : player.total > 0
                        ? `+${formattedTotal}`
                        : formattedTotal}
                  </p>
                </div>
                <div className="inline-actions player-row-actions">
                  <div className="icon-actions-stack">
                    <button
                      type="button"
                      className={
                        player.isLocked
                          ? "icon-button icon-button-sm icon-button-active"
                          : "icon-button icon-button-sm"
                      }
                      disabled={
                        !isAdmin ||
                        game.status === "settled" ||
                        isPendingId(player.gamePlayerId)
                      }
                      aria-label={`${player.isLocked ? "Unlock" : "Lock"} ${player.displayName}`}
                      onClick={() =>
                        togglePlayerLockMutation.mutate({
                          gamePlayerId: player.gamePlayerId,
                          isLocked: !player.isLocked,
                          displayName: player.displayName,
                        })
                      }
                    >
                      <IconGlyph name={player.isLocked ? "unlock" : "lock"} />
                    </button>
                    <button
                      type="button"
                      className="icon-button icon-button-sm"
                      disabled={
                        !isAdmin ||
                        game.status === "settled" ||
                        isPendingId(player.gamePlayerId)
                      }
                      aria-label={`Delete ${player.displayName} from this game`}
                      onClick={() => {
                        const shouldRemove = window.confirm(
                          `Remove ${player.displayName} from this game?`,
                        );

                        if (!shouldRemove) {
                          return;
                        }

                        removeGamePlayerMutation.mutate({
                          gamePlayerId: player.gamePlayerId,
                          displayName: player.displayName,
                        });
                      }}
                    >
                      <IconGlyph name="trash" />
                    </button>
                  </div>
                </div>
            </li>
            );
          })}
        </ul>

        <div className="inline-actions space-between">
          <strong>Game total: {formatPoints(totalPoints)}</strong>
          <button
            type="button"
            className="primary-button"
            disabled={
              !isAdmin ||
              game.status === "settled" ||
              game.players.length < 2 ||
              // Never settle on a round that might still fail to save.
              hasUnsavedGameEdits
            }
            onClick={() => {
              const message =
                game.moneyPerPointCents === 0
                  ? copy.gameView.settleConfirmNoMoney
                  : copy.gameView.settleConfirm;
              const shouldSettle = window.confirm(message);

              if (!shouldSettle) {
                return;
              }

              void calculateSettlementMutation.mutateAsync();
            }}
          >
            {copy.gameView.settle}
          </button>
        </div>
      </article>

      {game.settlement ? (
        <article className="card stack-sm">
          <SectionHeader
            eyebrow={copy.gameView.settlementEyebrow}
            title={formatDateTime(game.settlement.createdAt)}
            actions={
              <button
                type="button"
                className="secondary-button"
                disabled={!isAdmin}
                onClick={() => {
                  const shouldUndo = window.confirm(
                    copy.gameView.settlementUndoConfirm,
                  );

                  if (!shouldUndo) {
                    return;
                  }

                  void undoSettlementMutation.mutateAsync();
                }}
              >
                {copy.gameView.undoSettlement}
              </button>
            }
          />
          <ul className="list-reset stack-sm">
            {game.settlement.transfers.map((transfer) => (
              <li key={transfer.id} className="list-item">
                <div className="stack-xs">
                  <strong className="text-wrap-safe">
                    {transfer.fromLabel} {"->"} {transfer.toLabel}
                  </strong>
                  <p className="muted">{formatMoneyCents(transfer.amountCents)}</p>
                </div>
              </li>
            ))}
          </ul>
        </article>
      ) : null}

      <article className="card stack-sm">
        <SectionHeader
          eyebrow={copy.gameView.history}
          title={copy.gameView.historyOrder}
          status={
            <span className="pill">
              {game.rounds.length} rounds
            </span>
          }
        />

        {game.rounds.length === 0 ? (
          <p className="muted">{copy.gameView.noRounds}</p>
        ) : (
          <ul className="list-reset stack-sm">
            {game.rounds.map((round) => (
              <li key={round.id} className="list-item">
                <div className="stack-xs">
                  <strong>
                    Round {round.roundNumber}
                    {basketballRoundPredictionSuffixByRoundId.get(round.id) ? (
                      <>
                        {", "}
                        <span className="muted">
                          {basketballRoundPredictionSuffixByRoundId.get(round.id)}
                        </span>
                      </>
                    ) : null}
                  </strong>
                  <p className="muted round-summary-clamp">{round.summaryText}</p>
                  <p className="muted">
                    {isPendingId(round.id)
                      ? copy.gameView.savingRound
                      : formatDateTime(round.createdAt)}
                  </p>
                </div>
                <button
                  type="button"
                  className="icon-button"
                  disabled={!isAdmin || isPendingId(round.id)}
                  aria-label={`Delete round ${round.roundNumber}`}
                  onClick={() => {
                    const shouldDelete = window.confirm(
                      `Delete round ${round.roundNumber}?`,
                    );

                    if (!shouldDelete) {
                      return;
                    }

                    deleteRoundMutation.mutate({
                      roundId: round.id,
                      roundNumber: round.roundNumber,
                    });
                  }}
                >
                  <IconGlyph name="trash" />
                </button>
              </li>
            ))}
          </ul>
        )}
      </article>
    </section>
  );
}
