import { formatMoneyCents, formatPoints } from "../../lib/format";
import type { Scoreboard, ScoreboardRow } from "./scoreboard";

/**
 * Draws a ranked scoreboard as a PNG-ready canvas. Colors follow the app's
 * dark theme (src/styles.css) so the image looks like Mulberry.
 */

const WIDTH = 1080;
const PAD_X = 64;
const PAD_TOP = 72;
const HEADER_HEIGHT = 196;
const ROW_HEIGHT = 116;
const ROW_GAP = 14;
const FOOTER_HEIGHT = 104;

const COLORS = {
  background: "#121318",
  glow: "rgba(168, 199, 250, 0.16)",
  card: "#1b1b1f",
  cardBorder: "#2c2e34",
  badge: "#2a2c33",
  primary: "#a8c7fa",
  text: "#e3e2e6",
  muted: "#8c9099",
  positive: "#73f0b8",
  negative: "#ff8fa3",
  neutral: "#c4c6d0",
  medals: ["#f5c76b", "#d3dae5", "#dba27a"],
  onMedal: "#1b1b1f",
};

const SANS = `"Inter", "Roboto", system-ui, -apple-system, sans-serif`;
const MONO = `"IBM Plex Mono", ui-monospace, menlo, consolas, monospace`;

export function scoreboardCanvasHeight(rowCount: number) {
  const rows = Math.max(rowCount, 1);
  return PAD_TOP + HEADER_HEIGHT + rows * ROW_HEIGHT + (rows - 1) * ROW_GAP + FOOTER_HEIGHT;
}

/** Waits (briefly) for the app's web fonts so the canvas does not fall back. */
export async function loadScoreboardFonts(timeoutMs = 1500) {
  if (typeof document === "undefined" || !document.fonts?.load) {
    return;
  }
  const loads = Promise.all([
    document.fonts.load(`700 60px "Inter"`),
    document.fonts.load(`600 38px "Inter"`),
    document.fonts.load(`500 26px "Inter"`),
    document.fonts.load(`600 44px "IBM Plex Mono"`),
  ]).catch(() => undefined);
  await Promise.race([loads, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}

export function drawScoreboard(
  ctx: CanvasRenderingContext2D,
  scoreboard: Scoreboard,
  exportedAt: string,
) {
  const height = scoreboardCanvasHeight(scoreboard.rows.length);

  // Background with a soft glow behind the header.
  ctx.fillStyle = COLORS.background;
  ctx.fillRect(0, 0, WIDTH, height);
  const glow = ctx.createRadialGradient(WIDTH * 0.2, 0, 0, WIDTH * 0.2, 0, WIDTH * 0.9);
  glow.addColorStop(0, COLORS.glow);
  glow.addColorStop(1, "rgba(168, 199, 250, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, WIDTH, height);

  // Header.
  const contentWidth = WIDTH - PAD_X * 2;
  ctx.textBaseline = "alphabetic";
  ctx.textAlign = "left";
  ctx.fillStyle = COLORS.primary;
  ctx.font = `700 24px ${SANS}`;
  drawSpacedText(ctx, scoreboard.eyebrow.toUpperCase(), PAD_X, PAD_TOP + 24, 3);

  ctx.fillStyle = COLORS.text;
  ctx.font = `700 60px ${SANS}`;
  ctx.fillText(fitText(ctx, scoreboard.title, contentWidth), PAD_X, PAD_TOP + 100);

  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 28px ${SANS}`;
  ctx.fillText(fitText(ctx, scoreboard.subtitle, contentWidth), PAD_X, PAD_TOP + 148);

  // Rows.
  const maxAbs = Math.max(0, ...scoreboard.rows.map((row) => Math.abs(row.total)));
  let y = PAD_TOP + HEADER_HEIGHT;
  if (scoreboard.rows.length === 0) {
    ctx.fillStyle = COLORS.muted;
    ctx.font = `500 32px ${SANS}`;
    ctx.fillText("No players yet.", PAD_X, y + ROW_HEIGHT / 2 + 10);
  }
  for (const row of scoreboard.rows) {
    drawRow(ctx, row, y, maxAbs);
    y += ROW_HEIGHT + ROW_GAP;
  }

  // Footer.
  const footerY = height - FOOTER_HEIGHT + 56;
  ctx.strokeStyle = COLORS.cardBorder;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(PAD_X, footerY - 40);
  ctx.lineTo(WIDTH - PAD_X, footerY - 40);
  ctx.stroke();
  ctx.fillStyle = COLORS.muted;
  ctx.font = `500 22px ${SANS}`;
  ctx.textAlign = "left";
  ctx.fillText(`Exported ${exportedAt}`, PAD_X, footerY);
  ctx.textAlign = "right";
  ctx.fillStyle = COLORS.primary;
  ctx.font = `600 22px ${SANS}`;
  ctx.fillText("Mulberry", WIDTH - PAD_X, footerY);
  ctx.textAlign = "left";
}

function drawRow(ctx: CanvasRenderingContext2D, row: ScoreboardRow, top: number, maxAbs: number) {
  const left = PAD_X;
  const width = WIDTH - PAD_X * 2;
  const medal = row.rank <= 3 ? COLORS.medals[row.rank - 1] : null;
  const scoreColor =
    row.total > 0 ? COLORS.positive : row.total < 0 ? COLORS.negative : COLORS.neutral;

  // Card.
  ctx.save();
  roundRect(ctx, left, top, width, ROW_HEIGHT, 24);
  ctx.fillStyle = COLORS.card;
  ctx.fill();
  ctx.clip();

  // Score bar along the bottom edge, length relative to the biggest score.
  if (maxAbs > 0 && row.total !== 0) {
    ctx.globalAlpha = 0.55;
    ctx.fillStyle = scoreColor;
    ctx.fillRect(left, top + ROW_HEIGHT - 6, (width * Math.abs(row.total)) / maxAbs, 6);
    ctx.globalAlpha = 1;
  }
  ctx.restore();

  ctx.save();
  roundRect(ctx, left + 1, top + 1, width - 2, ROW_HEIGHT - 2, 23);
  ctx.strokeStyle = medal ? withAlpha(medal, 0.55) : COLORS.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.restore();

  // Rank badge.
  const badgeRadius = 32;
  const badgeX = left + 28 + badgeRadius;
  const centerY = top + ROW_HEIGHT / 2;
  ctx.beginPath();
  ctx.arc(badgeX, centerY, badgeRadius, 0, Math.PI * 2);
  ctx.fillStyle = medal ?? COLORS.badge;
  ctx.fill();
  ctx.fillStyle = medal ? COLORS.onMedal : COLORS.neutral;
  ctx.font = `700 ${row.rank >= 100 ? 22 : 30}px ${SANS}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(row.rank), badgeX, centerY + 1);
  ctx.textBaseline = "alphabetic";

  // Score (right side), with money underneath when the game has a rate.
  const right = left + width - 32;
  const scoreText = `${row.total > 0 ? "+" : ""}${formatPoints(row.total)}`;
  ctx.textAlign = "right";
  ctx.font = `600 44px ${MONO}`;
  ctx.fillStyle = scoreColor;
  const hasMoney = row.moneyCents !== null;
  ctx.fillText(scoreText, right, hasMoney ? centerY + 2 : centerY + 15);
  let scoreWidth = ctx.measureText(scoreText).width;
  if (hasMoney) {
    const moneyText = `${row.moneyCents! > 0 ? "+" : ""}${formatMoneyCents(row.moneyCents!)}`;
    ctx.font = `500 24px ${SANS}`;
    ctx.fillStyle = COLORS.muted;
    ctx.fillText(moneyText, right, centerY + 36);
    scoreWidth = Math.max(scoreWidth, ctx.measureText(moneyText).width);
  }

  // Name and round record.
  const nameX = badgeX + badgeRadius + 28;
  const nameMaxWidth = right - scoreWidth - 32 - nameX;
  ctx.textAlign = "left";
  ctx.font = `600 38px ${SANS}`;
  ctx.fillStyle = COLORS.text;
  ctx.fillText(fitText(ctx, row.displayName, nameMaxWidth), nameX, centerY - 2);
  ctx.font = `500 24px ${SANS}`;
  ctx.fillStyle = COLORS.muted;
  const record = `${row.roundsPlayed} ${row.roundsPlayed === 1 ? "round" : "rounds"} · ${row.roundsWon} won`;
  ctx.fillText(fitText(ctx, record, nameMaxWidth), nameX, centerY + 34);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Trims text with an ellipsis so it fits `maxWidth` in the current font. */
function fitText(ctx: CanvasRenderingContext2D, text: string, maxWidth: number) {
  if (maxWidth <= 0) {
    return "";
  }
  if (ctx.measureText(text).width <= maxWidth) {
    return text;
  }
  const chars = Array.from(text);
  while (chars.length > 0 && ctx.measureText(`${chars.join("")}…`).width > maxWidth) {
    chars.pop();
  }
  return `${chars.join("").trimEnd()}…`;
}

function drawSpacedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  spacing: number,
) {
  let cursor = x;
  for (const char of Array.from(text)) {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + spacing;
  }
}

function withAlpha(hex: string, alpha: number) {
  const value = Number.parseInt(hex.slice(1), 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${alpha})`;
}

export const SCOREBOARD_WIDTH = WIDTH;
