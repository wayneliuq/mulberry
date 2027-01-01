import { ftlAveragePerRound } from "./averagePerRound";

describe("ftlAveragePerRound", () => {
  it("returns null without rounds", () => {
    expect(ftlAveragePerRound([])).toBeNull();
  });

  it("returns the round value when every round is the same", () => {
    expect(ftlAveragePerRound([6, 6, 6])).toBeCloseTo(6);
    expect(ftlAveragePerRound([-6, -6])).toBeCloseTo(-6);
  });

  it("treats wins and losses symmetrically", () => {
    expect(ftlAveragePerRound([12, -12])).toBeCloseTo(0);
    expect(ftlAveragePerRound([20, -3, 5])).toBeCloseTo(
      -ftlAveragePerRound([-20, 3, -5])!,
    );
  });

  it("softens one huge round without capping it", () => {
    const rounds = [3, 3, 3, 3];
    const big = ftlAveragePerRound([...rounds, 42])!;
    const bigger = ftlAveragePerRound([...rounds, 84])!;
    expect(big).toBeGreaterThan(3);
    expect(bigger).toBeGreaterThan(big);
    expect(bigger).toBeLessThan((3 * 4 + 84) / 5);
  });
});
