# Refill Agent — Demo Dashboard

A static, single-page dashboard that runs the refill agent's logic live in the browser. No backend, no build step, no dependencies. Drag-and-drop deployable to Netlify, Vercel, GitHub Pages, Cloudflare Pages, etc.

## What's in here

```
dashboard/
├── index.html      # markup
├── styles.css      # dark professional theme
├── app.js          # all logic — JS port of the Python modules
├── netlify.toml    # security headers + publish dir
└── README.md       # this file
```

`app.js` is a 1:1 port of:

- `salesforce_client.py` → phone normalization, fuzzy med match, mock SOQL
- `dob_verify.py` → multi-format DOB parser, lockout state machine
- `retry.py` → exponential backoff with jitter, idempotency keys, cumulative-wait ceiling
- `refill_orchestrator.py` → the patient journey wire diagram

## What the dashboard demos

| Section | What it shows |
|---|---|
| Patient Journey | Click through a full refill from phone-in to confirmation. Five preset patients cover the failure modes. |
| Phone Normalizer | Live E.164 normalization with garbage-input rejection. |
| DOB Parser | Numeric, English/Spanish spelled, voice transcription. Locale toggle. |
| Med Disambiguation | Fuzzy match (Levenshtein ≤ 2) including transcription typos. |
| Retry Simulator | Backoff + jitter visualized; failure-mode toggle. |
| Zero Results Tree | The four causes of empty SOQL and why each gets a different response. |
| Malformed 200 | The trickiest error case — idempotency + verification read. |
| DOB Lockout | Two-strike state machine with neutral language on lockout. |
| SOQL Queries | The three queries with edge cases, plus the production parent-child query. |
| Architecture | Module boundaries and the four-stage flow. |

## Run locally

Any static server works. Quick options:

```bash
# Python (standard library)
cd dashboard && python3 -m http.server 8000
# → http://localhost:8000

# Node
npx serve dashboard
```

Or just open `dashboard/index.html` directly — works because there's no fetch/CORS.

## Deploy to Netlify

**Option A — drag and drop (fastest, ~30 seconds).**

1. Go to <https://app.netlify.com/drop>.
2. Drag the `dashboard` folder onto the page.
3. Done — you'll get a URL like `https://something-something.netlify.app`.

**Option B — Netlify CLI.**

```bash
npm install -g netlify-cli
cd dashboard
netlify deploy --prod
# Follow the prompts; publish directory is the current dir (".").
```

**Option C — connect a GitHub repo.**

1. Push `dashboard/` to a GitHub repo.
2. Netlify → "Add new site" → "Import from Git" → pick the repo.
3. Build command: leave empty. Publish directory: `dashboard` (or `.` if the repo root *is* the dashboard).
4. Deploys on every push.

## Deploy elsewhere (free tiers)

- **Vercel**: `npx vercel` from the `dashboard` folder.
- **Cloudflare Pages**: connect repo, build command empty, output dir `dashboard`.
- **GitHub Pages**: push to a repo, enable Pages from `main` / root or `/dashboard`.
- **Surge.sh**: `npx surge dashboard`.

All have generous free tiers and HTTPS by default.

## Custom domain (optional)

After deploy on Netlify: Site settings → Domain management → Add custom domain. Point a CNAME / A record at the provided target. SSL is auto-provisioned.

## Notes

- All logic runs client-side. No PHI is ever transmitted; the "patients" are mock data hardcoded in `app.js`.
- For the interview presentation, the dashboard is meant to complement (not replace) the written response and the Python source. Use the dashboard to run scenarios live during the discussion.
