/* ─────────────────────────────────────────────
   popup.js — WhatsApp Number Checker (v2)
   No API needed — reads from open Google Sheet tab
   ───────────────────────────────────────────── */

const $ = id => document.getElementById(id);

// ─── Helpers ───
function badgeFor(status) {
  if (!status) return '<span class="badge badge-pending">pending</span>';
  switch (status) {
    case 'ON_WHATSAPP': return '<span class="badge badge-yes">✓ WhatsApp</span>';
    case 'NOT_ON_WHATSAPP': return '<span class="badge badge-no">✗ Not Found</span>';
    case 'NOT_LOGGED_IN': return '<span class="badge badge-unknown">⚠ Login</span>';
    case 'CHECKING': return '<span class="badge badge-checking">⏳ Checking</span>';
    default: return `<span class="badge badge-unknown">? ${status}</span>`;
  }
}

function escHtml(str) {
  const div = document.createElement('div');
  div.textContent = str || '';
  return div.innerHTML;
}

function renderPreview(queue, results) {
  const container = $('preview');
  $('totalCount').textContent = queue.length;

  if (!queue.length) {
    container.innerHTML = `
      <div class="preview-empty">
        <div class="emoji">📋</div>
        Open a Google Sheet and click "Read" to load numbers
      </div>`;
    return;
  }

  const resultMap = {};
  (results || []).forEach(r => { resultMap[r.number] = r.status; });

  let html = `<table>
    <thead><tr><th>#</th><th>Name</th><th>Number</th><th>Status</th></tr></thead>
    <tbody>`;
  queue.forEach((item, i) => {
    const st = resultMap[item.number] || '';
    html += `<tr>
      <td>${i + 1}</td>
      <td>${escHtml(item.name)}</td>
      <td>${escHtml(item.number)}</td>
      <td>${badgeFor(st)}</td>
    </tr>`;
  });
  html += '</tbody></table>';
  container.innerHTML = html;
}

function showError(msg) {
  const el = $('errorText');
  el.textContent = msg;
  el.style.display = msg ? 'block' : 'none';
}

// ─── Find the Google Sheets tab ───
async function findSheetsTab() {
  const tabs = await chrome.tabs.query({ url: 'https://docs.google.com/spreadsheets/*' });
  if (tabs.length === 0) return null;
  return tabs[0]; // use the first open Google Sheet
}

// ─── Ensure content script is injected ───
async function injectSheetsScript(tabId) {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ['sheets-content.js']
    });
    // Give it a moment to initialize
    await new Promise(r => setTimeout(r, 500));
  } catch (e) {
    console.log('Injection note:', e.message);
  }
}

// ─── Try sending message to sheets tab, inject if needed ───
async function sendToSheetsTab(tabId, message) {
  try {
    const resp = await chrome.tabs.sendMessage(tabId, message);
    return resp;
  } catch (e) {
    // Content script not loaded — inject it first
    console.log('Content script not found, injecting...');
    await injectSheetsScript(tabId);
    // Retry
    const resp = await chrome.tabs.sendMessage(tabId, message);
    return resp;
  }
}

// ─── Read Sheet (Step 1: fetch worksheet tabs) ───
let currentSheetsTabId = null;

$('readSheetBtn').addEventListener('click', async () => {
  showError('');
  const btn = $('readSheetBtn');
  btn.textContent = 'Connecting...';
  btn.disabled = true;

  try {
    const sheetsTab = await findSheetsTab();
    if (!sheetsTab) {
      showError('No Google Sheet tab found! Open a Google Sheet in another tab first.');
      btn.textContent = 'Read Open Google Sheet';
      btn.disabled = false;
      return;
    }

    currentSheetsTabId = sheetsTab.id;

    // Fetch list of worksheet tabs from the sheet
    const response = await sendToSheetsTab(sheetsTab.id, { type: 'GET_SHEETS' });
    const tabs = response?.tabs || [];

    // Populate dropdown
    const dropdown = $('sheetDropdown');
    dropdown.innerHTML = '';

    if (tabs.length > 0) {
      tabs.forEach((t, i) => {
        const opt = document.createElement('option');
        opt.value = t.name;  // use sheet name as value
        opt.textContent = t.name || `Sheet ${i + 1}`;
        dropdown.appendChild(opt);
      });
    } else {
      // Fallback if we couldn't read tabs
      const opt = document.createElement('option');
      opt.value = 'Sheet1';
      opt.textContent = 'Sheet1 (default)';
      dropdown.appendChild(opt);
    }

    // Show the selector
    $('sheetSelector').style.display = 'block';
    btn.textContent = 'Read Open Google Sheet';
    btn.disabled = false;

  } catch (err) {
    console.error('Read sheet error:', err);
    showError('Could not connect to sheet. Make sure you have a Google Sheet open and try again.');
    btn.textContent = 'Read Open Google Sheet';
    btn.disabled = false;
  }
});

// ─── Load from selected worksheet (Step 2) ───
$('loadSheetBtn').addEventListener('click', async () => {
  showError('');
  const btn = $('loadSheetBtn');
  btn.textContent = 'Loading...';
  btn.disabled = true;

  const selectedSheetName = $('sheetDropdown').value;

  try {
    const tabId = currentSheetsTabId || (await findSheetsTab())?.id;
    if (!tabId) {
      showError('Google Sheet tab not found. Try clicking "Read Open Google Sheet" again.');
      btn.textContent = 'Load';
      btn.disabled = false;
      return;
    }

    const response = await sendToSheetsTab(tabId, { type: 'READ_SHEET', sheetName: selectedSheetName });

    if (!response || response.error) {
      showError('Error: ' + (response?.error || 'No response. Try refreshing the Google Sheet page.'));
      btn.textContent = 'Load';
      btn.disabled = false;
      return;
    }

    const queue = response.data || [];
    if (!queue.length) {
      showError('No data found in this worksheet. Make sure column A = Name, column B = Phone Number (row 1 = header).');
      btn.textContent = 'Load';
      btn.disabled = false;
      return;
    }

    // Store queue + sheet tab id
    await chrome.storage.local.set({
      queue,
      results: [],
      running: false,
      currentIndex: 0,
      sheetsTabId: tabId
    });

    renderPreview(queue, []);
    btn.textContent = 'Load';
    btn.disabled = false;
    $('readSheetBtn').textContent = `Done - ${queue.length} numbers loaded`;

  } catch (err) {
    console.error('Load sheet error:', err);
    showError('Could not load data. Try refreshing the Google Sheet and clicking Read again.');
    btn.textContent = 'Load';
    btn.disabled = false;
  }
});

// ─── Start ───
$('startBtn').addEventListener('click', async () => {
  const { queue = [] } = await chrome.storage.local.get('queue');
  if (!queue.length) {
    alert('Load numbers from a Google Sheet first!');
    return;
  }

  await chrome.storage.local.set({
    results: [],
    running: true,
    currentIndex: 0,
    delay: parseInt($('delay').value) * 1000,
    wait: parseInt($('wait').value) * 1000
  });

  chrome.runtime.sendMessage({ type: 'START' });
});

// ─── Stop ───
$('stopBtn').addEventListener('click', async () => {
  await chrome.storage.local.set({ running: false });
  chrome.runtime.sendMessage({ type: 'STOP' });
});

// ─── Reset ───
$('resetBtn').addEventListener('click', async () => {
  if (!confirm('Clear all data and results?')) return;
  await chrome.storage.local.set({
    queue: [], results: [], running: false, currentIndex: 0, sheetsTabId: null
  });
  $('readSheetBtn').textContent = 'Read Open Google Sheet';
  $('sheetSelector').style.display = 'none';
  $('sheetDropdown').innerHTML = '';
  currentSheetsTabId = null;
  showError('');
  renderPreview([], []);
});

// ─── Download CSV ───
$('downloadBtn').addEventListener('click', async () => {
  const { results = [] } = await chrome.storage.local.get('results');
  if (!results.length) { alert('No results yet.'); return; }
  const csv = 'name,number,status\n' +
    results.map(r =>
      `"${(r.name || '').replace(/"/g, '""')}","${r.number}","${r.status}"`
    ).join('\n');
  const url = 'data:text/csv;charset=utf-8,' + encodeURIComponent(csv);
  chrome.downloads.download({ url, filename: 'wa-results.csv', saveAs: true });
});

// ─── Show in Sheet (send results overlay to sheet tab) ───
$('showInSheetBtn').addEventListener('click', async () => {
  const { results = [], sheetsTabId } = await chrome.storage.local.get(['results', 'sheetsTabId']);
  if (!results.length) { alert('No results yet. Run the checker first.'); return; }

  try {
    // Find the sheets tab
    let tabId = sheetsTabId;
    if (!tabId) {
      const tab = await findSheetsTab();
      if (!tab) { alert('No Google Sheet tab found!'); return; }
      tabId = tab.id;
    }

    await sendToSheetsTab(tabId, { type: 'HIGHLIGHT_ROWS', results });
    // Focus the sheet tab so user can see the overlay
    await chrome.tabs.update(tabId, { active: true });
  } catch (err) {
    console.error('Show in sheet error:', err);
    alert('Could not show results in sheet. Make sure the Google Sheet tab is still open.');
  }
});

// ─── Refresh Status ───
async function refreshStatus() {
  const { queue = [], results = [], running = false, currentIndex = 0 } =
    await chrome.storage.local.get(['queue', 'results', 'running', 'currentIndex']);

  const total = queue.length;
  const done = results.length;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  const statusEl = $('statusText');
  if (running) {
    statusEl.textContent = '▶ Running';
    statusEl.className = 'status-value status-running';
  } else {
    statusEl.textContent = done >= total && total > 0 ? '✓ Complete' : '⏸ Idle';
    statusEl.className = 'status-value status-idle';
  }

  $('progressText').textContent = `${done} / ${total}`;
  $('progressFill').style.width = `${pct}%`;

  if (running && currentIndex < total) {
    const cur = queue[currentIndex];
    $('currentText').textContent = `${cur.name} (${cur.number})`;
  } else {
    $('currentText').textContent = done >= total && total > 0 ? 'All done! 🎉' : '—';
  }

  renderPreview(queue, results);

  // Auto-show results in sheet when complete
  if (!running && done >= total && total > 0 && done > 0) {
    // Check if we already sent the highlight
    const { highlightSent } = await chrome.storage.local.get('highlightSent');
    if (!highlightSent) {
      await chrome.storage.local.set({ highlightSent: true });
      // Auto-send results to the sheet tab
      try {
        const { sheetsTabId } = await chrome.storage.local.get('sheetsTabId');
        if (sheetsTabId) {
          await chrome.tabs.sendMessage(sheetsTabId, { type: 'HIGHLIGHT_ROWS', results });
        }
      } catch (e) { /* sheet tab might be closed */ }
    }
  }
}

// ─── Init ───
(async () => {
  const { queue = [], results = [] } = await chrome.storage.local.get(['queue', 'results']);
  if (queue.length) {
    $('readSheetBtn').textContent = `✓ ${queue.length} numbers loaded`;
  }
  renderPreview(queue, results);
})();

setInterval(refreshStatus, 1000);
refreshStatus();