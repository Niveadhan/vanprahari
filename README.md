# MP-Patrol — Setup Guide

*(formerly “Van Prahari”)*

An all-in-one field app for forest staff. Everything is saved to **one division Google Drive** (photos, KML files) and **one Google Sheet** (all records).

| Module | What it does |
|---|---|
| Login | Two logins: **Field staff** (Beat Guard, Deputy Ranger, Range Officer) and **Officers** (Range Officer, SDO, DFO, Admin). Employee ID / mobile + password; new users and forgotten passwords use **OTP to the registered mobile** (email fallback). |
| Patrol (गश्त) | Starts with a **single or group selfie** (front camera, GPS-stamped). M-STrIPES-style patrol: type, team, purpose → live GPS track on a map, distance/time, observations with photos (wildlife sighting, pugmark/scat, illegal felling, encroachment, mining, poaching/snare, fire, grazing, water source, carcass, HWC). Works **offline**, survives app restarts, exports **KML** (Google Earth / Google My Maps). |
| Beat inspection (बीट निरीक्षण) | Range → Circle → Beat, then Patrol, plus **as many entries as found** for Avaidh Katai (each stump: species, girth), Avaidh Atikraman (each encroachment: name, area, type), Avaidh Mining (each spot: mineral, quantity) and **every Munara checked** (number, condition). Each entry has its own **GPS photo**, and the compartment is detected automatically. |
| Attendance (उपस्थिति) | **On leave:** one tap, with no photo or other details needed. **Present:** checks the GPS against the employee's **HQ (500 m radius)**. Outside HQ, it shows a red warning and asks **Official work / Leave** (remarks optional) before the photo. Photo from camera or gallery, stamped bottom-left with **GPS, date, time, elevation, accuracy and auto-written टीप** (including the HQ status). |
| Daily works (दैनिक कार्य) | Weeding (निंदाई), Construction (निर्माण), plus plantation, pits, fire line, SMC, other — compartment, quantity, labour, photos. |
| Photo upload (फ़ोटो अपलोड) | Construction / Forestry / Samiti works — multiple stamped photos. |
| Maps | The **Lamta Project compartments** (218, from `COMP_218_FINAL`) are built in and work offline. Patrol maps show transparent compartments with the **compartment number in the middle**; GIS shows **borders only**. GPS readouts, patrol screens and photo stamps show which compartment you're in. |
| GIS tools | **Compass**, **GPS location** (decimal and degree-minute-second, accuracy, elevation), **draw paths** (length + **elevation profile**) and **polygons** (area in ha / m² / acre), **points**, **add KML / KMZ** layers. A **Layers** list like Google Earth's "Places" lets you rename, hide, recolour and set opacity in %. **Export** as KML or GeoJSON, to the phone or to Google Drive. |

Every entry is saved on the phone first and **uploads automatically** when internet returns. The home screen shows how many are pending.

---

## Files

```
vanprahari/
├── index.html          ← the field app (staff)
├── lamta.js            ← Lamta Project compartments (built-in map layer)
├── dashboard.html      ← the officers' dashboard
├── config.js           ← paste the backend URL here (the only file to edit)
├── sw.js               ← offline support
├── manifest.json       ← makes it installable
├── icons/              ← MP-Patrol logo and app icons
├── data/Lamta_compartments_merged.kml  ← both KMLs merged (for Google Earth; not needed on GitHub)
└── backend/
    ├── Code.gs         ← Google Drive / Sheet backend (Apps Script)
    └── appsscript.json
```

---

## Step 1 — Backend in the division Google account (15 min)

1. Log in to the **division's Google account** (the Drive where data should go) and open <https://script.google.com> → **New project**. Name it `Van Prahari Backend`.
2. Delete the sample code and paste the whole of `backend/Code.gs`.
3. *(Optional)* Project Settings ⚙ → tick "Show appsscript.json" → paste `backend/appsscript.json` (sets the time zone to Asia/Kolkata).
4. In the function dropdown, pick **`setup`** → **Run** → allow the permissions. The log shows links to:
   - folder **Van Prahari Data** in Drive
   - sheet **Van Prahari – Data**
   *(To use an existing Drive folder instead, first add a Script Property `ROOT_FOLDER_ID` = that folder's ID, then run setup.)*
5. **Deploy → New deployment →** type **Web app** → Execute as **Me** → Who has access **Anyone** → Deploy. Copy the **Web app URL** (`https://script.google.com/macros/s/…/exec`).

> "Anyone" is needed so phones can reach it. The app's own login protects the data: every upload needs a valid session token.

> When you change `Code.gs` later: Deploy → **Manage deployments** → ✏ → Version: **New version**. That keeps the same URL.

## Step 2 — Add staff and beats in the Sheet

**Users** tab — one row per employee:

| EmpID | Name | Designation | Mobile | Email | Range | Circle | Beat | Role | Active |
|---|---|---|---|---|---|---|---|---|---|
| FG1023 | Ramesh Uikey | Beat Guard | 9876543210 | (optional) | Betul | Khedi | 412 | beatguard | TRUE |

…and, at the end of the row, the **HQ** used for attendance:

| HQName | HQLat | HQLng | HQRadius_m |
|---|---|---|---|
| Khedi Naka | 21.901600 | 77.899100 | 500 |

**Role** values:

| Role | Login | Sees |
|---|---|---|
| `beatguard` | Field staff | all field modules + GIS; puts attendance |
| `deputy` | Field staff | same as beat guard; puts attendance |
| `ranger` | Field staff **and** Officers | field modules + attendance, and the dashboard for **own Range** only |
| `sdo`, `dfo` | Officers | dashboard for **all employees** (view only) |
| `admin` | Officers | dashboard for all employees, **plus editing / deleting data and managing staff & HQ** |

- Leave **PassHash / Salt / PasswordSetOn** empty. Staff set their own password with OTP on first use.
- To **disable** someone, set Active = FALSE. To **force a password reset**, clear their PassHash (or use *Reset password* in the dashboard).
- **Easier:** after the first admin can log in, add or edit staff and their HQ from the dashboard (**Staff & HQ** tab). You can paste the HQ location as `21.9016, 77.8991` or as a Google Maps link.
- Delete the sample rows `ADMIN1` / `BG001` once your own admin exists.

**Masters** tab — every Range / Circle / Beat combination (one beat per row). The app's dropdowns come from here and refresh at each login.

## Step 3 — SMS OTP

Indian SMS gateways need DLT registration for OTP templates. The usual choice is **Fast2SMS** (simplest; it has an "OTP" route). MSG91 and 2Factor also work.

In Apps Script → Project Settings → **Script Properties**, add:

| Property | Example value |
|---|---|
| `SMS_URL` | `https://www.fast2sms.com/dev/bulkV2?authorization=YOUR_API_KEY&route=otp&variables_values={otp}&numbers={mobile}` |

`{mobile}` (10 digits), `{otp}` and `{message}` are replaced automatically. Run **`testSms`** from the editor to check it.

**Without an SMS gateway:** if a user has an **Email** in the Users tab, the OTP goes by email (free, through the division Gmail). That's useful while DLT approval is pending.

## Step 4 — Connect the app and host it (free)

1. Open `config.js` in Notepad and paste the Web app URL between the quotes:
   ```js
   window.VP_CONFIG = { API_URL: 'https://script.google.com/macros/s/XXXX/exec' };
   ```
2. Host the folder on **GitHub Pages**. GPS and camera require **https**, which this provides:
   - Create a free GitHub account → New repository `vanprahari` (Public) → **Add file → Upload files** → upload everything *except* the `backend` folder → Commit.
   - Settings → Pages → Branch `main` / root → Save. After about a minute the app is live at `https://<username>.github.io/vanprahari/`.
3. Open the link. Under the login box you should see **● Connected to Google Drive backend (v1.2)**. If it says *Demo mode* or *not connected*, tap **⚙ Connection → Test** and it tells you exactly what to fix.
4. On each Android phone, open that link in **Chrome** → ⋮ → **Install app / Add to Home screen**. It now opens like a normal app, also offline.

## Step 5 — Android APK (optional, for sharing on WhatsApp or the Play Store)

1. Go to <https://www.pwabuilder.com>, enter your GitHub Pages link → **Package for stores → Android**.
2. Download the zip. It contains a signed **.apk** (sideload / WhatsApp) and an **.aab** (Play Store). Keep the signing key file safe; you need it for updates.
3. App updates: just upload a new `index.html` to GitHub. Installed apps pick it up automatically, with no new APK needed.

---

## Officers' dashboard

Open `https://<username>.github.io/vanprahari/dashboard.html` on a laptop, or choose **Officers** on the app's login screen. It also works on a phone.

- **Range Officer:** sees only the employees of their own Range.
- **SDO / DFO:** see all employees.
- **Admin:** sees all employees and can **edit** or **delete** any entry (✎ / 🗑 buttons). Admin can also add and edit staff, roles and HQ in **Staff & HQ**. Every change is recorded in the **AuditLog** tab of the Sheet (who, when, old value, new value). A deleted row is kept there as a copy.

Attendance counts Beat Guards, Deputy Rangers and Range Officers. SDO, DFO and Admin are not counted.

**What it shows** (pick dates and filter by Range / Circle / Beat / Employee):
- **Overview:** staff count, present today, patrol km, inspections, works and photos. Two charts: attendance % per day, and entries per day by module. A list of **issues reported** (illegal felling, encroachment, mining, damaged/missing munara, poaching, fire…), and staff with **no activity**.
- **Attendance:**
  - **Daily view:** status (at HQ / out of HQ on official work / leave / working without attendance / absent), the HQ check with distance and remarks, in–out times, GPS and photo.
  - **Register** for the whole period: **P** at HQ, **O** out of HQ on official work, **L** leave, **W** working without attendance, **–** no entry. CSV export is available.
- **Employees:** one row per employee (days present, patrols, km, observations, inspections, works, photos, last entry). Click a row to see everything that person uploaded, with photos.
- **Patrols:** totals by beat, observations by category, and every patrol with its KML and Drive folder.
- **Beat inspections:** each report with the 5 items colour-coded and photographed, plus beats **not inspected** in the period.
- **Works & photos:** every photo organised **work-wise**: Daily works (Weeding, Construction, Plantation…), Photo uploads (Construction / Forestry / Samiti works), Beat inspection items, Patrol observations, Attendance. Within each, photos are grouped by date and beat. Click a photo for the full size and an **Open in Google Drive** link.

- **GIS files:** every KML / GeoJSON saved to Drive from the GIS tools, with features, km and ha.
- **Staff & HQ:** every employee with role, beat, HQ (with a map link) and whether the password is set; flags field staff without an HQ.

Every table has a **⬇ CSV** button that opens in Excel.

---

## Upgrading to version 1.3, MP-Patrol (if you already set it up)

1. **Backend:** paste the new `backend/Code.gs` into your Apps Script project → Save → choose **`setup`** → **Run**. This adds the **InspectionEntries** tab and the patrol selfie columns, and keeps all data. Then **Deploy → Manage deployments → ✏ → Version: New version → Deploy**.
2. **GitHub:** upload `index.html`, `dashboard.html`, `sw.js`, `manifest.json`, `lamta.js` and the whole `icons` folder (replace the old files) → Commit. **Keep your `config.js`.**
3. **Phones:** open the app with internet. The new name, logo and features load automatically. Installed home-screen icons may keep the old picture until the app is removed and installed again from Chrome.

## Upgrading to version 1.2

1. **Backend:** open your Apps Script project and replace all the code with the new `backend/Code.gs`, then Save.
2. Choose **`setup`** → **Run** once. It **adds the new columns** (HQ in Users, HQ check in Attendance) and the **GIS** and **AuditLog** tabs. Existing data is untouched.
3. Deploy → **Manage deployments** → ✏ → Version: **New version** → Deploy. The URL stays the same.
4. **Sheet → Users:** set **Role** for everyone. Old values still work: `staff` = beat guard and `officer` = DFO. Make yourself `admin`, then fill in the HQ for each field employee, in the sheet or from the dashboard.
5. **GitHub:** upload `index.html`, `dashboard.html` and `sw.js` (replace the old ones) → Commit. Keep your `config.js`.

## Upgrading from version 1.0

1. **Backend:** open your Apps Script project → replace all the code with the new `backend/Code.gs` → Save → **Deploy → Manage deployments → ✏ (edit) → Version: New version → Deploy**. The URL stays the same, and there's no need to run `setup` again.
2. **Sheet:** in the Users tab, set **Role** = `dfo` / `ranger` etc. for the officers who should open the dashboard.
3. **GitHub:** put your Web app URL in `config.js`, then upload `config.js`, `dashboard.html`, `index.html` and `sw.js` (replace the old files) → Commit. Phones pick up the new app version automatically the next time they open it with internet.

> Photos taken with version 1.1 also save a small thumbnail (in the `_thumbs` folder) so the dashboard gallery loads fast. Older photos still show; they just load a little slower.

---

## Where the data goes

```
Van Prahari Data/  (division Drive)
├── Van Prahari – Data   (Google Sheet: Attendance, Patrols, PatrolObservations,
│                         BeatInspections, DailyWorks, Photos, GIS, Users,
│                         Masters, AuditLog)
├── Attendance/2026-11/<Range>/<Beat>/FG1023_20261101_093012_attendance_….jpg
├── Patrol/2026-11/<Range>/<Beat>/2026-11-01_0630_FG1023/  (KML + observation photos)
├── Patrol KML (all)/    ← every patrol KML in one place (for the patrolling dashboard)
├── Beat Inspection/2026-11/<Range>/<Beat>/<date>_<EmpID>/
├── Daily Works/<Weeding|Construction|…>/2026-11/<Range>/<Beat>/
├── Photo Upload/<Construction works|Forestry works|Samiti works>/2026-11/<Range>/<Beat>/
├── GIS/2026-11/<Range>/<Beat>/   ← KML / GeoJSON saved from the GIS tools
└── _thumbs/             ← small copies used by the dashboard (don't delete)
```
Every sheet row links to its photos. Each photo's Drive description also holds its GPS, elevation, time and teep. A record is never saved twice, even if a phone retries.

---

## Field instructions for staff (short)

1. **Location must be ON**, with mode set to *High accuracy*. The first time, allow Location and Camera for the app.
2. **Patrol:** Start → keep the app open (the screen stays on automatically). Use *Add observation* for pugmarks, felling and similar finds. Tap *End* when done. If the phone restarts, open the app and the patrol continues.
3. **Before going to the field (maps):** with internet on, start a patrol screen and zoom over your beat once. Those map tiles are then saved for offline use. GPS tracking itself never needs internet.
4. Back in network, the entries upload by themselves. Check the home screen chip, which should read **✓ All uploaded**.

---

## Known limits

- **Screen must stay on during a patrol.** An installed web app cannot record GPS while the phone is locked (Android stops it). The app keeps the screen awake automatically. For true locked-screen tracking like GeoTracker, the next step is a native Android wrapper (Capacitor + background-geolocation plugin) around this same app.
- **Map inside the app** uses OpenStreetMap / Esri satellite / OpenTopoMap, because Google does not allow its map tiles to be stored for offline use. Google Maps is still used for: *Open in Google Maps* on any patrol, and KML files that open directly in **Google Earth** and **Google My Maps**.
- **Compass** uses the phone's magnetic sensor and points to magnetic north. Keep the phone flat and away from vehicles and metal, and calibrate with a figure-8 if readings jump. Phones without a compass sensor show the direction of movement from GPS instead.
- **Elevation profile of a path** uses a free terrain model (Copernicus DEM, 90 m, via Open-Meteo) and needs internet. Offline, build the path with **Add GPS point** and the phone's GPS elevations are used.
- **KMZ** files need internet once, to load the unzip tool. Plain **KML** works fully offline.
- **Elevation** on photos comes from the phone's GPS chip. Some phones report it only after a few seconds outdoors, and the stamp shows "—" if unavailable.
- **Demo mode:** with `config.js` empty, the app runs with password `demo` and OTP `123456` and keeps data only on the phone, and the dashboard shows sample data (password `demo`). Good for training and for a first look.
