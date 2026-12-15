import { save, store } from './storage'

interface DailyResult {
  puzzle: number
  won: boolean
  guesses: number
  hints: number
}
interface Tag { name: string; emoji: string }
interface AllRow extends Tag { you: boolean; played: number; wins: number; avg: number | null; best: number }
interface DayRow extends Tag { you: boolean; won: boolean; guesses: number | null; hints: number }
interface Board { enabled: boolean; reason?: string; today?: DayRow[]; allTime?: AllRow[] }

const API = '/api/scores'
const EMOJIS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦄', '🐝', '🦉', '🐢', '🐬', '🦁', '🐨', '🌵', '🌻', '🍉', '🍩', '🔥', '⚡', '🌈', '⭐', '🚀', '🎯', '🎸']

let toast: (m: string, ms?: number) => void = () => {}
let tab: 'today' | 'all' = 'today'
let lastPuzzle = 0
let lastDaily: DailyResult | undefined
let editing = false
let draftEmoji = ''

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const tagHtml = (t: Tag) =>
  `${t.emoji ? `<span class="em">${esc(t.emoji)}</span>` : ''}${t.name ? esc(t.name) : t.emoji ? '' : 'Player'}`

type Player = { id: string; name: string; emoji?: string; share?: boolean }
function player(): Player {
  if (!store.player) {
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    store.player = { id, name: '', share: true }
    save()
  }
  return store.player as Player
}
export const hasTag = () => !!(store.player && (store.player.name || (store.player as Player).emoji))

function totals() {
  const s = [store.stats.daily, store.stats.practice]
  return {
    played: s[0].played + s[1].played,
    wins: s[0].wins + s[1].wins,
    guessTotal: s.reduce((t, x) => t + x.dist.reduce((a, n, i) => a + n * (i + 1), 0), 0),
    best: Math.max(s[0].maxStreak, s[1].maxStreak),
  }
}

async function send(daily?: DailyResult): Promise<boolean> {
  const p = player()
  if (!p.name && !p.emoji) return false
  try {
    const r = await fetch(API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'result', id: p.id, name: p.name, emoji: p.emoji ?? '', totals: totals(), daily }),
    })
    const j = await r.json().catch(() => ({}))
    return r.ok && j.enabled !== false
  } catch {
    return false
  }
}

/** Called when a game ends: everyone with a tag is on the scoreboard. */
export function submitResult(daily?: DailyResult) {
  void send(daily)
}

export function initScoreboard(t: typeof toast) {
  toast = t
  const d = document.createElement('dialog')
  d.id = 'board-modal'
  d.innerHTML = `
    <button class="close" aria-label="Close">×</button>
    <h2>Scoreboard</h2>
    <div class="sb-me" id="sb-me"></div>
    <div id="sb-board">
      <nav class="modes sb-tabs" role="tablist">
        <button role="tab" data-tab="today" class="mode">Today's daily</button>
        <button role="tab" data-tab="all" class="mode">All time</button>
      </nav>
      <div class="sb-list" id="sb-list" aria-live="polite"></div>
    </div>`
  document.body.appendChild(d)
  d.querySelector('.close')!.addEventListener('click', () => d.close())
  d.addEventListener('click', (e) => e.target === d && d.close())
  d.querySelectorAll<HTMLButtonElement>('.sb-tabs .mode').forEach((b) =>
    b.addEventListener('click', () => {
      tab = b.dataset.tab as typeof tab
      load()
    }),
  )
}

function renderMe() {
  const p = player()
  const box = document.getElementById('sb-me')!
  const board = document.getElementById('sb-board')!
  const showEditor = editing || !hasTag()
  board.hidden = showEditor && !hasTag()
  if (!showEditor) {
    box.innerHTML = `<div class="sb-you"><span>You appear as</span><span class="chip">${tagHtml({ name: p.name, emoji: p.emoji ?? '' })}</span><button class="secondary sm" id="sb-edit">Edit</button></div>`
    box.querySelector<HTMLButtonElement>('#sb-edit')!.onclick = () => {
      editing = true
      renderMe()
    }
    return
  }
  draftEmoji = p.emoji ?? ''
  box.innerHTML = `
    <form class="sb-form" id="sb-form">
      <p class="sb-lead">${hasTag() ? 'Change how you appear.' : 'Everyone is on the scoreboard. Pick how you appear: an emoji, a name or letter, or both.'}</p>
      <div class="emoji-grid" role="radiogroup" aria-label="Emoji">
        <button type="button" class="emo none${draftEmoji ? '' : ' on'}" data-e="" aria-label="No emoji">∅</button>
        ${EMOJIS.map((e) => `<button type="button" class="emo${e === draftEmoji ? ' on' : ''}" data-e="${e}" aria-label="${e}">${e}</button>`).join('')}
      </div>
      <div class="sb-name">
        <span class="chip preview" id="sb-preview"></span>
        <input id="sb-name" maxlength="16" placeholder="Name or letter" autocomplete="nickname" aria-label="Name or letter (optional)" value="${esc(p.name)}" />
        <button class="primary" type="submit">Save</button>
      </div>
    </form>`
  const input = box.querySelector<HTMLInputElement>('#sb-name')!
  const preview = box.querySelector('#sb-preview')!
  const upd = () => {
    const name = input.value.replace(/\s+/g, ' ').trim()
    preview.innerHTML = draftEmoji || name ? tagHtml({ name, emoji: draftEmoji }) : '?'
  }
  upd()
  input.oninput = upd
  box.querySelectorAll<HTMLButtonElement>('.emo').forEach((b) =>
    b.addEventListener('click', () => {
      draftEmoji = b.dataset.e!
      box.querySelectorAll('.emo').forEach((x) => x.classList.toggle('on', x === b))
      upd()
    }),
  )
  box.querySelector<HTMLFormElement>('#sb-form')!.onsubmit = async (e) => {
    e.preventDefault()
    const name = input.value.replace(/\s+/g, ' ').trim().slice(0, 16)
    if (!name && !draftEmoji) return toast('Pick an emoji or type a name or letter')
    p.name = name
    p.emoji = draftEmoji
    p.share = true
    save()
    editing = false
    renderMe()
    const ok = await send(lastDaily)
    toast(ok ? 'Saved. You’re on the scoreboard' : 'Saved. The scoreboard is not available right now')
    load()
  }
}

export function openScoreboard(puzzle: number, daily?: DailyResult) {
  lastPuzzle = puzzle
  lastDaily = daily
  editing = false
  const d = document.getElementById('board-modal') as HTMLDialogElement
  renderMe()
  d.showModal()
  load()
}

async function load() {
  const d = document.getElementById('board-modal')!
  d.querySelectorAll<HTMLButtonElement>('.sb-tabs .mode').forEach((b) => {
    const on = b.dataset.tab === tab
    b.classList.toggle('active', on)
    b.setAttribute('aria-selected', String(on))
  })
  const list = d.querySelector('#sb-list')!
  list.innerHTML = '<p class="sb-empty">Loading…</p>'
  let data: Board
  try {
    const r = await fetch(`${API}?puzzle=${lastPuzzle}&me=${encodeURIComponent(player().id)}`)
    data = await r.json()
  } catch {
    data = { enabled: false, reason: 'error' }
  }
  if (!data.enabled) {
    list.innerHTML = `<p class="sb-empty">${
      data.reason === 'off' ? 'The scoreboard is switched off.' : data.reason === 'not-configured' ? 'The scoreboard isn’t set up yet.' : 'Couldn’t reach the scoreboard. Try again in a moment.'
    }</p>`
    return
  }
  if (tab === 'today') {
    const rows = data.today ?? []
    list.innerHTML = rows.length
      ? `<div class="sb-head"><span>#</span><span>Player</span><span>Result</span></div>` +
        rows
          .map(
            (r, i) =>
              `<div class="sb-row${r.you ? ' you' : ''}"><span class="rk">${r.won ? i + 1 : '–'}</span><span class="nm">${tagHtml(r)}</span><span class="val">${
                r.won ? `${r.guesses}/6${r.hints ? ` <small>+${r.hints} hint${r.hints > 1 ? 's' : ''}</small>` : ''}` : '<small>X/6</small>'
              }</span></div>`,
          )
          .join('')
      : '<p class="sb-empty">No one has finished today’s daily yet. Be the first!</p>'
  } else {
    const rows = data.allTime ?? []
    list.innerHTML = rows.length
      ? `<div class="sb-head four"><span>#</span><span>Player</span><span>Wins</span><span>Avg</span></div>` +
        rows
          .map(
            (r, i) =>
              `<div class="sb-row four${r.you ? ' you' : ''}"><span class="rk">${i + 1}</span><span class="nm">${tagHtml(r)}<small>${Math.round((r.wins / Math.max(1, r.played)) * 100)}% · best run ${r.best}</small></span><span class="val">${r.wins}</span><span class="val">${r.avg ?? '–'}</span></div>`,
          )
          .join('')
      : '<p class="sb-empty">No players yet. Finish a game to get on the board.</p>'
  }
}
