# BBM Low Back Rehab · 30-Min Express (Barbell-Free PWA)

An offline-first iPhone Progressive Web App built around the **Barbell Medicine Low Back Pain Rehab Template**, redesigned for:
- **Zero barbells** — commercial-gym machines (`Leg Press`, `Hip Thrust / Glute Drive`, `45° & Seated Back Extension`, `Leg Curl`, `Cable Stack`, upper machines) + upper-body dumbbells.
- **30 minutes total (including warm-ups)** — single-station commercial gym flow, Express Pin/Sled Ramp-Ups, live 30:00 countdown with smart dynamic rest tightening, and Express GPP timers (`20–25m LISS`, `4m+16m HIIT`, `6m AMRAPs`).
- **Zero-friction RPE logging** — built-in BBM e1RM formula (`0.0005x² - 0.0342x + 1.025`), auto-suggested weights rounded to 5 lb, live mid-session autoregulation, 1-tap threat-ladder exercise swapping, and offline low-back setup cues.
- **Rehab safety** — post-workout pain/function check-in + 24-hour flare follow-up banner (BBM's Two Rules), e1RM & pain SVG trend charts, and AU/ACWR workload tracking.
- **Offline-first + Google Sheets sync** — saves instantly to `IndexedDB` on your iPhone and optionally appends finished workouts to Google Sheets via Apps Script.

---

## Deploy to GitHub Pages & Install on iPhone (3 Minutes)

1. **Create a new GitHub repo** (public or private with Pages enabled) and push this folder:
   ```bash
   git init
   git add .
   git commit -m "Initial BBM Low Back Rehab 30m Express PWA"
   git branch -M main
   git remote add origin https://github.com/<YOUR_USER>/<YOUR_REPO>.git
   git push -u origin main
   ```
2. On GitHub, go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Wait ~1 minute for the **Deploy PWA to GitHub Pages** workflow to finish, then open `https://<YOUR_USER>.github.io/<YOUR_REPO>/` in **Safari** on your iPhone.
4. Tap **Share → Add to Home Screen → Add**.

---

## Optional: Connect Google Sheets Sync (2 Minutes)

1. Open Google Sheets and create a new spreadsheet (or open your existing workbook).
2. Click **Extensions → Apps Script**.
3. Replace the editor contents with [google-sheets/Code.gs](./google-sheets/Code.gs).
4. **Recommended (Security):** Set `SECRET_TOKEN` near the top of `Code.gs` to a strong random string (24+ characters) — or store it under **Project Settings → Script Properties** as `SECRET_TOKEN` — and press **Save**. Without a token, anyone who has your Web App URL can write to the sheet.
5. Click **Deploy → New deployment → Web app**:
   - **Execute as:** Me
   - **Who has access:** Anyone
6. Authorize and copy the resulting Web App URL (`https://script.google.com/macros/s/.../exec`).
7. In the PWA, open **Program → Sheets Sync & Backup**, paste the Web App URL and the exact same **Secret Token**, and tap **Test Connection**.

> **Updating `Code.gs` later:** After editing and saving the script in Apps Script, click **Deploy → Manage deployments → Edit (pencil icon) → Version: New version → Deploy**. Your Web App URL stays the same.

---

## Local Development & Tests

```bash
npm install
npm run dev      # local dev server
npm test         # unit tests (BBM RPE math, pacing, program integrity)
npm run build    # production build + Workbox service worker
```
