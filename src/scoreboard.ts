import { save, store } from './storage'

interface Tag { name: string; emoji: string }
interface AllRow extends Tag { you: boolean; points: number; played: number; wins: number; avg: number | null }
interface DayRow extends Tag { you: boolean; points: number; won: boolean; guesses: number; hints: number }
export interface GameResult { gid: string; won: boolean; guesses: number; hints: number; puzzle?: number }
interface Board { enabled: boolean; reason?: string; today?: DayRow[]; allTime?: AllRow[] }

const API = '/api/scores'
const EMOJIS = ['🦊', '🐼', '🐯', '🐸', '🐙', '🦄', '🐝', '🦉', '🐢', '🐬', '🦁', '🐨', '🌵', '🌻', '🍉', '🍩', '🔥', '⚡', '🌈', '⭐', '🚀', '🎯', '🎸']

let toast: (m: string, ms?: number) => void = () => {}
let tab: 'today' | 'all' = 'today'
let lastPuzzle = 0
let editing = false
let draftEmoji = ''

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
const tagHtml = (t: Tag) =>
  `${t.emoji ? `<span class="em">${esc(t.emoji)}</span>` : ''}${t.name ? esc(t.name) : t.emoji ? '' : 'Player'}`

type Player = { id: string; name: string; emoji?: string; share?: boolean }
function player(): Player {
  if (!store.player) {
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    store.player = { id, name: '', emoji: EMOJIS[Math.floor(Math.random() * EMOJIS.length)], share: true }
    save()
  }
  return store.player as Player
}
export const hasTag = () => !!(store.player && (store.player.name || (store.player as Player).emoji))

/** Make sure every player has a tag; new players get a random emoji they can change later. */
function ensureTag(p: Player) {
  if (!p.name && !p.emoji) {
    p.emoji = EMOJIS[Math.floor(Math.random() * EMOJIS.length)]
    save()
  }
}

const pending = (): GameResult[] => ((store as { pendingGames?: GameResult[] }).pendingGames ??= [])

async function post(body: object): Promise<boolean> {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    return r.ok && j.enabled !== false
  } catch {
    return false
  }
}

/** Sends finished games straight to the scoreboard; games that fail to send are retried later. */
async function flush() {
  const p = player()
  ensureTag(p)
  const queue = pending()
  while (queue.length) {
    const ok = await post({ action: 'game', id: p.id, name: p.name, emoji: p.emoji ?? '', game: queue[0] })
    if (!ok) return
    queue.shift()
    save()
  }
}

export function submitResult(game: GameResult) {
  pending().push(game)
  if (pending().length > 50) pending().splice(0, pending().length - 50)
  save()
  void flush()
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
  void flush()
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
      <p class="sb-lead">Pick how you appear: an emoji, a name or letter, or both.</p>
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
    await post({ action: 'tag', id: p.id, name: p.name, emoji: p.emoji })
    toast('Updated')
    load()
  }
}

export function openScoreboard(puzzle: number) {
  lastPuzzle = puzzle
  void flush()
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
  const pts = (n: number) => `<b>${n}</b><small> pts</small>`
  if (tab === 'today') {
    const rows = data.today ?? []
    list.innerHTML = rows.length
      ? `<div class="sb-head"><span>#</span><span>Player</span><span>Points</span></div>` +
        rows
          .map(
            (r, i) =>
              `<div class="sb-row${r.you ? ' you' : ''}"><span class="rk">${i + 1}</span><span class="nm">${tagHtml(r)}<small>${
                r.won ? `${r.guesses}/6 · ${r.hints ? `${r.hints} hint${r.hints > 1 ? 's' : ''}` : 'no hints'}` : 'X/6'
              }</small></span><span class="val">${pts(r.points)}</span></div>`,
          )
          .join('')
      : '<p class="sb-empty">No one has finished today’s daily yet. Be the first!</p>'
  } else {
    const rows = data.allTime ?? []
    list.innerHTML = rows.length
      ? `<div class="sb-head"><span>#</span><span>Player</span><span>Points</span></div>` +
        rows
          .map(
            (r, i) =>
              `<div class="sb-row${r.you ? ' you' : ''}"><span class="rk">${i + 1}</span><span class="nm">${tagHtml(r)}<small>${r.wins}/${r.played} won · avg ${r.avg ?? '–'} guesses</small></span><span class="val">${pts(r.points)}</span></div>`,
          )
          .join('')
      : '<p class="sb-empty">No scores yet. Finish a game to get on the board.</p>'
  }
}
