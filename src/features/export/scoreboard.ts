import type { GameDetails } from "../../lib/api/types";
import { getGameTypeOption } from "../game-types";

export type ScoreboardRow = {
  playerId: number;
  /** Competition ranking: tied totals share a rank ("1, 2, 2, 4"). */
  rank: number;
  displayName: string;
  total: number;
  /** `total` converted to money, or null when the game has no money per point. */
  moneyCents: number | null;
  roundsPlayed: number;
  roundsWon: number;
};

export type Scoreboard = {
  /** "Final scores" once the game is settled, otherwise "Scores". */
  eyebrow: string;
  title: string;
  subtitle: string;
  roundCount: number;
  rows: ScoreboardRow[];
};

/**
 * Ranked scores for one game, highest first, ready to draw. Ghost players are
 * left out: they always score 0 and are not real participants.
 */
export function buildScoreboard(
  game: Pick<
    GameDetails,
    | "displayName"
    | "gameTypeId"
    | "status"
    | "moneyPerPointCents"
    | "createdAt"
    | "endedAt"
    | "players"
    | "rounds"
  >,
  options: { formatDate?: (iso: string) => string } = {},
): Scoreboard {
  const roundsPlayed = new Map<number, number>();
  const roundsWon = new Map<number, number>();
  for (const round of game.rounds) {
    for (const entry of round.entries) {
      roundsPlayed.set(entry.playerId, (roundsPlayed.get(entry.playerId) ?? 0) + 1);
      if (entry.pointDelta > 0) {
        roundsWon.set(entry.playerId, (roundsWon.get(entry.playerId) ?? 0) + 1);
      }
    }
  }

  const sorted = game.players
    .filter((player) => !player.isScoreNeutralHidden)
    .slice()
    .sort(
      (a, b) =>
        b.total - a.total ||
        a.displayName.localeCompare(b.displayName, undefined, { sensitivity: "base" }),
    );

  const rows: ScoreboardRow[] = [];
  sorted.forEach((player, index) => {
    const previous = rows[index - 1];
    const rank =
      previous && sameScore(previous.total, player.total) ? previous.rank : index + 1;
    rows.push({
      playerId: player.playerId,
      rank,
      displayName: player.displayName,
      total: player.total,
      moneyCents:
        game.moneyPerPointCents > 0
          ? roundHalfAwayFromZero(player.total * game.moneyPerPointCents)
          : null,
      roundsPlayed: roundsPlayed.get(player.playerId) ?? 0,
      roundsWon: roundsWon.get(player.playerId) ?? 0,
    });
  });

  const formatDate =
    options.formatDate ??
    ((iso: string) =>
      new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(iso)));
  const typeName = getGameTypeOption(game.gameTypeId)?.name ?? game.gameTypeId;
  const roundCount = game.rounds.length;

  return {
    eyebrow: game.status === "settled" ? "Final scores" : "Scores",
    title: game.displayName,
    subtitle: [
      typeName,
      formatDate(game.endedAt ?? game.createdAt),
      `${roundCount} ${roundCount === 1 ? "round" : "rounds"}`,
    ].join(" · "),
    roundCount,
    rows,
  };
}

function roundHalfAwayFromZero(value: number) {
  return Math.sign(value) * Math.round(Math.abs(value));
}

function sameScore(a: number, b: number) {
  return Math.abs(a - b) < 1e-9;
}

/** A file name like `mulberry-friday-poker-2026-11-30.png`. */
export function scoreboardFileName(title: string, now = new Date()) {
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  const pad = (value: number) => String(value).padStart(2, "0");
  const date = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  return `mulberry-${slug ? `${slug}-` : ""}${date}.png`;
}
