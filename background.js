/* ─────────────────────────────────────────────
   background.js — WhatsApp Number Checker (v2)
   Processes queue, no API needed
   ───────────────────────────────────────────── */

let processingTabId = null;

// ─── Message Listener ───
chrome.runtime.onMessage.addListener(async (msg, sender) => {
  if (msg.type === 'START') {
    await chrome.storage.local.set({ highlightSent: false });
    processNext();

  } else if (msg.type === 'STOP') {
    if (processingTabId) {
      try { await chrome.tabs.remove(processingTabId); } catch (e) {}
      processingTabId = null;
    }

  } else if (msg.type === 'WA_RESULT') {
    // Result from content script on web.whatsapp.com
    const { results = [], queue = [], currentIndex = 0, running, delay } =
      await chrome.storage.local.get(['results', 'queue', 'currentIndex', 'running', 'delay']);

    const item = queue[currentIndex];
    if (item) {
      results.push({
        name: item.name,
        number: item.number,
        status: msg.status,
        sheetRow: item.sheetRow
      });
      await chrome.storage.local.set({ results, currentIndex: currentIndex + 1 });
    }

    // Close the WhatsApp tab
    if (processingTabId) {
      try { await chrome.tabs.remove(processingTabId); } catch (e) {}
      processingTabId = null;
    }

    // Continue to next
    if (running) {
      const jitter = (delay || 7000) + Math.floor(Math.random() * 3000);
      setTimeout(processNext, jitter);
    }
  }
});

// ─── Process Next Number ───
async function processNext() {
  const { queue = [], currentIndex = 0, running, wait } =
    await chrome.storage.local.get(['queue', 'currentIndex', 'running', 'wait']);

  if (!running) return;

  if (currentIndex >= queue.length) {
    await chrome.storage.local.set({ running: false });

    // Auto-send results to the Google Sheet tab
    try {
      const { results = [], sheetsTabId } = await chrome.storage.local.get(['results', 'sheetsTabId']);
      if (sheetsTabId && results.length) {
        await chrome.tabs.sendMessage(sheetsTabId, { type: 'HIGHLIGHT_ROWS', results });
      }
    } catch (e) {
      console.log('Could not send highlights to sheet tab:', e);
    }
    return;
  }

  const item = queue[currentIndex];
  const url = `https://web.whatsapp.com/send?phone=${encodeURIComponent(item.number)}`;
  const tab = await chrome.tabs.create({ url, active: false });
  processingTabId = tab.id;

  // Failsafe: if content script doesn't reply within wait+10s, mark TIMEOUT and move on
  setTimeout(async () => {
    if (processingTabId === tab.id) {
      const { results = [], queue: q = [], currentIndex: ci = 0 } =
        await chrome.storage.local.get(['results', 'queue', 'currentIndex']);

      const it = q[ci];
      if (it && (results.length === 0 || results[results.length - 1].number !== it.number)) {
        results.push({
          name: it.name,
          number: it.number,
          status: 'TIMEOUT',
          sheetRow: it.sheetRow
        });
        await chrome.storage.local.set({ results, currentIndex: ci + 1 });
      }

      try { await chrome.tabs.remove(tab.id); } catch (e) {}
      processingTabId = null;

      const { running: r, delay: d } = await chrome.storage.local.get(['running', 'delay']);
      if (r) setTimeout(processNext, d || 7000);
    }
  }, (wait || 6000) + 10000);
}