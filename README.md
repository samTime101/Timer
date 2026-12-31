# Until — a calm countdown timer

A small, polished countdown website. Pick a date and time, give it a name, and Until counts down live — days, hours, minutes and seconds — then lets you know the moment it arrives.

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/samTime101/Timer)

## Run it locally

Requires Node.js 18+ (no npm dependencies to install):

1. Copy `.env.example` to `.env` and set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `SESSION_SECRET`.
2. Start the server:

```bash
npm start
# Site:  http://localhost:4173
# Admin: http://localhost:4173/admin
```

## Deploy to Vercel

1. Go to [vercel.com/new](https://vercel.com/new) and import `samTime101/Timer` from GitHub (or use the **Deploy with Vercel** button above).
2. Add Environment Variables in **Project Settings → Environment Variables**:
   - `ADMIN_EMAIL`
   - `ADMIN_PASSWORD`
   - `SESSION_SECRET` (any long random string)
3. For permanent cross-device writes on Vercel, add a free **Upstash Redis / Vercel KV** integration in your Vercel project (it automatically sets `KV_REST_API_URL` and `KV_REST_API_TOKEN` or `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`).
4. Deploy. Open `/admin` to sign in and publish permanent timers (you can also click **Import from this browser** to copy timers saved in `localStorage`).

## What it does

- **Set any date & time** — a countdown clock starts immediately.
- **Quick start** — one-tap timers for 5 min, 25 min, 1 hour, tomorrow 9am, next week and New Year.
- **Multiple timers** — keep several countdowns; click any card to bring it into the spotlight.
- **Finished state** — a chime, a little confetti, "It's time." and a button to jump to the next timer.
- **Undo** — deleted or cleared timers can be restored from the toast.
- **Saved locally** — timers, the active timer and the chime setting persist in `localStorage`; nothing leaves the browser.
- **Responsive & accessible** — works from small phones to wide desktops, with keyboard focus handling, a skip link, screen-reader announcements and reduced-motion support.

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, metadata, form, templates |
| `styles.css` | Design system, layout, animations, responsive rules |
| `app.js` | Timer logic, persistence, chime, confetti, toasts |
| `favicon.svg` | Little clock favicon |
| `vercel.json` | Vercel static-site configuration and security headers |
| `.gitignore` | Keeps `.vercel`, dependencies, logs and local env files out of Git |

Fonts (Instrument Serif, DM Sans, DM Mono) are loaded from Google Fonts with system fallbacks. If you add inline styles or load assets from a new origin later, update the Content Security Policy in `vercel.json` to match.
