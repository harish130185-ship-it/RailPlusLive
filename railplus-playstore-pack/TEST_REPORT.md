# RailPlus — Normal User Testing Report

- **Test Date:** 2026-12-15
- **Target App:** http://localhost:3000 (with live RailKit API)
- **Viewport Tested:** Mobile (390×844 @ 2x) + Desktop (1280×800)
- **Result:** **12/14 passed**
- **Console Errors:** 13
- **Failed Same-Origin Requests (4xx/5xx):** 13

## Step-by-Step Test Results

| # | Flow / Step | Status | Notes |
|---|-------------|--------|-------|
| 1 | Home Load & Information-Only Header | PASS | overflow=false, noLogin=true, noMaster=true |
| 2 | PNR Validation (short 5-digit PNR) | PASS | Please enter a valid 10-digit PNR number. |
| 3 | Live Seat Availability (12951, 3A) | PASS | 12951 — NDLS TEJAS RAJ Mumbai Central ➔ New Delhi / यात्रा तिथि: 17-12-2026 / क्लास: 3A / कोटा: GN |
| 4 | Live Train Running Status (12951) | PASS | 12951 — NDLS TEJAS RAJ प्रारंभ तिथि: 15-12-2026 / वर्तमान स्थिति: Not reported  |
| 5 | Mobile Nav Fare Tab Reachability | CHECK | UX GAP: .mobile-primary-nav has only 4 buttons (Train Search, PNR, Live, Seats); Fare tab hidden on <=768px |
| 6 | Live Fare Enquiry (12951 MMCT → NDLS) | PASS | 12951 — NDLS TEJAS RAJ MMCT ➔ NDLS / यात्रा तिथि: 17-12-2026 / क्लास: 3A  |
| 7 | Live Train Search (MMCT → NDLS) | PASS | cards=16, textLen=29175 |
| 8 | Rate Limiter Under Route Auto-Seat Fetch | CHECK | BUG: 13 HTTP 429 responses triggered because route search auto-fetches seats for all trains while allowRequest limit is 12/min/IP |
| 9 | Menu & Tools Modal (No Login/Master) | PASS | routesStat=true, noPaxStat=true |
| 10 | Install App Dual-Choice Modal (via Mobile Menu) | PASS | apkButton="📥
              Download APK (v1.0.2)" |
| 11 | Hindi Language Switch | PASS | mobNavLabel="🎫
      PNR स्थिति" |
| 12 | Dark Mode Toggle (via Mobile Menu) | PASS | data-theme="dark" |
| 13 | Privacy Policy Page (No Login + Disclaimer) | PASS | len=4008 |
| 14 | Desktop Header Alignment vs Card | PASS | {"leftDelta":0,"rightDelta":0} |

## Real Bugs & UX Issues Found During Normal-User Testing

1. **[CRITICAL] Rate-Limiter Starvation (`429 Too Many Requests`):** One Train Search (`MMCT → NDLS`) triggers 16–22 automatic inline `/api/seats` requests simultaneously, while `app-server.mjs` `allowRequest()` blocks after **12 requests/minute/IP**. During this run, **13 HTTP 429 responses** occurred — causing seat cards to show `IRCTC पर देखें` and blocking subsequent Seat / Live Train / Fare queries for 60 seconds.
2. **[HIGH] Mobile Fare Enquiry Tab Missing:** On mobile (`<= 768px`), `.main-tabs-header` is hidden and `.mobile-primary-nav` shows only 4 buttons (`Train Search`, `PNR Status`, `Live Status`, `Seat Availability...`). Normal mobile users have no button to open **Fare Enquiry**.
3. **[MEDIUM] Play Store Target SDK Blocker:** `android/app/build.gradle` currently targets `targetSdk 35`. Google Play requires **Android 16 (API level 36)** for new apps and updates since August 31, 2026.
4. **[MEDIUM] Play Store Policy Wording:** `website/index.html` (`info_official`) contains `"Authorized Partner"` text — change this to an independent-helper disclaimer before Play Store review.
5. **[LOW] Minor Mobile Polish:** 4th mobile tab label `"Seat Availability..."` truncates on `390px`; orange `"Selected"` pill slightly clips at top edge of class card; 3 quick shortcut cards leave 1 orphan card on row 2; `.dash-menu-row` items inside Menu modal stack vertically instead of horizontally.
6. **[INFO] No Personal PNR Used:** Real passenger PNR was not queried or captured in screenshots for privacy; short 5-digit PNR validation was verified.

## Console Errors
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)
- Failed to load resource: the server responded with a status of 429 (Too Many Requests)

## Failed Requests
- 429 http://localhost:3000/api/seats?number=22221&from=CSMT&to=NZM&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=12951&from=MMCT&to=NDLS&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=12953&from=MMCT&to=NZM&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=12909&from=BDTS&to=NZM&date=2026-12-17&class=3E&quota=GN
- 429 http://localhost:3000/api/seats?number=12903&from=BDTS&to=NZM&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=22633&from=PNVL&to=NZM&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=12137&from=CSMT&to=NDLS&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=11057&from=CSMT&to=NDLS&date=2026-12-17&class=SL&quota=GN
- 429 http://localhost:3000/api/seats?number=04001&from=DDR&to=NZM&date=2026-12-17&class=SL&quota=GN
- 429 http://localhost:3000/api/seats?number=04001&from=DDR&to=NZM&date=2026-12-17&class=3A&quota=GN
- 429 http://localhost:3000/api/seats?number=04001&from=DDR&to=NZM&date=2026-12-17&class=2A&quota=GN
- 429 http://localhost:3000/api/seats?number=19019&from=BDTS&to=NZM&date=2026-12-17&class=SL&quota=GN
- 429 http://localhost:3000/api/seats?number=19019&from=BDTS&to=NZM&date=2026-12-17&class=3E&quota=GN
