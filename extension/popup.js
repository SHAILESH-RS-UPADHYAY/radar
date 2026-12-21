// RADAR · Auto-Fill — the toolbar popup: switch RADAR on or off, fill the page you are on, or reset.
// Every action is the worker's (background.js popupHandlers); this page only shows the state it returns.

const $ = (id) => document.getElementById(id);
const send = (msg) => chrome.runtime.sendMessage(msg);
let pageTab = null; // the tab you opened the popup on, when it is a page RADAR can fill

function paint(s) {
  $('panel').className = 'panel ' + (s.on ? 'on' : 'off');
  $('state').textContent = s.on ? 'RADAR IS ON' : 'RADAR IS OFF';
  $('power').setAttribute('aria-checked', String(s.on));
  $('hint').textContent = s.on
    ? 'It fills the forms RADAR opens and any page you hand it.'
    : 'It opens no form and touches no page until you switch it on.';
  $('review').setAttribute('aria-checked', String(s.review));
  $('review-row').classList.toggle('row-off', !s.review);
  $('review-hint').textContent = s.review
    ? 'HACK fills the form, then waits for your SEND NOW. Nothing leaves unread.'
    : 'HACK sends by itself 60 s after every check passes, unless you hold it.';
  $('fill').disabled = !s.on || !pageTab;
  $('ver').textContent = 'v' + s.version;
  const lines = [
    `Form tabs open: ${s.tabs}`,
    s.resume ? `Resume: ${s.resume}` : 'Resume: none here yet. Open RADAR Settings once.',
    ...(s.plan
      ? [`Plan: ${s.plan.plan.toUpperCase()} · fills left today: ${s.plan.fills == null ? 'no limit' : s.plan.fills}`]
      : []),
  ];
  $('status').replaceChildren(
    ...lines.map((text) => Object.assign(document.createElement('div'), { textContent: text, title: text })),
  );
}

$('power').addEventListener('click', async () => {
  const on = $('power').getAttribute('aria-checked') !== 'true';
  paint(await send({ type: 'power', on }));
  $('msg').textContent = on ? 'On. RADAR fills forms again.' : 'Off. Every RADAR tab was let go.';
});

$('review').addEventListener('click', async () => {
  const on = $('review').getAttribute('aria-checked') !== 'true';
  paint(await send({ type: 'review', on }));
  $('msg').textContent = on
    ? 'Review on: every HACK waits for your SEND NOW.'
    : 'Review off: the fuse sends by itself.';
});

$('fill').addEventListener('click', async () => {
  if (!pageTab) return;
  await send({ type: 'fill', tabId: pageTab.id });
  window.close();
});

// Two clicks, so a stray one never resets anything.
let armed = 0;
$('reset').addEventListener('click', async () => {
  if (!armed) {
    $('reset').textContent = 'CLICK AGAIN TO RESET';
    $('reset').classList.add('armed');
    armed = setTimeout(() => {
      armed = 0;
      $('reset').textContent = 'RESET';
      $('reset').classList.remove('armed');
    }, 4000);
    return;
  }
  clearTimeout(armed);
  armed = 0;
  $('reset').textContent = 'RESET';
  $('reset').classList.remove('armed');
  paint(await send({ type: 'reset' }));
  $('msg').textContent = 'Reset done. RADAR is on and holds no tab.';
});

(async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  pageTab = tab && /^https:/.test(tab.url || '') ? tab : null;
  paint(await send({ type: 'state' }));
})();
