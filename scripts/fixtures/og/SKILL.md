# OG skill fixture

Committed stand-in for the gitignored `.grok/skills/og` docs so CI can still
pin the brand-check contract.

The pending marker lives at `/workspace/.grok/og-pending` and is stale after 10 minutes.

## Brand-asset pass:

The pass is never waited for. **No `wait_tasks`, never `get_task_output` on it.**

Self-check with:

```
node scripts/brand-check.mjs --game
node scripts/brand-check.mjs --placeholder-ok
```

Hand-overs:

```
node scripts/write-atomic.mjs /workspace/.grok/og.jpg.tmp public/og.jpg
node scripts/write-atomic.mjs /workspace/.grok/x-banner.jpg.tmp public/x-banner.jpg
node scripts/write-atomic.mjs /workspace/.grok/site.json.tmp src/lib/og/site.json
```
