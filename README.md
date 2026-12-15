# Woordle

A five-letter word puzzle: six guesses, colour feedback per letter, a shared daily word, unlimited practice, shareable results and local stats.

- **Teal** = right letter, right spot. **Orange** = in the word, wrong spot. **Grey** = not in the word.
- Daily puzzle #1 is 15 Dec 2026; the word rolls over at local midnight.
- Stats, streaks and in-progress games are kept in `localStorage`.

## Develop

```bash
npm install
npm run dev     # local dev server
npm run build   # production build to dist/
```

## Word lists

`src/words.ts` holds the curated answer list (shuffled into the daily order) and the accepted-guess dictionary (5-letter entries from the MIT-licensed `an-array-of-english-words`). Regenerate with your own seed/list via `scripts/answers.txt`.

## Deploy

Static Vite app. On Vercel, import the repo and keep the defaults (framework: Vite, output: `dist`).

## Shared scoreboard

`api/scores.ts` is a Vercel function that stores results in Upstash Redis (free tier).

1. In Vercel: **Project → Storage → Create Database → Upstash for Redis** (free plan), connect it to this project. That adds `KV_REST_API_URL` and `KV_REST_API_TOKEN` (or `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN`).
2. Redeploy.

Everyone is on the scoreboard. Each player picks a tag (an emoji, a name or letter, or both) after their first game or from the trophy button, and can edit it any time. To turn the scoreboard off for everyone, set the env var `SCOREBOARD=off` and redeploy.

Boards: **Today's daily** (first finished result per player, ranked by guesses then hints) and **All time** (wins, then average guesses). Results are sent from the browser, so it's a friendly scoreboard, not cheat-proof.
