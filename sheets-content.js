/* ─────────────────────────────────────────────
   sheets-content.js
   Runs on Google Sheets pages.
   Reads data from the open sheet (via CSV export)
   and highlights rows after results come back.
   ───────────────────────────────────────────── */

// Extract spreadsheet ID from the current URL
function getSpreadsheetId() {
  const m = window.location.href.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
  return m ? m[1] : null;
}

// Parse simple CSV (handles quoted fields)
function parseCSV(text) {
  const rows = [];
  let current = [];
  let field = '';
  let inQuote = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuote) {
      if (ch === '"') {
        if (text[i + 1] === '"') { field += '"'; i++; }
        else inQuote = false;
      } else {
        field += ch;
      }
    } else {
      if (ch === '"') { inQuote = true; }
      else if (ch === ',') { current.push(field.trim()); field = ''; }
      else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        current.push(field.trim());
        if (current.some(c => c.length > 0)) rows.push(current);
        current = [];
        field = '';
      } else {
        field += ch;
      }
    }
  }
  current.push(field.trim());
  if (current.some(c => c.length > 0)) rows.push(current);
  return rows;
}

// Get all worksheet tab NAMES from the Google Sheets DOM
function getSheetTabs() {
  const tabs = [];
  const seen = new Set();

  function addTab(name) {
    const n = (name || '').trim();
    if (n && !seen.has(n)) {
      seen.add(n);
      tabs.push({ name: n });
    }
  }

  // Strategy 1: Classic Google Sheets tab names
  document.querySelectorAll('.docs-sheet-tab-name').forEach(el => addTab(el.textContent));

  // Strategy 2: docs-sheet-tab containers
  if (tabs.length === 0) {
    document.querySelectorAll('.docs-sheet-tab').forEach(el => {
      const nameEl = el.querySelector('[class*="tab-name"]') || el;
      addTab(nameEl.textContent);
    });
  }

  // Strategy 3: Sheet button elements
  if (tabs.length === 0) {
    document.querySelectorAll('[id^="sheet-button-"]').forEach(el => addTab(el.textContent));
  }

  // Strategy 4: Material/new Sheets - role="tab" inside the tab bar at bottom
  if (tabs.length === 0) {
    const tabBar = document.querySelector('[role="tablist"]');
    if (tabBar) {
      tabBar.querySelectorAll('[role="tab"]').forEach(el => addTab(el.textContent));
    }
  }

  // Strategy 5: aria-label on tab elements
  if (tabs.length === 0) {
    document.querySelectorAll('[aria-label*="sheet"]').forEach(el => {
      const label = el.getAttribute('aria-label') || '';
      // aria-label might be like "Sheet1, sheet tab"
      const name = label.replace(/,\s*sheet\s*tab/i, '').trim();
      addTab(name);
    });
  }

  // Strategy 6: Look for any clickable tab-like elements at the bottom
  if (tabs.length === 0) {
    document.querySelectorAll('[class*="sheet-tab"], [class*="SheetTab"]').forEach(el => {
      addTab(el.textContent);
    });
  }

  // Strategy 7: Parse the page HTML source for sheet metadata
  if (tabs.length === 0) {
    try {
      const html = document.documentElement.innerHTML;
      // Google Sheets embeds sheet names in various JSON patterns
      const patterns = [
        /"title"\s*:\s*"([^"]+)"\s*,\s*"index"\s*:\s*\d+\s*,\s*"sheetType"/g,
        /\\?"title\\?"\s*:\\?\s*\\?"([^"\\]+)\\?"\s*,\s*\\?"index\\?"/g
      ];
      for (const regex of patterns) {
        let match;
        while ((match = regex.exec(html)) !== null) {
          addTab(match[1]);
        }
        if (tabs.length > 0) break;
      }
    } catch (e) {
      console.log('WA Checker: HTML parse fallback failed', e);
    }
  }

  // Last resort: return a default
  if (tabs.length === 0) {
    tabs.push({ name: 'Sheet1' });
  }

  return tabs;
}

// Listen for messages from popup / background
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {

  if (msg.type === 'GET_SHEETS') {
    // Return list of worksheet tabs
    const tabs = getSheetTabs();
    sendResponse({ tabs });
    return true;
  }

  if (msg.type === 'READ_SHEET') {
    // Fetch sheet data via CSV export (uses browser cookies -- no API key needed)
    const spreadsheetId = getSpreadsheetId();
    if (!spreadsheetId) {
      sendResponse({ error: 'Could not find spreadsheet ID in URL.' });
      return true;
    }

    // Use sheet NAME parameter (much more reliable than gid)
    const sheetName = msg.sheetName;
    let csvUrl = `https://docs.google.com/spreadsheets/d/${spreadsheetId}/gviz/tq?tqx=out:csv`;
    if (sheetName) {
      csvUrl += `&sheet=${encodeURIComponent(sheetName)}`;
    }

    fetch(csvUrl, { credentials: 'include' })
      .then(r => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.text();
      })
      .then(csvText => {
        const rows = parseCSV(csvText);
        // Skip header row (row 0), expect col 0 = name, col 1 = number
        const data = [];
        for (let i = 1; i < rows.length; i++) {
          const row = rows[i];
          if (row.length >= 2 && row[1]) {
            data.push({
              name: row[0] || '',
              number: row[1].replace(/[^0-9]/g, ''),
              sheetRow: i + 1 // 1-based row in sheet (header = row 1)
            });
          }
        }
        sendResponse({ data, spreadsheetId });
      })
      .catch(err => {
        sendResponse({ error: err.message });
      });

    return true; // keep channel open for async response
  }

  if (msg.type === 'HIGHLIGHT_ROWS') {
    // Inject visual highlights onto the Google Sheet
    highlightRows(msg.results);
    sendResponse({ ok: true });
    return true;
  }
});

// ─── Visual Highlighting ───
// Since we can't use the Sheets API, we overlay colored indicators
// on the left side of the spreadsheet for each row.
function highlightRows(results) {
  // Remove any existing overlay
  const existing = document.getElementById('wa-checker-overlay');
  if (existing) existing.remove();

  // Create overlay panel
  const panel = document.createElement('div');
  panel.id = 'wa-checker-overlay';
  panel.innerHTML = `
    <style>
      #wa-checker-overlay {
        position: fixed;
        top: 80px;
        right: 16px;
        width: 320px;
        max-height: 70vh;
        background: #1a1d27;
        border: 1px solid #30363d;
        border-radius: 12px;
        box-shadow: 0 8px 32px rgba(0,0,0,0.5);
        z-index: 999999;
        font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
        color: #e1e4e8;
        overflow: hidden;
        display: flex;
        flex-direction: column;
      }
      #wa-checker-overlay .wa-header {
        padding: 14px 16px;
        background: linear-gradient(135deg, #252830, #1a1d27);
        border-bottom: 1px solid #30363d;
        display: flex;
        justify-content: space-between;
        align-items: center;
      }
      #wa-checker-overlay .wa-header h3 {
        margin: 0;
        font-size: 13px;
        font-weight: 700;
        color: #fff;
      }
      #wa-checker-overlay .wa-close {
        background: none;
        border: none;
        color: #6e7681;
        font-size: 18px;
        cursor: pointer;
        padding: 0 4px;
      }
      #wa-checker-overlay .wa-close:hover { color: #f85149; }
      #wa-checker-overlay .wa-body {
        overflow-y: auto;
        flex: 1;
        padding: 8px 0;
        max-height: 55vh;
      }
      #wa-checker-overlay .wa-row {
        display: flex;
        align-items: center;
        padding: 6px 16px;
        gap: 10px;
        font-size: 11px;
        border-bottom: 1px solid rgba(48,54,61,0.3);
      }
      #wa-checker-overlay .wa-row:last-child { border-bottom: none; }
      #wa-checker-overlay .wa-dot {
        width: 10px;
        height: 10px;
        border-radius: 50%;
        flex-shrink: 0;
      }
      #wa-checker-overlay .wa-dot.green { background: #25D366; }
      #wa-checker-overlay .wa-dot.red { background: #f85149; }
      #wa-checker-overlay .wa-dot.yellow { background: #e3b341; }
      #wa-checker-overlay .wa-name {
        flex: 1;
        color: #c9d1d9;
        font-weight: 500;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      #wa-checker-overlay .wa-number {
        color: #6e7681;
        font-family: monospace;
        font-size: 10px;
      }
      #wa-checker-overlay .wa-status {
        font-size: 10px;
        font-weight: 600;
        padding: 2px 6px;
        border-radius: 8px;
      }
      #wa-checker-overlay .wa-status.yes { background: rgba(37,211,102,0.15); color: #25D366; }
      #wa-checker-overlay .wa-status.no { background: rgba(248,81,73,0.15); color: #f85149; }
      #wa-checker-overlay .wa-status.unknown { background: rgba(227,179,65,0.15); color: #e3b341; }
      #wa-checker-overlay .wa-summary {
        padding: 10px 16px;
        border-top: 1px solid #30363d;
        display: flex;
        gap: 12px;
        font-size: 10px;
        color: #6e7681;
      }
      #wa-checker-overlay .wa-summary span { font-weight: 600; }
      #wa-checker-overlay .wa-summary .s-green { color: #25D366; }
      #wa-checker-overlay .wa-summary .s-red { color: #f85149; }
    </style>
    <div class="wa-header">
      <h3>💬 WA Checker Results</h3>
      <button class="wa-close" title="Close">✕</button>
    </div>
    <div class="wa-body"></div>
    <div class="wa-summary"></div>
  `;

  document.body.appendChild(panel);

  // Close button
  panel.querySelector('.wa-close').onclick = () => panel.remove();

  // Populate results
  const body = panel.querySelector('.wa-body');
  let onWA = 0, notOnWA = 0, other = 0;

  results.forEach(r => {
    let dotClass = 'yellow';
    let statusClass = 'unknown';
    let statusLabel = r.status;

    if (r.status === 'ON_WHATSAPP') {
      dotClass = 'green'; statusClass = 'yes'; statusLabel = '✓ Yes'; onWA++;
    } else if (r.status === 'NOT_ON_WHATSAPP') {
      dotClass = 'red'; statusClass = 'no'; statusLabel = '✗ No'; notOnWA++;
    } else {
      other++;
    }

    const row = document.createElement('div');
    row.className = 'wa-row';
    row.innerHTML = `
      <div class="wa-dot ${dotClass}"></div>
      <div class="wa-name">${escHtml(r.name)}</div>
      <div class="wa-number">${escHtml(r.number)}</div>
      <div class="wa-status ${statusClass}">${statusLabel}</div>
    `;
    body.appendChild(row);
  });

  // Summary
  const summary = panel.querySelector('.wa-summary');
  summary.innerHTML = `
    Total: <span>${results.length}</span> &nbsp;|&nbsp;
    <span class="s-green">✓ ${onWA}</span> &nbsp;|&nbsp;
    <span class="s-red">✗ ${notOnWA}</span> &nbsp;|&nbsp;
    Other: <span>${other}</span>
  `;

  // Also try to highlight the actual rows in the sheet grid
  highlightSheetGrid(results);
}

// Try to highlight rows in the Google Sheets grid
function highlightSheetGrid(results) {
  // Google Sheets uses a canvas for rendering, but the row headers
  // are still DOM elements. We inject colored borders on the left side.
  // This is a best-effort visual indicator.

  // Find row header elements — they're in a container on the left
  const rowHeaders = document.querySelectorAll('.goog-inline-block.row-header-wrapper, [class*="row-header"]');
  
  // Create a map of sheetRow → status
  const statusMap = {};
  results.forEach(r => {
    if (r.sheetRow) statusMap[r.sheetRow] = r.status;
  });

  // Remove existing highlight markers
  document.querySelectorAll('.wa-row-marker').forEach(el => el.remove());

  // Try to find the actual row elements and add markers
  // Google Sheets DOM varies, so we use multiple strategies
  try {
    // Strategy: Find the grid container and overlay colored stripes
    const grid = document.querySelector('.grid-table-container, .native-scrollbar');
    if (!grid) return;

    // Get all visible row headers
    const allRows = grid.querySelectorAll('tr, .row-headers-wrapper div');
    // This is very sheet-version-dependent, so the overlay panel is the primary UI
  } catch (e) {
    console.log('WA Checker: Could not highlight sheet grid (non-critical)', e);
  }
}

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

console.log('WA Checker: Sheets content script loaded');
