// Shared scoreboard for Woordle, stored in Upstash Redis (free tier) over its REST API.
// Env (set automatically by Vercel's "Upstash for Redis" integration):
//   KV_REST_API_URL + KV_REST_API_TOKEN  (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
// Owner switch: set SCOREBOARD=off in Vercel to turn the scoreboard off for everyone.
// Every player with a tag (an emoji, a name or letter, or both) appears on the board.

type Cmd = (string | number)[]

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN
const DISABLED = (process.env.SCOREBOARD ?? '').toLowerCase() === 'off'
const TOP = 50

async function redis(cmds: Cmd[]): Promise<unknown[]> {
  const res = await fetch(`${URL_}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(cmds),
  })
  if (!res.ok) throw new Error(`redis ${res.status}`)
  const out = (await res.json()) as { result?: unknown; error?: string }[]
  return out.map((r) => {
    if (r.error) throw new Error(r.error)
    return r.result
  })
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  })

function unavailable() {
  if (DISABLED) return json({ enabled: false, reason: 'off' })
  if (!URL_ || !TOKEN) return json({ enabled: false, reason: 'not-configured' })
  return null
}

const ID_RE = /^[a-z0-9-]{16,64}$/i
const int = (v: unknown, max: number) => {
  const n = Math.floor(Number(v))
  return Number.isFinite(n) && n >= 0 ? Math.min(n, max) : 0
}
export function cleanName(v: unknown): string {
  return String(v ?? '')
    .replace(/[\u0000-\u001f<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16)
}

const EMOJI_RE = /^\p{Extended_Pictographic}\uFE0F?(\u200D\p{Extended_Pictographic}\uFE0F?)*$/u
export function cleanEmoji(v: unknown): string {
  const e = String(v ?? '').trim()
  return e.length <= 12 && EMOJI_RE.test(e) ? e : ''
}

/** Lower is better: guesses first, then hints used. A loss sorts last. */
export function dailyScore(won: boolean, guesses: number, hints: number): number {
  return won ? guesses * 10 + hints : 99
}

/** All-time rank: wins first, then a fractional bonus for fewer average guesses. */
export function allTimeScore(wins: number, guessTotal: number): number {
  if (!wins) return 0
  const avg = guessTotal / wins
  return wins + (6 - Math.min(6, avg)) / 10
}

function pairs(flat: unknown): [string, number][] {
  const a = (flat as string[]) ?? []
  const out: [string, number][] = []
  for (let i = 0; i < a.length; i += 2) out.push([a[i], Number(a[i + 1])])
  return out
}

function obj(flat: unknown): Record<string, string> {
  const a = (flat as string[]) ?? []
  const o: Record<string, string> = {}
  for (let i = 0; i < a.length; i += 2) o[a[i]] = a[i + 1]
  return o
}

export async function GET(req: Request): Promise<Response> {
  const off = unavailable()
  if (off) return off
  const q = new URL(req.url).searchParams
  const puzzle = int(q.get('puzzle'), 100000)
  const me = q.get('me') ?? ''
  try {
    const [all, day] = await redis([
      ['ZRANGE', 'lb', 0, TOP - 1, 'REV', 'WITHSCORES'],
      ['ZRANGE', `daily:${puzzle}`, 0, TOP - 1, 'WITHSCORES'],
    ])
    const allP = pairs(all)
    const dayP = pairs(day)
    const ids = [...new Set([...allP, ...dayP].map(([id]) => id))]
    const rows = ids.length ? await redis(ids.map((id) => ['HGETALL', `p:${id}`])) : []
    const people = new Map(ids.map((id, i) => [id, obj(rows[i])]))
    const allTime = allP
      .map(([id]) => {
        const p = people.get(id) ?? {}
        const wins = int(p.wins, 1e6)
        return {
          name: p.name ?? '',
          emoji: p.emoji ?? '',
          you: id === me,
          played: int(p.played, 1e6),
          wins,
          avg: wins ? Math.round((int(p.guessTotal, 1e7) / wins) * 10) / 10 : null,
          best: int(p.best, 1e6),
        }
      })
      .filter((r) => r.played > 0)
    const today = dayP.map(([id, s]) => {
      const p = people.get(id) ?? {}
      return {
        name: p.name ?? '',
        emoji: p.emoji ?? '',
        you: id === me,
        won: s < 99,
        guesses: s < 99 ? Math.floor(s / 10) : null,
        hints: s < 99 ? s % 10 : 0,
      }
    })
    return json({ enabled: true, puzzle, today, allTime })
  } catch {
    return json({ enabled: false, reason: 'error' }, 502)
  }
}

interface Body {
  action?: 'result' | 'remove'
  id?: string
  name?: string
  emoji?: string
  totals?: { played?: number; wins?: number; guessTotal?: number; best?: number }
  daily?: { puzzle?: number; won?: boolean; guesses?: number; hints?: number }
}

export async function POST(req: Request): Promise<Response> {
  const off = unavailable()
  if (off) return off
  let b: Body
  try {
    b = (await req.json()) as Body
  } catch {
    return json({ error: 'bad json' }, 400)
  }
  const id = String(b.id ?? '')
  if (!ID_RE.test(id)) return json({ error: 'bad id' }, 400)
  try {
    if (b.action === 'remove') {
      const days = (await redis([['SMEMBERS', `days:${id}`]]))[0] as string[]
      await redis([
        ['ZREM', 'lb', id],
        ['DEL', `p:${id}`, `days:${id}`],
        ...(days ?? []).map((d) => ['ZREM', `daily:${d}`, id] as Cmd),
      ])
      return json({ ok: true })
    }
    const name = cleanName(b.name)
    const emoji = cleanEmoji(b.emoji)
    if (!name && !emoji) return json({ error: 'pick an emoji, a name or a letter' }, 400)
    const t = b.totals ?? {}
    const played = int(t.played, 1e6)
    const wins = Math.min(int(t.wins, 1e6), played)
    const guessTotal = Math.min(int(t.guessTotal, 1e7), wins * 6)
    const best = Math.min(int(t.best, 1e6), wins)
    const cmds: Cmd[] = [
      ['HSET', `p:${id}`, 'name', name, 'emoji', emoji, 'played', played, 'wins', wins, 'guessTotal', Math.max(guessTotal, wins), 'best', best],
      ['EXPIRE', `p:${id}`, 60 * 60 * 24 * 365],
      ['ZADD', 'lb', allTimeScore(wins, Math.max(guessTotal, wins)), id],
    ]
    const d = b.daily
    if (d && d.puzzle) {
      const puzzle = int(d.puzzle, 100000)
      const guesses = Math.max(1, int(d.guesses, 6))
      const key = `daily:${puzzle}`
      // NX: the first finished result for a day counts, so it can't be replayed.
      cmds.push(['ZADD', key, 'NX', dailyScore(!!d.won, guesses, int(d.hints, 2)), id])
      cmds.push(['EXPIRE', key, 60 * 60 * 24 * 7])
      cmds.push(['SADD', `days:${id}`, puzzle], ['EXPIRE', `days:${id}`, 60 * 60 * 24 * 7])
    }
    await redis(cmds)
    return json({ ok: true })
  } catch {
    return json({ error: 'store unavailable' }, 502)
  }
}
