// Runs inside web.whatsapp.com pages. Detects state and reports back.
(async () => {
  const { wait = 6000 } = await chrome.storage.local.get('wait');

  // Wait for the page to settle
  await new Promise(r => setTimeout(r, wait));

  let status = 'UNKNOWN';
  const bodyText = document.body.innerText || '';

  // Common error patterns when number isn't on WhatsApp
  const invalidPatterns = [
    'Phone number shared via url is invalid',
    'phone number shared via url is invalid',
    "isn't on WhatsApp",
    'is not on WhatsApp',
    'invalid'
  ];
  // Login wall (means we're not authed)
  const loginPatterns = ['Use WhatsApp on your computer', 'To use WhatsApp on your computer', 'scan the QR'];

  // If chat box is present → number IS on WhatsApp
  const chatBox = document.querySelector('[data-tab="10"], [contenteditable="true"][data-tab], footer [contenteditable="true"]');

  if (loginPatterns.some(p => bodyText.includes(p))) {
    status = 'NOT_LOGGED_IN';
  } else if (invalidPatterns.some(p => bodyText.toLowerCase().includes(p.toLowerCase()))) {
    status = 'NOT_ON_WHATSAPP';
  } else if (chatBox) {
    status = 'ON_WHATSAPP';
  } else {
    // Give it one more chance — sometimes the chat box loads slowly
    await new Promise(r => setTimeout(r, 3000));
    const chatBox2 = document.querySelector('[data-tab="10"], [contenteditable="true"][data-tab], footer [contenteditable="true"]');
    const bodyText2 = document.body.innerText || '';
    if (chatBox2) status = 'ON_WHATSAPP';
    else if (invalidPatterns.some(p => bodyText2.toLowerCase().includes(p.toLowerCase()))) status = 'NOT_ON_WHATSAPP';
    else status = 'UNKNOWN';
  }

  chrome.runtime.sendMessage({ type: 'WA_RESULT', status });
})();