import { save, store } from './storage'

interface DailyResult {
  puzzle: number
  won: boolean
  guesses: number
  hints: number
}
interface AllRow { name: string; you: boolean; played: number; wins: number; avg: number | null; best: number }
interface DayRow { name: string; you: boolean; won: boolean; guesses: number | null; hints: number }
interface Board { enabled: boolean; reason?: string; today?: DayRow[]; allTime?: AllRow[] }

const API = '/api/scores'
let toast: (m: string, ms?: number) => void = () => {}
let tab: 'today' | 'all' = 'today'
let lastPuzzle = 0
let lastDaily: DailyResult | undefined

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

function player() {
  if (!store.player) {
    const id = crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('')
    store.player = { id, name: '', share: false }
    save()
  }
  return store.player
}

function totals() {
  const s = [store.stats.daily, store.stats.practice]
  return {
    played: s[0].played + s[1].played,
    wins: s[0].wins + s[1].wins,
    guessTotal: s.reduce((t, x) => t + x.dist.reduce((a, n, i) => a + n * (i + 1), 0), 0),
    best: Math.max(s[0].maxStreak, s[1].maxStreak),
  }
}

async function post(body: object): Promise<boolean> {
  try {
    const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    const j = await r.json().catch(() => ({}))
    return r.ok && j.enabled !== false
  } catch {
    return false
  }
}

/** Called when a game ends. Sends only if the player switched sharing on. */
export function submitResult(daily?: DailyResult) {
  const p = store.player
  if (!p?.share || !p.name) return
  void post({ action: 'result', id: p.id, name: p.name, totals: totals(), daily })
}

export function initScoreboard(t: typeof toast) {
  toast = t
  const d = document.createElement('dialog')
  d.id = 'board-modal'
  d.innerHTML = `
    <button class="close" aria-label="Close">×</button>
    <h2>Scoreboard</h2>
    <nav class="modes sb-tabs" role="tablist">
      <button role="tab" data-tab="today" class="mode">Today's daily</button>
      <button role="tab" data-tab="all" class="mode">All time</button>
    </nav>
    <div class="sb-list" id="sb-list" aria-live="polite"></div>
    <div class="sb-me">
      <label class="switch">
        <input type="checkbox" id="sb-share" />
        <span class="track" aria-hidden="true"><span class="thumb"></span></span>
        <span>Show me on the scoreboard</span>
      </label>
      <form class="sb-name" id="sb-form">
        <input id="sb-name" maxlength="16" placeholder="Your name" autocomplete="nickname" aria-label="Your name" />
        <button class="primary" type="submit">Save</button>
      </form>
      <p class="sb-note" id="sb-note"></p>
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
  const share = d.querySelector<HTMLInputElement>('#sb-share')!
  const name = d.querySelector<HTMLInputElement>('#sb-name')!
  share.addEventListener('change', async () => {
    const p = player()
    if (share.checked) {
      if (cleanLen(name.value) < 2) {
        share.checked = false
        name.focus()
        return toast('Pick a name first (2+ letters)')
      }
      p.name = name.value.trim().slice(0, 16)
      p.share = true
      save()
      const ok = await post({ action: 'result', id: p.id, name: p.name, totals: totals(), daily: lastDaily })
      toast(ok ? 'You are on the scoreboard' : 'Scoreboard is not available right now')
    } else {
      p.share = false
      save()
      await post({ action: 'remove', id: p.id })
      toast('Removed you from the scoreboard')
    }
    renderMe()
    load()
  })
  d.querySelector<HTMLFormElement>('#sb-form')!.addEventListener('submit', async (e) => {
    e.preventDefault()
    if (cleanLen(name.value) < 2) return toast('Name needs 2+ letters')
    const p = player()
    p.name = name.value.trim().slice(0, 16)
    save()
    if (p.share) {
      await post({ action: 'result', id: p.id, name: p.name, totals: totals(), daily: lastDaily })
      load()
    }
    toast('Name saved')
    name.blur()
  })
}

const cleanLen = (s: string) => s.replace(/\s+/g, ' ').trim().length

function renderMe() {
  const p = player()
  const d = document.getElementById('board-modal')!
  d.querySelector<HTMLInputElement>('#sb-share')!.checked = p.share
  const name = d.querySelector<HTMLInputElement>('#sb-name')!
  if (document.activeElement !== name) name.value = p.name
  d.querySelector('#sb-note')!.textContent = p.share
    ? 'Your results are shared after each game. Switch off to remove yourself.'
    : 'Off: your games stay on this device only.'
}

export function openScoreboard(puzzle: number, daily?: DailyResult) {
  lastPuzzle = puzzle
  lastDaily = daily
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
  const sw = d.querySelector('.sb-me') as HTMLElement
  sw.hidden = !data.enabled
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
              `<div class="sb-row${r.you ? ' you' : ''}"><span class="rk">${r.won ? i + 1 : '–'}</span><span class="nm">${esc(r.name)}</span><span class="val">${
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
              `<div class="sb-row four${r.you ? ' you' : ''}"><span class="rk">${i + 1}</span><span class="nm">${esc(r.name)}<small>${Math.round((r.wins / Math.max(1, r.played)) * 100)}% · best run ${r.best}</small></span><span class="val">${r.wins}</span><span class="val">${r.avg ?? '–'}</span></div>`,
          )
          .join('')
      : '<p class="sb-empty">No players yet. Switch yourself on below.</p>'
  }
}
