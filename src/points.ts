// Points for one finished game. Keep in sync with api/scores.ts.
export const GUESS_POINTS = [100, 80, 60, 40, 25, 10] // solved on guess 1..6
export const NO_HINT_BONUS = 20
export const HINT_PENALTY = 15

export function gamePoints(won: boolean, guesses: number, hints: number): number {
  if (!won) return 0
  const base = GUESS_POINTS[Math.min(Math.max(guesses, 1), 6) - 1]
  return hints > 0 ? Math.max(5, base - hints * HINT_PENALTY) : base + NO_HINT_BONUS
}
