// Shared scoreboard for Woordle, stored in Upstash Redis (free tier) over its REST API.
// Env (set automatically by Vercel's "Upstash for Redis" integration):
//   KV_REST_API_URL + KV_REST_API_TOKEN  (or UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN)
// Owner switch: set SCOREBOARD=off in Vercel to turn the scoreboard off for everyone.
// Every finished game is added automatically; players are shown by their tag (emoji and/or name or letter).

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

// Points per game. Keep in sync with src/points.ts.
const GUESS_POINTS = [100, 80, 60, 40, 25, 10]
export function gamePoints(won: boolean, guesses: number, hints: number): number {
  if (!won) return 0
  const base = GUESS_POINTS[Math.min(Math.max(guesses, 1), 6) - 1]
  return hints > 0 ? Math.max(5, base - hints * 15) : base + 20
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
      ['ZRANGE', 'pts', 0, TOP - 1, 'REV', 'WITHSCORES'],
      ['ZRANGE', `dpts:${puzzle}`, 0, TOP - 1, 'REV', 'WITHSCORES'],
    ])
    const allP = pairs(all)
    const dayP = pairs(day)
    const ids = [...new Set([...allP, ...dayP].map(([id]) => id))]
    const rows = ids.length ? await redis(ids.flatMap((id) => [['HGETALL', `p:${id}`], ['HGETALL', `d:${puzzle}:${id}`]] as Cmd[])) : []
    const people = new Map(ids.map((id, i) => [id, obj(rows[i * 2])]))
    const days = new Map(ids.map((id, i) => [id, obj(rows[i * 2 + 1])]))
    const tag = (id: string) => {
      const p = people.get(id) ?? {}
      return { name: p.name ?? '', emoji: p.emoji ?? '', you: id === me }
    }
    const allTime = allP.map(([id, points]) => {
      const p = people.get(id) ?? {}
      const wins = int(p.wins, 1e6)
      return {
        ...tag(id),
        points,
        played: int(p.played, 1e6),
        wins,
        avg: wins ? Math.round((int(p.guessTotal, 1e7) / wins) * 10) / 10 : null,
      }
    })
    const today = dayP.map(([id, points]) => {
      const d = days.get(id) ?? {}
      return { ...tag(id), points, won: d.won === '1', guesses: int(d.guesses, 6), hints: int(d.hints, 2) }
    })
    return json({ enabled: true, puzzle, today, allTime })
  } catch {
    return json({ enabled: false, reason: 'error' }, 502)
  }
}

interface Body {
  action?: 'game' | 'tag'
  id?: string
  name?: string
  emoji?: string
  game?: { gid?: string; won?: boolean; guesses?: number; hints?: number; puzzle?: number }
}

const WEEK = 60 * 60 * 24 * 7
const YEAR = 60 * 60 * 24 * 365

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
  const name = cleanName(b.name)
  const emoji = cleanEmoji(b.emoji)
  try {
    const cmds: Cmd[] = [
      ['HSET', `p:${id}`, 'name', name, 'emoji', emoji || '🙂'],
      ['EXPIRE', `p:${id}`, YEAR],
    ]
    let points = 0
    const g = b.game
    if (b.action === 'game' && g) {
      const gid = String(g.gid ?? '')
      if (!/^[a-z0-9-]{6,64}$/i.test(gid)) return json({ error: 'bad game id' }, 400)
      // Count each game once, even if the browser retries.
      const [first] = await redis([['SET', `g:${id}:${gid}`, 1, 'NX', 'EX', WEEK]])
      if (first === 'OK') {
        const won = !!g.won
        const guesses = Math.max(1, int(g.guesses, 6))
        const hints = int(g.hints, 2)
        points = gamePoints(won, guesses, hints)
        cmds.push(['HINCRBY', `p:${id}`, 'played', 1], ['HINCRBY', `p:${id}`, 'points', points])
        if (won) cmds.push(['HINCRBY', `p:${id}`, 'wins', 1], ['HINCRBY', `p:${id}`, 'guessTotal', guesses])
        cmds.push(['ZINCRBY', 'pts', points, id])
        const puzzle = int(g.puzzle, 100000)
        if (puzzle) {
          // The first finished daily of the day is the one that counts.
          const dk = `d:${puzzle}:${id}`
          const [isNew] = await redis([['HSETNX', dk, 'won', won ? '1' : '0']])
          if (isNew === 1) {
            cmds.push(['HSET', dk, 'guesses', guesses, 'hints', hints], ['EXPIRE', dk, WEEK])
            cmds.push(['ZADD', `dpts:${puzzle}`, points, id], ['EXPIRE', `dpts:${puzzle}`, WEEK])
          }
        }
      }
    } else {
      cmds.push(['ZINCRBY', 'pts', 0, id]) // make sure the player is listed
    }
    await redis(cmds)
    return json({ ok: true, points })
  } catch {
    return json({ error: 'store unavailable' }, 502)
  }
}
