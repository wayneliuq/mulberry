import { useCallback, useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router-dom";
import { gameTypeOptions } from "../features/game-types";
import type { GameTypeId } from "../features/game-types/types";
import { IconGlyph } from "../features/ui/IconGlyph";
import { copy } from "../features/ui/copy";
import { rankCellClass, scoreClassForSignedValue } from "../features/ui/tableDisplay";
import { RoundWinRateCell } from "../features/ui/RoundWinRateCell";
import { SectionHeader } from "../features/ui/SectionHeader";
import { BasketballSeasonToolbar } from "../features/basketball/BasketballSeasonToolbar";
import { useBasketballSeasons } from "../features/basketball/useBasketballSeasons";
import { useFtlSeasons } from "../features/ftl/useFtlSeasons";
import { useHoldemSeasons } from "../features/texas-holdem/useHoldemSeasons";
import { SeasonToolbar } from "../features/seasons/SeasonToolbar";
import { keepMoneyPlayers } from "../lib/api/leaderboardFilter";
import { fetchLeaderboards } from "../lib/api/read";
import { FTL_LEADERBOARD_MIN_ROUNDS } from "../lib/api/leaderboardFilter";
import { formatAveragePoints, formatMoneyCents, formatPoints } from "../lib/format";
import type {
  FamilyLeaderboardRow,
  PlayerLeaderboardRow,
} from "../lib/api/types";

const SHOW_MONEY_STORAGE_KEY = "mulberry.leaderboards.show-money";

type SortColumn =
  | "displayName"
  | "totalPoints"
  | "avgPointsPerRound"
  | "totalMoneyCents"
  | "roundsWonPct";
type SortDir = "asc" | "desc";

function readShowMoneyFromStorage(): boolean {
  try {
    return window.localStorage.getItem(SHOW_MONEY_STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

function writeShowMoneyToStorage(value: boolean) {
  try {
    if (value) {
      window.localStorage.setItem(SHOW_MONEY_STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(SHOW_MONEY_STORAGE_KEY);
    }
  } catch {
    /* ignore quota / private mode */
  }
}

/** Competition ranking by totalPoints descending (1, 2, 2, 4). */
function buildPointsRankMap<T extends { totalPoints: number }>(
  rows: T[],
  getKey: (row: T) => string,
): Map<string, number> {
  const sorted = [...rows].sort((a, b) => b.totalPoints - a.totalPoints);
  const map = new Map<string, number>();
  let rank = 1;
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted[i]!;
    if (i > 0 && row.totalPoints !== sorted[i - 1]!.totalPoints) {
      rank = i + 1;
    }
    map.set(getKey(row), rank);
  }
  return map;
}

function SortableTh({
  label,
  column,
  sortColumn,
  sortDir,
  onSort,
  className,
  stickyName = false,
  hideOnNarrow = false,
}: {
  label: string;
  column: SortColumn;
  sortColumn: SortColumn | null;
  sortDir: SortDir;
  onSort: (col: SortColumn) => void;
  className?: string;
  stickyName?: boolean;
  hideOnNarrow?: boolean;
}) {
  const isActive = sortColumn === column;
  const thClass = [
    className,
    stickyName ? "th-sticky-name" : "",
    isActive ? "th-sort-active" : "",
    hideOnNarrow ? "col-hide-narrow" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <th
      scope="col"
      className={thClass || undefined}
      aria-sort={isActive ? (sortDir === "asc" ? "ascending" : "descending") : undefined}
    >
      <button
        type="button"
        className={isActive ? "sortable-th sortable-th-active" : "sortable-th"}
        onClick={() => onSort(column)}
      >
        <span>{label}</span>
        {isActive ? (
          <IconGlyph
            name={sortDir === "asc" ? "sort-asc" : "sort-desc"}
            size={12}
            className="sortable-th-icon"
            title={sortDir === "asc" ? "Sorted ascending" : "Sorted descending"}
          />
        ) : null}
      </button>
    </th>
  );
}

function RankCell({ rank }: { rank: number | undefined }) {
  return (
    <td className={rankCellClass(rank)}>
      <span className="rank-chip">{rank ?? "—"}</span>
    </td>
  );
}

const DEFAULT_LEADERBOARD_GAME_TYPE: GameTypeId = "basketball";

export function LeaderboardsPage() {
  const { gameTypeId: gameTypeParam } = useParams<{ gameTypeId?: string }>();
  const navigate = useNavigate();
  // There is no cross-game "All" leaderboard: /leaderboards (and any unknown
  // game type) shows basketball.
  const selectedGameType = useMemo<GameTypeId>(() => {
    const valid = gameTypeOptions.some((option) => option.id === gameTypeParam);
    return valid ? (gameTypeParam as GameTypeId) : DEFAULT_LEADERBOARD_GAME_TYPE;
  }, [gameTypeParam]);
  const [showMoney, setShowMoney] = useState(readShowMoneyFromStorage);
  const [playerSort, setPlayerSort] = useState<{
    column: SortColumn;
    dir: SortDir;
  }>({ column: "totalPoints", dir: "desc" });
  const [familySort, setFamilySort] = useState<{
    column: SortColumn;
    dir: SortDir;
  }>({ column: "totalPoints", dir: "desc" });

  const handleShowMoneyChange = useCallback(
    (next: boolean) => {
      setShowMoney(next);
      writeShowMoneyToStorage(next);
    },
    [],
  );

  useEffect(() => {
    const valid = gameTypeOptions.some((option) => option.id === gameTypeParam);
    if (!valid) {
      navigate(`/leaderboards/${DEFAULT_LEADERBOARD_GAME_TYPE}`, { replace: true });
    }
  }, [gameTypeParam, navigate]);

  const navigateToFilter = useCallback(
    (gameType: GameTypeId) => {
      navigate(`/leaderboards/${gameType}`);
    },
    [navigate],
  );

  const isBasketballLeaderboard = selectedGameType === "basketball";
  const {
    seasons,
    selectedSeasonId,
    setSelectedSeasonId,
    noticeText,
    seasonsQuery,
  } = useBasketballSeasons(isBasketballLeaderboard);

  const isFtlLeaderboard = selectedGameType === "fight-the-landlord";
  const ftlSeasons = useFtlSeasons(isFtlLeaderboard);
  const isHoldemLeaderboard = selectedGameType === "texas-holdem";
  const holdemSeasons = useHoldemSeasons(isHoldemLeaderboard);
  // Fight the Landlord and Texas Hold'em both run in calendar-year seasons.
  const calendarSeasons = isFtlLeaderboard
    ? ftlSeasons
    : isHoldemLeaderboard
      ? holdemSeasons
      : null;
  const calendarSeasonId = calendarSeasons?.selectedSeasonId ?? null;
  // Hold'em has too few rounds a year for a minimum, so everyone is listed.
  const applyMinRoundsFilter =
    (isBasketballLeaderboard && selectedSeasonId != null) || isFtlLeaderboard;

  const leaderboardsQuery = useQuery({
    queryKey: [
      "leaderboards",
      selectedGameType,
      calendarSeasons ? calendarSeasonId : selectedSeasonId,
      applyMinRoundsFilter,
    ],
    queryFn: () =>
      fetchLeaderboards(
        selectedGameType,
        isBasketballLeaderboard && selectedSeasonId != null
          ? {
              basketballSeasonId: selectedSeasonId,
              applyMinRoundsFilter,
            }
          : calendarSeasons
            ? {
                ...(calendarSeasonId != null ? { calendarSeasonId } : {}),
                applyMinRoundsFilter,
                ...(isFtlLeaderboard
                  ? { minRounds: FTL_LEADERBOARD_MIN_ROUNDS }
                  : {}),
              }
            : undefined,
      ),
    enabled: isBasketballLeaderboard
      ? selectedSeasonId !== null
      : calendarSeasons
        ? calendarSeasonId !== null
        : true,
  });
  const rawPlayerRows = leaderboardsQuery.data?.players ?? [];
  const rawFamilyRows = leaderboardsQuery.data?.families ?? [];

  const familiesWithRounds = useMemo(
    () =>
      rawFamilyRows.filter((row) => row.roundsWon + row.roundsLost > 0),
    [rawFamilyRows],
  );

  const playerPointsRankById = useMemo(
    () =>
      buildPointsRankMap(rawPlayerRows, (row) => String(row.playerId)),
    [rawPlayerRows],
  );

  const familyPointsRankById = useMemo(
    () =>
      buildPointsRankMap(familiesWithRounds, (row) => row.familyId),
    [familiesWithRounds],
  );

  // Ranks above still come from the full list, so the toggle never changes them.
  const onlyMoneyPlayers =
    showMoney && (isFtlLeaderboard || isHoldemLeaderboard);

  const playerRows = useMemo(() => {
    const rows = onlyMoneyPlayers
      ? keepMoneyPlayers(rawPlayerRows)
      : [...rawPlayerRows];
    const dir = playerSort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      let cmp = 0;
      switch (playerSort.column) {
        case "displayName":
          cmp = a.displayName.localeCompare(b.displayName, undefined, {
            sensitivity: "base",
          });
          break;
        case "totalPoints":
          cmp = a.totalPoints - b.totalPoints;
          break;
        case "avgPointsPerRound":
          cmp =
            (a.avgPointsPerRound ?? -Infinity) -
              (b.avgPointsPerRound ?? -Infinity) || 0;
          break;
        case "totalMoneyCents":
          cmp = a.totalMoneyCents - b.totalMoneyCents;
          break;
        case "roundsWonPct": {
          const totalA = a.roundsWon + a.roundsLost;
          const totalB = b.roundsWon + b.roundsLost;
          const pctA = totalA > 0 ? a.roundsWon / totalA : 0;
          const pctB = totalB > 0 ? b.roundsWon / totalB : 0;
          cmp = pctA - pctB;
          if (cmp === 0) {
            cmp = totalA - totalB;
          }
          break;
        }
        default:
          break;
      }
      return cmp * dir;
    });
    return rows;
  }, [rawPlayerRows, playerSort, onlyMoneyPlayers]);

  const familyRows = useMemo(() => {
    const rows = [...familiesWithRounds];
    const dir = familySort.dir === "asc" ? 1 : -1;
    rows.sort((a, b) => {
      let cmp = 0;
      switch (familySort.column) {
        case "displayName":
          cmp = a.familyName.localeCompare(b.familyName, undefined, {
            sensitivity: "base",
          });
          break;
        case "totalPoints":
          cmp = a.totalPoints - b.totalPoints;
          break;
        case "totalMoneyCents":
          cmp = a.totalMoneyCents - b.totalMoneyCents;
          break;
        case "roundsWonPct": {
          const totalA = a.roundsWon + a.roundsLost;
          const totalB = b.roundsWon + b.roundsLost;
          const pctA = totalA > 0 ? a.roundsWon / totalA : 0;
          const pctB = totalB > 0 ? b.roundsWon / totalB : 0;
          cmp = pctA - pctB;
          if (cmp === 0) {
            cmp = totalA - totalB;
          }
          break;
        }
        default:
          break;
      }
      return cmp * dir;
    });
    return rows;
  }, [familiesWithRounds, familySort]);

  function handlePlayerSort(column: SortColumn) {
    setPlayerSort((prev) => ({
      column,
      dir:
        prev.column === column && prev.dir === "desc" ? "asc" : "desc",
    }));
  }

  function handleFamilySort(column: SortColumn) {
    setFamilySort((prev) => ({
      column,
      dir:
        prev.column === column && prev.dir === "desc" ? "asc" : "desc",
    }));
  }

  return (
    <section className="stack-lg">
      {isBasketballLeaderboard ? (
        <BasketballSeasonToolbar
          seasons={seasons}
          selectedSeasonId={selectedSeasonId}
          onSeasonChange={setSelectedSeasonId}
          noticeText={noticeText}
          isLoading={seasonsQuery.isLoading}
        />
      ) : null}
      {calendarSeasons ? (
        <SeasonToolbar
          seasons={calendarSeasons.seasons}
          selectedSeasonId={calendarSeasonId}
          onSeasonChange={calendarSeasons.setSelectedSeasonId}
          noticeText={calendarSeasons.noticeText}
          isLoading={calendarSeasons.seasonsQuery.isLoading}
        />
      ) : null}
      {calendarSeasons?.seasonsQuery.isError ? (
        <p className="form-error">
          {calendarSeasons.seasonsQuery.error instanceof Error
            ? calendarSeasons.seasonsQuery.error.message
            : "Could not load seasons."}
        </p>
      ) : null}
      <article className="card stack-sm">
        <SectionHeader
          eyebrow={copy.leaderboards.eyebrow}
          title={copy.leaderboards.title}
        />
        <div className="stack-xs leaderboard-header-controls">
          <div className="filter-row" role="tablist" aria-label="Game filters">
              {gameTypeOptions.map((option) => (
                <button
                  key={option.id}
                  type="button"
                  className={
                    selectedGameType === option.id
                      ? "filter-toggle filter-toggle-active"
                      : "filter-toggle"
                  }
                  onClick={() => navigateToFilter(option.id)}
                >
                  <IconGlyph name={option.icon} className="filter-toggle-icon" />
                  <span className="filter-toggle-label">{option.name}</span>
                </button>
              ))}
            </div>
            <label className="leaderboard-show-money">
              <input
                type="checkbox"
                checked={showMoney}
                onChange={(event) =>
                  handleShowMoneyChange(event.target.checked)
                }
              />
              <span>{copy.leaderboards.showMoney}</span>
            </label>
          </div>

        {leaderboardsQuery.isLoading ? (
          <p className="muted">{copy.leaderboards.loading}</p>
        ) : null}
        {leaderboardsQuery.error ? (
          <p className="form-error">{leaderboardsQuery.error.message}</p>
        ) : null}

        {!leaderboardsQuery.isLoading &&
        !leaderboardsQuery.error &&
        playerRows.length === 0 ? (
          <p className="muted">
            {isFtlLeaderboard
              ? copy.leaderboards.emptyFtlPlayers(FTL_LEADERBOARD_MIN_ROUNDS)
              : copy.leaderboards.emptyPlayers}
          </p>
        ) : null}

        <div className="standings-table-container">
          <table className="standings-table">
            <thead>
              <tr>
                <th scope="col" className="th-rank numeric">
                  #
                </th>
                <SortableTh
                  label="Player"
                  column="displayName"
                  sortColumn={playerSort.column}
                  sortDir={playerSort.dir}
                  onSort={handlePlayerSort}
                  stickyName
                />
                <SortableTh
                  label="Pts"
                  column="totalPoints"
                  sortColumn={playerSort.column}
                  sortDir={playerSort.dir}
                  onSort={handlePlayerSort}
                  className="numeric"
                />
                {isFtlLeaderboard ? (
                  <SortableTh
                    label={copy.leaderboards.avgPerRound}
                    column="avgPointsPerRound"
                    sortColumn={playerSort.column}
                    sortDir={playerSort.dir}
                    onSort={handlePlayerSort}
                    className="numeric"
                  />
                ) : null}
                {showMoney ? (
                  <SortableTh
                    label="$"
                    column="totalMoneyCents"
                    sortColumn={playerSort.column}
                    sortDir={playerSort.dir}
                    onSort={handlePlayerSort}
                    className="numeric"
                  />
                ) : null}
                <SortableTh
                  label={copy.leaderboards.winRate}
                  column="roundsWonPct"
                  sortColumn={playerSort.column}
                  sortDir={playerSort.dir}
                  onSort={handlePlayerSort}
                  className="numeric th-win-rate"
                />
              </tr>
            </thead>
            <tbody>
              {playerRows.map((row) => {
                const rank = playerPointsRankById.get(String(row.playerId));
                return (
                  <tr key={row.playerId}>
                    <RankCell rank={rank} />
                    <td className="text-wrap-safe td-primary td-sticky-name">
                      {row.displayName}
                    </td>
                    <td className="numeric">
                      <span className={scoreClassForSignedValue(row.totalPoints)}>
                        {formatPoints(row.totalPoints)}
                      </span>
                    </td>
                    {isFtlLeaderboard ? (
                      <td className="numeric">
                        {row.avgPointsPerRound === null ? (
                          "—"
                        ) : (
                          <span
                            className={scoreClassForSignedValue(
                              row.avgPointsPerRound,
                            )}
                          >
                            {formatAveragePoints(row.avgPointsPerRound)}
                          </span>
                        )}
                      </td>
                    ) : null}
                    {showMoney ? (
                      <td className="numeric">
                        {formatMoneyCents(row.totalMoneyCents)}
                      </td>
                    ) : null}
                    <td className="numeric td-win-rate">
                      <RoundWinRateCell row={row} />
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {isFtlLeaderboard && playerRows.length > 0 ? (
          <p className="muted">{copy.leaderboards.avgPerRoundNote}</p>
        ) : null}
      </article>

      <article className="card stack-sm">
        <SectionHeader
          eyebrow={copy.leaderboards.familiesEyebrow}
          title={copy.leaderboards.familiesEyebrow}
          status={<span className="pill">{familyRows.length} families</span>}
        />

        {familyRows.length === 0 ? (
          <p className="muted">{copy.leaderboards.familiesEmpty}</p>
        ) : (
          <div className="standings-table-container">
            <table className="standings-table">
              <thead>
                <tr>
                  <th scope="col" className="th-rank numeric">
                    #
                  </th>
                  <SortableTh
                    label="Family"
                    column="displayName"
                    sortColumn={familySort.column}
                    sortDir={familySort.dir}
                    onSort={handleFamilySort}
                    stickyName
                  />
                  <th scope="col">Members</th>
                  <SortableTh
                    label="Pts"
                    column="totalPoints"
                    sortColumn={familySort.column}
                    sortDir={familySort.dir}
                    onSort={handleFamilySort}
                    className="numeric"
                  />
                  {showMoney ? (
                    <SortableTh
                      label="$"
                      column="totalMoneyCents"
                      sortColumn={familySort.column}
                      sortDir={familySort.dir}
                      onSort={handleFamilySort}
                      className="numeric"
                    />
                  ) : null}
                  <SortableTh
                    label={copy.leaderboards.winRate}
                    column="roundsWonPct"
                    sortColumn={familySort.column}
                    sortDir={familySort.dir}
                    onSort={handleFamilySort}
                    className="numeric th-win-rate"
                  />
                </tr>
              </thead>
              <tbody>
                {familyRows.map((family) => {
                  const rank = familyPointsRankById.get(family.familyId);
                  return (
                    <tr key={family.familyId}>
                      <RankCell rank={rank} />
                      <td className="text-wrap-safe td-primary td-sticky-name">
                        {family.familyName}
                      </td>
                      <td className="text-wrap-safe td-secondary">
                        <span className="members-cell-clamp">
                          {family.memberNames.join(", ")}
                        </span>
                      </td>
                      <td className="numeric">
                        <span className={scoreClassForSignedValue(family.totalPoints)}>
                          {formatPoints(family.totalPoints)}
                        </span>
                      </td>
                      {showMoney ? (
                        <td className="numeric">
                          {formatMoneyCents(family.totalMoneyCents)}
                        </td>
                      ) : null}
                      <td className="numeric td-win-rate">
                        <RoundWinRateCell row={family} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </article>

    </section>
  );
}
