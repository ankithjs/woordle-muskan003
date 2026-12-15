import { ANSWERS, VALID_GUESSES } from './words'

export type Mark = 'hit' | 'near' | 'miss'

export const WORD_LENGTH = 5
export const MAX_GUESSES = 6
export const MAX_HINTS = 2

const validSet = new Set(VALID_GUESSES.split(' '))
for (const a of ANSWERS) validSet.add(a)

export function isValidWord(word: string): boolean {
  return validSet.has(word.toLowerCase())
}

/** Score a guess against the answer, handling repeated letters correctly. */
export function scoreGuess(guess: string, answer: string): Mark[] {
  const g = guess.toLowerCase().split('')
  const a = answer.toLowerCase().split('')
  const marks: Mark[] = Array(WORD_LENGTH).fill('miss')
  const remaining: Record<string, number> = {}
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (g[i] === a[i]) marks[i] = 'hit'
    else remaining[a[i]] = (remaining[a[i]] ?? 0) + 1
  }
  for (let i = 0; i < WORD_LENGTH; i++) {
    if (marks[i] === 'hit') continue
    if (remaining[g[i]] > 0) {
      marks[i] = 'near'
      remaining[g[i]]--
    }
  }
  return marks
}

// Puzzle #1 is 15 Dec 2026 (local time).
const EPOCH = new Date(2026, 11, 15)

export function todayPuzzleNumber(now = new Date()): number {
  const start = Date.UTC(EPOCH.getFullYear(), EPOCH.getMonth(), EPOCH.getDate())
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.floor((today - start) / 86_400_000) + 1
}

export function dailyAnswer(puzzle: number): string {
  const n = ANSWERS.length
  return ANSWERS[(((puzzle - 1) % n) + n) % n]
}

/** Random answer that avoids anything in `recent` (falls back to any word if all are recent). */
export function randomAnswer(recent: string[] = []): string {
  const avoid = new Set(recent)
  const pool = ANSWERS.filter((w) => !avoid.has(w))
  const list = pool.length ? pool : ANSWERS
  const buf = new Uint32Array(1)
  crypto.getRandomValues(buf)
  return list[buf[0] % list.length]
}
