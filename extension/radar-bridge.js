// RADAR · Auto-Fill — runs on the RADAR site only.
// The RADAR page and the extension talk through window.postMessage; this script relays both ways.
// It reads nothing from the page except messages addressed to it ({ radar: 'app' }).

// The worker injects this by tab, and a tab can move on to another site in between: that page must not get a line to
// the extension. The manifest's own list of RADAR's addresses decides.
if (!chrome.runtime.getManifest().content_scripts[0].matches.includes(location.origin + '/*'))
  throw new Error('not a RADAR page');
// Re-injected by the worker after an update: one live copy per page.
if (globalThis.__radarBridge) throw new Error('RADAR bridge already running');
globalThis.__radarBridge = true;

const VERSION = chrome.runtime.getManifest().version;
const toPage = (message) => window.postMessage({ radar: 'ext', ...message }, location.origin);

// After the extension is reloaded, updated or disabled, this copy in an already-open RADAR tab is cut off from it
// (chrome.runtime.id is gone and every call throws). It stays silent: the worker puts a live copy in the page when it
// is back, and an error from this one would contradict it. With no copy alive, RADAR says the extension did not answer.
const alive = () => !!(chrome.runtime && chrome.runtime.id);

// What RADAR shows about the extension: its version, whether it is switched on, and whether the popup's REVIEW BEFORE
// SEND holds HACK's fuse (off unless switched on). Both are read as the worker reads them.
const pong = () =>
  chrome.storage.local.get(['review', 'off'], (s) =>
    toPage({ type: 'pong', version: VERSION, review: s.review === true, on: !s.off }),
  );

window.addEventListener('message', (event) => {
  const msg = event.data;
  if (event.source !== window || !msg || msg.radar !== 'app' || !alive()) return;
  if (msg.type === 'ping') {
    pong();
    // The page is listening now: hand it a careers page you adopted before this tab existed.
    chrome.runtime.sendMessage({ type: 'pending-adopt' }, (adopt) => {
      void chrome.runtime.lastError;
      if (adopt) toPage(adopt);
    });
    return;
  }
  if (msg.type === 'arm')
    return chrome.runtime.sendMessage(
      {
        type: 'arm',
        matchId: msg.matchId,
        packet: msg.packet,
        more: msg.more,
        tailoredId: msg.tailoredId,
        error: msg.error,
      },
      () => void chrome.runtime.lastError,
    );
  if (msg.type === 'resume')
    return chrome.runtime.sendMessage(
      { type: 'resume', name: msg.name, data: msg.data },
      () => void chrome.runtime.lastError,
    );
  // ZERO-DAY's controls and Settings' TURN IT ON: plain relays to the worker.
  if (
    ['switch', 'focus', 'close', 'badge', 'schedule', 'reload', 'review-mode', 'power', 'adopt-failed'].includes(
      msg.type,
    )
  )
    return chrome.runtime.sendMessage(msg, () => void chrome.runtime.lastError);
  if (msg.type === 'launch')
    chrome.runtime.sendMessage(
      {
        type: 'launch',
        url: msg.url,
        packet: msg.packet,
        matchId: msg.matchId,
        tailoredId: msg.tailoredId,
        auto: msg.auto,
        tabId: msg.tabId,
      },
      (res) => {
        void chrome.runtime.lastError;
        toPage({ type: 'launched', matchId: msg.matchId, ok: !!(res && res.ok), error: res && res.error });
      },
    );
});

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  // A form tab needs the security code the employer emailed: RADAR's server reads it from your Gmail, using this
  // tab's own signed-in session (same origin, so its cookie goes along). Only the code comes back.
  if (msg && msg.type === 'security-code') {
    fetch('/api/apply/security-code?since=' + encodeURIComponent(msg.since || 0), { credentials: 'same-origin' })
      .then((r) => (r.ok ? r.json() : { code: null }))
      .then(
        (d) => reply({ code: (d && d.code) || null }),
        () => reply({ code: null }),
      );
    return true;
  }
  // The worker waits on this one: no reply would read as "no RADAR tab" and open another.
  if (msg && msg.type === 'adopt') {
    toPage(msg);
    reply({ ok: true });
    return;
  }
  if (
    msg &&
    (msg.type === 'filled' ||
      msg.type === 'gone' ||
      msg.type === 'applied' ||
      msg.type === 'closed' ||
      msg.type === 'questions' ||
      msg.type === 'autopilot' ||
      msg.type === 'learn' ||
      msg.type === 'landed')
  )
    toPage(msg);
});

// Switched on or off, here or in the popup: an open RADAR page shows it at once.
chrome.storage.onChanged.addListener((changed, area) => area === 'local' && changed.off && pong());
pong();
