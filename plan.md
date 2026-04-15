# WhatsApp Number Checker - Project Plan

## End Goal

A Chrome extension that reads phone numbers from a Google Sheet, automatically checks each number on WhatsApp, and visually highlights which numbers are **NOT on WhatsApp** — all without any API keys or setup.

---

## How It Works

```
Google Sheet (Name + Number)
        |
        v
  Chrome Extension reads the sheet
        |
        v
  Opens WhatsApp Web for each number
        |
        v
  Detects: Is this number on WhatsApp?
        |
        +---> YES  --> Green badge in extension
        |                Green highlight in results overlay
        |
        +---> NO   --> Red badge in extension
        |                Red highlight in results overlay
        |
        +---> ???  --> Yellow badge (timeout/unknown)
        |
        v
  Shows floating results panel on the Google Sheet tab
  User can also download results as CSV
```

---

## Progress Tracker

### Phase 1: Core Extension ✅ DONE
- [x] Chrome extension with Manifest V3
- [x] Popup UI with CSV input (name, number)
- [x] Background script that opens `web.whatsapp.com/send?phone=NUMBER`
- [x] Content script that detects WhatsApp status:
  - `ON_WHATSAPP` — chat box found (number exists)
  - `NOT_ON_WHATSAPP` — "invalid" or "not on WhatsApp" message
  - `NOT_LOGGED_IN` — login screen detected
  - `TIMEOUT` — page didn't respond in time
  - `UNKNOWN` — couldn't determine
- [x] Download results as CSV
- [x] Configurable delay and wait times
- [x] Failsafe timeout per number

### Phase 2: Google Sheets Integration ✅ DONE
- [x] Read data directly from an open Google Sheet tab (no API key needed)
- [x] Content script injected into Google Sheets pages
- [x] CSV export via `gviz/tq` endpoint using browser session cookies
- [x] Auto-inject content script if sheet was already open before extension loaded
- [x] Worksheet/tab selector dropdown
- [x] Uses sheet NAME parameter (`&sheet=SheetName`) for reliable worksheet targeting
- [x] 7 fallback strategies for detecting sheet tab names from DOM
- [x] Floating results overlay panel on the Google Sheet page
- [x] Color-coded results (green/red/yellow)
- [x] "Show in Sheet" button to re-display results

### Phase 3: UI & UX ✅ DONE
- [x] Premium dark theme UI (Inter font, gradients, glassmorphism)
- [x] Live progress bar with percentage
- [x] Status badges (pending, checking, yes, no, unknown)
- [x] Preview table showing all loaded numbers
- [x] Color legend
- [x] Step-by-step workflow (Load → Settings → Check)

### Phase 4: GitHub ✅ DONE
- [x] Repository created at https://github.com/Warlock-DP/wa-checker
- [x] Initial commit with all 6 files pushed

---

## File Structure

```
wa-checker/
├── manifest.json          # Extension config (permissions, content scripts)
├── popup.html             # Extension popup UI (dark theme, premium design)
├── popup.js               # Popup logic (sheet reading, queue management, progress)
├── background.js          # Service worker (processes queue, opens WhatsApp tabs)
├── content.js             # Runs on web.whatsapp.com (detects if number is on WA)
├── sheets-content.js      # Runs on Google Sheets (reads data, shows results overlay)
└── plan.md                # This file
```

---

## Google Sheet Format Required

| Column A (Name) | Column B (Phone Number) |
|-----------------|------------------------|
| Name            | Phone Number           |
| John            | 919876543210           |
| Mary            | 447700900123           |

- Row 1 = headers (skipped automatically)
- Phone numbers must include country code, no `+` prefix
- Extension reads columns A and B only

---

## Known Limitations

1. **WhatsApp Web must be logged in** — the extension needs an active WhatsApp Web session
2. **Rate limiting** — WhatsApp may temporarily block if too many checks are done too fast. Use higher delay values (10-15s) for large lists
3. **Sheet tab detection** — DOM selectors for Google Sheets tabs may break if Google updates their UI. 7 fallback strategies are in place
4. **No direct sheet editing** — results are shown as a floating overlay, not written into sheet cells (would require Google Sheets API + OAuth setup)

---

## Future Enhancements (Not Yet Implemented)

- [ ] Google Sheets API integration (optional) for writing results directly into cells
- [ ] Batch processing with resume capability (save progress, continue after restart)
- [ ] Export results in multiple formats (Excel, JSON)
- [ ] WhatsApp profile picture detection (additional verification)
- [ ] Multi-tab parallel checking (faster but riskier)
- [ ] Browser notification when all checks complete
- [ ] Auto-scroll results overlay to current check
- [ ] Column mapping configuration (custom column selection for name/number)

---

## Tech Stack

| Component | Technology |
|-----------|-----------|
| Extension | Chrome Manifest V3 |
| Background | Service Worker |
| Sheet Reading | Google Sheets CSV export (`gviz/tq`) |
| Auth | Browser session cookies (zero setup) |
| UI | Vanilla HTML/CSS/JS, Inter font |
| Detection | DOM scraping on WhatsApp Web |
