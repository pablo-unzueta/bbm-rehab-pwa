# BBM Low Back Rehab · 30-Min Express (Barbell-Free PWA)

An offline-first iPhone Progressive Web App built around the **Barbell Medicine Low Back Pain Rehab Template**, designed for fast, calm, barbell-free 30-minute sessions at either a commercial gym or your home gym.

## Highlights (V2)

- **Guided "One Step at a Time" Workout Flow** — zero-scroll active workout screen that walks you through each warm-up, working set, and Phase 1 superset round one card at a time, with inline form cues (`ⓘ`), a live `30:00` pacing countdown, calm rest timer with **"Up Next"** station-switch prompts, smart dynamic rest tightening, and an optional Bonus Gate when you have `>= 4:00` left.
- **Plain-English Effort Logging (`Too Easy / Just Right / Too Hard`)** — 1-tap effort buttons backed by the BBM e1RM formula (`0.0005x² - 0.0342x + 1.025`), auto-suggested weights rounded to 5 lb, inline `−10 / −5 / +5 / +10` (plus `±2.5` fine-tune) weight controls, and automatic mid-session autoregulation of remaining sets.
- **1-Tap `Gym | Home` Toggle** — switch effortlessly on the **Today** screen (or before set 1 inside an active workout) between:
  - **Gym mode:** commercial-gym machines (`Leg Press`, `Hip Thrust / Glute Drive`, `45° & Seated Back Extension`, `Leg Curl`, `Cable Stack`, upper machines) + dumbbells, zero barbells.
  - **Home mode:** tailored 40-day Home rehab curriculum built around a **Back Extension Machine, Dumbbells, Adjustable Bench, and Plyo Box**, with Home-filtered threat-ladder exercise swaps, separate Gym/Home slot overrides, and Home-friendly off-day conditioning.
- **Calm 3-Tab Shell (`Today` · `Progress` · `More`)** — distraction-free **Today** hero card with quick access to **Off-Day Cardio & Conditioning (GPP)** timers (`20–25m LISS`, `4m+16m HIIT`, `6m AMRAPs`), plain-English **Progress** KPIs and strength/pain trend charts, and **More** for the full 12-week program browser, BBM guidelines, and sync/backup settings.
- **Rehab Safety First** — 5-second post-workout pain & function check-in, 24-hour flare follow-up banner (BBM's Two Rules), 1-tap threat-ladder exercise swapping with `Back Feels Irritated` flagging, and workload balance tracking.
- **Offline-First + Google Sheets Sync** — persists instantaneously to `IndexedDB` + `localStorage` on your iPhone, queues updates offline with bounded retry backoff, and appends completed workouts and GPP logs to Google Sheets via Apps Script (including a dedicated rightmost `Location` column — `Gym` or `Home` — on `Sessions` and `Workout Log` with automatic, non-destructive header migration for existing sheets).

---

## Deploy to GitHub Pages & Install on iPhone (3 Minutes)

1. **Create a new GitHub repo** (public or private with Pages enabled) and push this folder:
   ```bash
   git init
   git add .
   git commit -m "BBM Low Back Rehab 30m Express PWA (V2)"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USER>/<YOUR_REPO>.git
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Wait ~1 minute for the **Deploy PWA to GitHub Pages** workflow to finish, then open `https://<YOUR_USER>.github.io/<YOUR_REPO>/` in **Safari** on your iPhone.
4. Tap **Share → Add to Home Screen → Add**.

---

## Optional: Connect Google Sheets Sync (2 Minutes)

1. Open Google Sheets and create a new spreadsheet (or open your existing V1 workbook).
2. Click **Extensions → Apps Script**.
3. Replace the editor contents with [google-sheets/Code.gs](./google-sheets/Code.gs).
4. **Recommended (Security):** Set `SECRET_TOKEN` near the top of `Code.gs` to a strong random string (24+ characters) — or store it under **Project Settings → Script Properties** as `SECRET_TOKEN` — and press **Save**. Without a token, anyone who has your Web App URL can write to the sheet.
5. Click **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone
6. Authorize and copy the resulting Web App URL (`https://script.google.com/macros/s/.../exec`).
7. In the PWA, open **More → Sync & Backup**, paste the Web App URL and the exact same **Secret Token**, and tap **Test Connection**.

> **Updating an existing V1 sheet to V2:** Paste the updated `google-sheets/Code.gs` in Apps Script, save, then click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**. Your Web App URL stays the same, and `Code.gs` automatically appends the dedicated rightmost `Location` column to row 1 of existing `Sessions` and `Workout Log` sheets without shifting or overwriting any existing columns.

---

## Local Development & Tests

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests (BBM RPE math, pacing, program & Home parity, guided queue, Code.gs migration)
npm run build    # production build + Workbox service worker
```
