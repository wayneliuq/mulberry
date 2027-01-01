/**
 * Round size, in points, around which big rounds start to count for less.
 * A usual Fight the Landlord hand moves 7 to 10 points.
 */
export const FTL_AVERAGE_SCALE = 10;

/**
 * The leaderboard's "avg/rnd": a geometric-style mean of points per round.
 *
 * A true geometric mean needs positive values, so each round is turned into
 * `sign(x) * ln(1 + |x| / scale)`, averaged, and converted back to points.
 * Nothing is capped: a bigger round always counts for more, just less than in
 * proportion (84 points counts about 4 times a 7-point round, not 12 times).
 * Returns null when there are no rounds.
 */
export function ftlAveragePerRound(pointDeltas: number[]): number | null {
  if (pointDeltas.length === 0) return null;
  const logSum = pointDeltas.reduce(
    (sum, points) =>
      sum + Math.sign(points) * Math.log1p(Math.abs(points) / FTL_AVERAGE_SCALE),
    0,
  );
  const mean = logSum / pointDeltas.length;
  return Math.sign(mean) * FTL_AVERAGE_SCALE * Math.expm1(Math.abs(mean));
}
