export type Mode = 'daily' | 'practice'

export interface Stats {
  played: number
  wins: number
  streak: number
  maxStreak: number
  dist: number[] // wins by guess count (index 0 = 1 guess)
  lastWinPuzzle?: number
}

export interface SavedGame {
  answer: string
  guesses: string[]
  puzzle?: number
  done: boolean
  hints?: number[] // revealed letter positions
  gid?: string // unique id so the scoreboard counts it once
  points?: number
}

const KEY = 'woordle:v1'

interface Store {
  stats: Record<Mode, Stats>
  games: Partial<Record<Mode, SavedGame>>
  seenHelp?: boolean
  recent?: string[] // recently played unlimited answers, to avoid repeats
  theme?: 'dark' | 'light'
  player?: { id: string; name: string; emoji?: string; share?: boolean }
  askedTag?: boolean
  pendingGames?: { gid: string; won: boolean; guesses: number; hints: number; puzzle?: number }[]
}

const emptyStats = (): Stats => ({ played: 0, wins: 0, streak: 0, maxStreak: 0, dist: [0, 0, 0, 0, 0, 0] })

function load(): Store {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) {
      const s = JSON.parse(raw) as Store
      s.stats ??= { daily: emptyStats(), practice: emptyStats() }
      s.stats.daily ??= emptyStats()
      s.stats.practice ??= emptyStats()
      s.games ??= {}
      return s
    }
  } catch {
    /* ignore corrupt storage */
  }
  return { stats: { daily: emptyStats(), practice: emptyStats() }, games: {} }
}

export const store: Store = load()

export function save(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(store))
  } catch {
    /* storage full or disabled */
  }
}

export function recordResult(mode: Mode, won: boolean, guessCount: number, puzzle?: number): void {
  const s = store.stats[mode]
  s.played++
  if (won) {
    s.wins++
    s.dist[guessCount - 1]++
    if (mode === 'daily' && puzzle !== undefined) {
      s.streak = s.lastWinPuzzle === puzzle - 1 ? s.streak + 1 : 1
      s.lastWinPuzzle = puzzle
    } else {
      s.streak++
    }
    s.maxStreak = Math.max(s.maxStreak, s.streak)
  } else {
    s.streak = 0
  }
  save()
}

/** A daily streak breaks if yesterday's puzzle was not won. */
export function refreshDailyStreak(puzzle: number): void {
  const s = store.stats.daily
  if (s.lastWinPuzzle !== undefined && s.lastWinPuzzle < puzzle - 1 && s.streak !== 0) {
    s.streak = 0
    save()
  }
}
