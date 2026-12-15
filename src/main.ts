import './style.css'
import { MAX_GUESSES, MAX_HINTS, WORD_LENGTH, dailyAnswer, isValidWord, randomAnswer, scoreGuess, todayPuzzleNumber, type Mark } from './game'
import { recordResult, refreshDailyStreak, save, store, type Mode, type SavedGame } from './storage'
import { initScoreboard, openScoreboard, submitResult } from './scoreboard'
import { gamePoints } from './points'

const $ = <T extends HTMLElement = HTMLElement>(sel: string) => document.querySelector(sel) as T

document.querySelector<HTMLDivElement>('#app')!.innerHTML = `
  <header class="top">
    <div class="top-left">
      <button class="icon-btn" id="help-btn" aria-label="How to play">?</button>
      <button class="icon-btn" id="board-btn" aria-label="Scoreboard">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M7 3h10v2h3v3a4 4 0 0 1-4 4h-.35A5 5 0 0 1 13 14.9V17h3v2H8v-2h3v-2.1A5 5 0 0 1 8.35 12H8a4 4 0 0 1-4-4V5h3V3Zm10 4v3a2 2 0 0 0 1-1.73V7h-1ZM6 7v1.27A2 2 0 0 0 7 10V7H6Zm2 15h8v-2H8v2Z"/></svg>
      </button>
    </div>
    <div class="brand">
      <h1>Woordle</h1>
      <nav class="modes" role="tablist">
        <button role="tab" data-mode="practice" class="mode">Unlimited</button>
        <button role="tab" data-mode="daily" class="mode">Daily</button>
      </nav>
    </div>
    <div class="top-right">
      <button class="icon-btn" id="theme-btn" aria-label="Toggle light or dark theme"><svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18Zm0 2v14a7 7 0 0 1 0-14Z"/></svg></button>
      <button class="icon-btn" id="stats-btn" aria-label="Statistics">
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path fill="currentColor" d="M4 20V10h3v10H4Zm6.5 0V4h3v16h-3ZM17 20v-7h3v7h-3Z"/></svg>
      </button>
    </div>
  </header>
  <p class="subtitle" id="subtitle"></p>
  <main>
    <div class="board" id="board" aria-live="polite"></div>
    <div class="hintline" id="hintline" aria-live="polite"></div>
    <div class="tools">
      <button class="tool" id="hint-btn"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M9 21h6v-1.5H9V21Zm3-19a7 7 0 0 0-4 12.74V17a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1v-2.26A7 7 0 0 0 12 2Z"/></svg><span id="hint-label">Hint</span></button>
      <button class="tool" id="next-btn"><span id="next-label">New word</span><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M5 12h11.17l-4.88-4.88L12.7 5.7 20 13l-7.3 7.3-1.41-1.42L16.17 14H5v-2Z"/></svg></button>
    </div>
  </main>
  <div class="keyboard" id="keyboard" aria-label="Keyboard"></div>
  <div class="toasts" id="toasts" aria-live="assertive"></div>

  <dialog id="help-modal">
    <button class="close" aria-label="Close">×</button>
    <h2>How to play</h2>
    <p>Find the hidden five-letter word in <strong>six</strong> tries. Each guess must be a real word. After you submit, every tile changes colour to show how close you were.</p>
    <div class="example">
      <div class="row mini">${miniRow('PLANT', ['hit', 'miss', 'miss', 'miss', 'miss'])}</div>
      <p><strong>P</strong> is in the word and in the right spot.</p>
      <div class="row mini">${miniRow('CRISP', ['miss', 'near', 'miss', 'miss', 'miss'])}</div>
      <p><strong>R</strong> is in the word but somewhere else.</p>
      <div class="row mini">${miniRow('MOUND', ['miss', 'miss', 'miss', 'miss', 'miss'])}</div>
      <p>Grey letters are not in the word at all.</p>
    </div>
    <p><strong>Unlimited</strong> gives you a fresh word every game; tap <strong>New word</strong> to move on. <strong>Daily</strong> is one shared puzzle per day with a streak.</p>
    <p>Stuck? <strong>Hint</strong> reveals one letter in its spot (up to two per word).</p>
    <p><strong>Points</strong> go straight to the scoreboard: 100 for guess 1, then 80, 60, 40, 25, 10. Solve with no hints for +20; each hint costs 15.</p>
  </dialog>

  <dialog id="stats-modal">
    <button class="close" aria-label="Close">×</button>
    <h2 id="stats-title">Statistics</h2>
    <div class="stat-grid" id="stat-grid"></div>
    <h3>Guess distribution</h3>
    <div class="dist" id="dist"></div>
    <div class="result" id="result"></div>
  </dialog>
`

function miniRow(word: string, marks: Mark[]): string {
  return word
    .split('')
    .map((c, i) => `<div class="tile ${marks[i]} revealed">${c}</div>`)
    .join('')
}

// ---------- state ----------
let mode: Mode = 'practice'
let game: SavedGame
let current = ''
let busy = false
const puzzle = todayPuzzleNumber()
refreshDailyStreak(puzzle)

function loadGame(m: Mode): SavedGame {
  const saved = store.games[m]
  if (m === 'daily') {
    if (saved && saved.puzzle === puzzle) return saved
    const g = { answer: dailyAnswer(puzzle), guesses: [], puzzle, done: false }
    store.games.daily = g
    save()
    return g
  }
  if (saved && !saved.done) return saved
  return newPracticeGame()
}

function newPracticeGame(): SavedGame {
  const recent = store.recent ?? []
  const g: SavedGame = { answer: randomAnswer(recent), guesses: [], done: false, hints: [] }
  store.recent = [g.answer, ...recent].slice(0, 300)
  store.games.practice = g
  save()
  return g
}

// ---------- rendering ----------
const board = $('#board')
const keyboard = $('#keyboard')

function buildBoard() {
  board.innerHTML = ''
  for (let r = 0; r < MAX_GUESSES; r++) {
    const row = document.createElement('div')
    row.className = 'row'
    for (let c = 0; c < WORD_LENGTH; c++) {
      const t = document.createElement('div')
      t.className = 'tile'
      row.appendChild(t)
    }
    board.appendChild(row)
  }
}

const KEY_ROWS = ['qwertyuiop', 'asdfghjkl', '+zxcvbnm-']
function buildKeyboard() {
  keyboard.innerHTML = KEY_ROWS.map(
    (r) =>
      `<div class="krow">${r
        .split('')
        .map((k) =>
          k === '+'
            ? `<button class="key wide" data-key="Enter">Enter</button>`
            : k === '-'
              ? `<button class="key wide" data-key="Backspace" aria-label="Delete">⌫</button>`
              : `<button class="key" data-key="${k}">${k}</button>`,
        )
        .join('')}</div>`,
  ).join('')
}

const rank: Record<Mark, number> = { miss: 0, near: 1, hit: 2 }
function paintKeys() {
  const best: Record<string, Mark> = {}
  for (const g of game.guesses) {
    scoreGuess(g, game.answer).forEach((m, i) => {
      const ch = g[i]
      if (!best[ch] || rank[m] > rank[best[ch]]) best[ch] = m
    })
  }
  keyboard.querySelectorAll<HTMLButtonElement>('.key').forEach((k) => {
    const m = best[k.dataset.key!]
    k.classList.remove('hit', 'near', 'miss')
    if (m) k.classList.add(m)
  })
}

function rowEl(i: number) {
  return board.children[i] as HTMLElement
}

function paintRow(i: number, word: string, marks?: Mark[]) {
  const tiles = rowEl(i).children
  for (let c = 0; c < WORD_LENGTH; c++) {
    const t = tiles[c] as HTMLElement
    t.textContent = word[c] ?? ''
    t.className = 'tile' + (word[c] ? ' filled' : '') + (marks ? ` ${marks[c]} revealed` : '')
  }
}

function renderAll() {
  buildBoard()
  game.guesses.forEach((g, i) => paintRow(i, g, scoreGuess(g, game.answer)))
  if (!game.done) paintRow(game.guesses.length, current)
  paintKeys()
  renderTools()
  document.querySelectorAll<HTMLButtonElement>('.mode').forEach((b) => {
    const on = b.dataset.mode === mode
    b.classList.toggle('active', on)
    b.setAttribute('aria-selected', String(on))
  })
  $('#subtitle').textContent = mode === 'daily' ? `Puzzle #${puzzle} · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'Unlimited · a fresh word every game'
}

// ---------- hints + next word ----------
function knownPositions(): Set<number> {
  const known = new Set<number>(game.hints ?? [])
  for (const g of game.guesses) scoreGuess(g, game.answer).forEach((m, i) => m === 'hit' && known.add(i))
  return known
}

function renderTools() {
  const hints = game.hints ?? []
  const left = MAX_HINTS - hints.length
  const hintBtn = $<HTMLButtonElement>('#hint-btn')
  hintBtn.disabled = game.done || left <= 0 || knownPositions().size >= WORD_LENGTH
  $('#hint-label').textContent = `Hint (${left} left)`
  hintBtn.hidden = game.done
  $('#hintline').innerHTML = hints.length && !game.done
    ? 'Hint: ' + Array.from({ length: WORD_LENGTH }, (_, i) => `<span class="hchip${hints.includes(i) ? ' on' : ''}">${hints.includes(i) ? game.answer[i] : ''}</span>`).join('')
    : ''
  const nextBtn = $<HTMLButtonElement>('#next-btn')
  nextBtn.hidden = mode === 'daily' && !game.done
  nextBtn.classList.toggle('primary-tool', game.done)
  $('#next-label').textContent = mode === 'daily' ? 'Play unlimited' : game.done ? 'Next word' : 'Skip word'
}

$('#hint-btn').onclick = (e) => {
  ;(e.currentTarget as HTMLElement).blur()
  if (busy || game.done) return
  game.hints ??= []
  if (game.hints.length >= MAX_HINTS) return toast('No hints left')
  const known = knownPositions()
  const open = [...Array(WORD_LENGTH).keys()].filter((i) => !known.has(i))
  if (!open.length) return toast('You already have every letter')
  const pos = open[Math.floor(Math.random() * open.length)]
  game.hints.push(pos)
  save()
  renderTools()
  toast(`Letter ${pos + 1} is ${game.answer[pos].toUpperCase()}`, 2200)
}

$('#next-btn').onclick = (e) => {
  ;(e.currentTarget as HTMLElement).blur()
  if (busy) return
  if (mode === 'daily') return switchMode('practice')
  if (!game.done && game.guesses.length) toast(`Skipped: it was ${game.answer.toUpperCase()}`, 2200)
  current = ''
  game = newPracticeGame()
  renderAll()
}

// ---------- toasts ----------
function toast(msg: string, ms = 1600) {
  const el = document.createElement('div')
  el.className = 'toast'
  el.textContent = msg
  $('#toasts').prepend(el)
  setTimeout(() => el.classList.add('out'), ms)
  setTimeout(() => el.remove(), ms + 300)
}

// ---------- input ----------
function onKey(key: string) {
  if (busy || game.done) return
  if (key === 'Enter') return submit()
  if (key === 'Backspace') current = current.slice(0, -1)
  else if (/^[a-z]$/i.test(key) && current.length < WORD_LENGTH) {
    current += key.toLowerCase()
    const t = rowEl(game.guesses.length).children[current.length - 1] as HTMLElement
    t.classList.remove('pop')
    void t.offsetWidth
    t.classList.add('pop')
  } else return
  paintRow(game.guesses.length, current)
}

function shake() {
  const r = rowEl(game.guesses.length)
  r.classList.remove('shake')
  void r.offsetWidth
  r.classList.add('shake')
}

const PRAISE = ['Genius!', 'Brilliant!', 'Sharp!', 'Nice one!', 'Solid!', 'Phew!']

async function submit() {
  if (current.length < WORD_LENGTH) {
    shake()
    return toast('Not enough letters')
  }
  if (!isValidWord(current)) {
    shake()
    return toast('Not in word list')
  }
  busy = true
  const row = game.guesses.length
  const marks = scoreGuess(current, game.answer)
  const tiles = Array.from(rowEl(row).children) as HTMLElement[]
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
  for (let i = 0; i < WORD_LENGTH; i++) {
    const t = tiles[i]
    if (!reduce) {
      t.classList.add('flip')
      await wait(160)
    }
    t.classList.add(marks[i], 'revealed')
    if (!reduce) await wait(90)
  }
  game.guesses.push(current)
  current = ''
  const won = marks.every((m) => m === 'hit')
  const lost = !won && game.guesses.length === MAX_GUESSES
  if (won || lost) {
    game.done = true
    recordResult(mode, won, game.guesses.length, game.puzzle)
    const hints = game.hints?.length ?? 0
    game.points = gamePoints(won, game.guesses.length, hints)
    game.gid ??= crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`
    submitResult({ gid: game.gid, won, guesses: game.guesses.length, hints, puzzle: mode === 'daily' ? game.puzzle : undefined })
  }
  save()
  paintKeys()
  renderTools()
  busy = false
  if (won) {
    tiles.forEach((t, i) => setTimeout(() => t.classList.add('bounce'), i * 90))
    toast(`${PRAISE[game.guesses.length - 1]} +${game.points} points`, 1800)
    setTimeout(afterGame, 1700)
  } else if (lost) {
    toast(game.answer.toUpperCase(), 3000)
    setTimeout(afterGame, 2200)
  }
}

function afterGame() {
  openStats()
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

window.addEventListener('keydown', (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (document.querySelector('dialog[open]')) return
  if (e.key === 'Enter' || e.key === 'Backspace' || /^[a-z]$/i.test(e.key)) {
    e.preventDefault()
    onKey(e.key)
  }
})
keyboard.addEventListener('click', (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>('.key')
  if (b) {
    onKey(b.dataset.key!)
    b.blur()
  }
})

// ---------- modes ----------
document.querySelectorAll<HTMLButtonElement>('.mode').forEach((b) =>
  b.addEventListener('click', () => {
    switchMode(b.dataset.mode as Mode)
    b.blur()
  }),
)

function switchMode(m: Mode) {
  mode = m
  current = ''
  game = loadGame(m)
  renderAll()
}

// ---------- stats ----------
const statsModal = $<HTMLDialogElement>('#stats-modal')
const helpModal = $<HTMLDialogElement>('#help-modal')

function openStats() {
  const s = store.stats[mode]
  $('#stats-title').textContent = mode === 'daily' ? 'Daily statistics' : 'Unlimited statistics'
  const pct = s.played ? Math.round((s.wins / s.played) * 100) : 0
  $('#stat-grid').innerHTML = [
    [s.played, 'Played'],
    [pct, 'Win %'],
    [s.streak, mode === 'daily' ? 'Streak' : 'Run'],
    [s.maxStreak, 'Best'],
  ]
    .map(([n, l]) => `<div><span class="num">${n}</span><span class="lbl">${l}</span></div>`)
    .join('')
  const max = Math.max(1, ...s.dist)
  const lastWin = game.done && scoreGuess(game.guesses.at(-1)!, game.answer).every((m) => m === 'hit') ? game.guesses.length : 0
  $('#dist').innerHTML = s.dist
    .map(
      (n, i) =>
        `<div class="bar-row"><span>${i + 1}</span><div class="bar${lastWin === i + 1 ? ' now' : ''}" style="width:${Math.max(8, (n / max) * 100)}%">${n}</div></div>`,
    )
    .join('')

  const result = $('#result')
  if (game.done) {
    const won = lastWin > 0
    result.innerHTML = `
      <p class="answer">${won ? 'Solved' : 'The word was'} <strong>${game.answer.toUpperCase()}</strong></p>
      <p class="points-line">${won ? `+${game.points ?? 0} points${(game.hints?.length ?? 0) === 0 ? ' · no-hint bonus' : ''}` : '0 points this time'}</p>
      <div class="actions">
        <button class="primary" id="share-btn">Share result</button>
        ${mode === 'practice' ? '<button class="secondary" id="again-btn">Next word</button>' : '<button class="secondary" id="go-practice">Play unlimited</button>'}
      </div>
      ${mode === 'daily' ? `<p class="next">Next puzzle in <span id="countdown"></span></p>` : ''}`
    $('#share-btn').onclick = share
    const again = document.getElementById('again-btn')
    if (again)
      again.onclick = () => {
        statsModal.close()
        current = ''
        game = newPracticeGame()
        renderAll()
      }
    const gp = document.getElementById('go-practice')
    if (gp)
      gp.onclick = () => {
        statsModal.close()
        switchMode('practice')
      }
    tickCountdown()
  } else result.innerHTML = ''
  statsModal.showModal()
}

let countdownTimer: number | undefined
function tickCountdown() {
  clearInterval(countdownTimer)
  const el = document.getElementById('countdown')
  if (!el) return
  const update = () => {
    const now = new Date()
    const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
    const s = Math.max(0, Math.floor((+next - +now) / 1000))
    el.textContent = [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map((n) => String(n).padStart(2, '0')).join(':')
    if (s === 0) location.reload()
  }
  update()
  countdownTimer = window.setInterval(update, 1000)
}

const EMOJI: Record<Mark, string> = { hit: '🟢', near: '🟠', miss: '⚪' }
async function share() {
  const won = scoreGuess(game.guesses.at(-1)!, game.answer).every((m) => m === 'hit')
  const hintsUsed = game.hints?.length ?? 0
  const head = (mode === 'daily' ? `Woordle #${puzzle}` : 'Woordle unlimited') + (hintsUsed ? ` (${hintsUsed} hint${hintsUsed > 1 ? 's' : ''})` : '')
  const grid = game.guesses.map((g) => scoreGuess(g, game.answer).map((m) => EMOJI[m]).join('')).join('\n')
  const text = `${head} ${won ? game.guesses.length : 'X'}/${MAX_GUESSES}\n\n${grid}\n${location.origin}${location.pathname}`
  try {
    if (navigator.share && matchMedia('(pointer: coarse)').matches) {
      await navigator.share({ text })
      return
    }
  } catch {
    /* fall back to clipboard */
  }
  try {
    await navigator.clipboard.writeText(text)
    toast('Copied to clipboard')
  } catch {
    toast('Could not copy')
  }
}

// ---------- dialogs ----------
for (const d of [statsModal, helpModal]) {
  d.querySelector('.close')!.addEventListener('click', () => d.close())
  d.addEventListener('click', (e) => {
    if (e.target === d) d.close()
  })
}
$('#stats-btn').onclick = openStats
$('#help-btn').onclick = () => helpModal.showModal()
$('#board-btn').onclick = () => openScoreboard(puzzle)

initScoreboard(toast)

// ---------- theme ----------
function applyTheme() {
  document.documentElement.dataset.theme = store.theme ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
}
$('#theme-btn').onclick = () => {
  store.theme = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light'
  save()
  applyTheme()
}
applyTheme()

// ---------- boot ----------
buildKeyboard()
switchMode('practice')
if (!store.seenHelp) {
  store.seenHelp = true
  save()
  helpModal.showModal()
}
