// RADAR · Auto-Fill — service worker.
//
// One click in RADAR opens the job's form at once; the answers follow a few seconds later (the AI drafts them while
// the page loads). This worker keeps one entry per tab RADAR opened, in session storage (memory only, gone when the
// browser closes), and puts fill.js into that tab only: every page load and every form frame inside it, on any site.
// It never touches a tab RADAR did not open, except one you hand it by clicking the extension's icon (or Alt+Shift+R)
// on a careers page: RADAR then adopts that tab and fills it the same way.

const key = (tabId) => 'tab:' + tabId;
// Each RADAR tab's state (its answers, its job): in local storage, so reloading or updating the extension keeps open
// forms working (session storage is wiped then). Cleared when the browser starts, where tab ids begin again.
const TABS = chrome.storage.local;
const read = async (tabId) => (await TABS.get(key(tabId)))[key(tabId)] || null;
// The icon's panel: the ON/OFF switch and RESET. A click opens it wherever it is set; elsewhere a click fills the page.
const PANEL = 'popup.html';
const write = (tabId, value) => {
  chrome.action.setPopup({ tabId, popup: PANEL }).catch(() => {});
  return TABS.set({ [key(tabId)]: value });
};
const update = async (tabId, change) => {
  const entry = await read(tabId);
  if (entry) await write(tabId, { ...entry, ...change });
  return entry;
};
// Answers arrive in steps (your facts first, the AI's answers later): each packet adds to what the tab has.
const merge = (had, next) =>
  had
    ? {
        ...had,
        ...next,
        fields: [...had.fields.filter((f) => !next.fields.some((n) => n.name === f.name)), ...next.fields],
        resume: next.resume || had.resume,
        asked: next.asked || had.asked,
        partial: next.partial, // only the newest packet knows whether more is coming
      }
    : next;
/**
 * Sends to the RADAR tab that started this form, else to any open RADAR page HACK works on (the dashboard, Recon):
 * Chrome may discard and reload the first one under a new id, and the form's questions then waited for nobody (Clay
 * Labs, 2026-12-09).
 */
async function toRadar(formTab, entry, message) {
  try {
    return await chrome.tabs.sendMessage(entry.radarTab, message);
  } catch (err) {
    const tabs = await chrome.tabs.query({});
    const other = tabs.find(
      (t) =>
        t.id !== entry.radarTab &&
        /^https?:/.test(t.url || '') &&
        RADAR_PAGE.test(t.url) &&
        /\/(dashboard|recon)\b/.test(t.url),
    );
    if (!other) throw err;
    if (formTab != null) await update(formTab, { radarTab: other.id });
    entry.radarTab = other.id;
    return chrome.tabs.sendMessage(other.id, message);
  }
}
let turns = Promise.resolve();
const turnDone = new Map();
const tellRadar = (entry, message, formTab) =>
  toRadar(formTab, entry, { ...message, matchId: entry.matchId, tailoredId: entry.tailoredId }).catch(() => {});
const tellPage = (tabId, message) => chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => {});

/** The tabs RADAR opened for this match that are still waiting to be sent. */
async function tabsForMatch(matchId, includeDone = false) {
  const all = await TABS.get(null);
  return Object.entries(all)
    .filter(([k, v]) => k.startsWith('tab:') && v && v.matchId === matchId && (includeDone || !v.done))
    .map(([k]) => Number(k.slice(4)));
}

// Frames worth filling inside a page: application forms embedded from an ATS. The page itself is always filled.
const FORM_FRAME =
  /greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com|smartrecruiters\.com|recruitee\.com|personio\.|breezy\.hr|teamtailor\.com|bamboohr\.com|jobvite\.com|icims\.com|myworkdayjobs\.com|rippling\.com|dover\.com|applytojob\.com|workatastartup\.com|ycombinator\.com/i;

// Sites whose terms forbid automating them: RADAR opens their links but never fills them.
const NEVER = /^https:\/\/([^/]+\.)?(linkedin\.com|indeed\.[a-z.]+)\//i;

// Job boards whose page is a listing, not the form (Adzuna's /details/, Jooble): follow their Apply link in the same
// tab, so the employer's form loads in a tab RADAR already tracks. Their own search forms are never filled.
const AGGREGATOR =
  /^https:\/\/([^/]+\.)?(adzuna\.[a-z.]+|jooble\.org|arbeitnow\.com|himalayas\.app|jobicy\.com|4dayweek\.io|themuse\.com|remoteok\.com|remotive\.com|weworkremotely\.com|workingnomads\.com|hasjob\.co)\//i;
// Boards an aggregator hands jobs to whose Apply is a one-click button on your account there, not a form.
const HOSTED_BOARD =
  /(^|\.)(cutshort\.io|naukri\.com|foundit\.in|instahyre\.com|iimjobs\.com|hirist\.tech|shine\.com|timesjobs\.com)$/i;

/** The Apply link on a board's listing page (runs in the page). Adzuna renders it after the load event, so wait. */
async function boardApplyLink() {
  for (let i = 0; i < 40; i++) {
    const links = [...document.querySelectorAll('a[href]')];
    const a =
      links.find((l) => l.dataset.js === 'apply') ||
      links.find(
        (l) =>
          /^\s*apply( for this (job|position|role)| now| on (the )?(company|employer) (site|website))?\s*(\(.*\))?\s*$/i.test(
            l.textContent || '',
          ) && l.offsetParent,
      );
    if (a) return a.href;
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

/**
 * What Indeed's listing page offers (runs in the page, reads only): expired, too many requests, the link behind its
 * "Apply on company site", that button without a link, or Easy Apply. Indeed renders the button late, so wait.
 */
async function indeedApply() {
  for (let i = 0; i < 32; i++) {
    const text = (document.body && document.body.innerText.slice(0, 6000)) || '';
    if (
      /this job has expired|job is no longer available|no longer accepting applications|this job is closed/i.test(text)
    )
      return { expired: true };
    if (/too many requests/i.test(text)) return { busy: true };
    const off = [...document.querySelectorAll('a[href], button')].find(
      (b) =>
        /apply on (the )?(company|employer)('s)? (site|website)/i.test(
          (b.getAttribute('aria-label') || '') + ' ' + (b.textContent || ''),
        ) && b.offsetParent,
    );
    if (off) {
      const href = off.href || off.closest('a[href]')?.href || off.getAttribute('data-href') || '';
      return /^https:/.test(href) ? { href } : { button: true };
    }
    if (document.querySelector('#indeedApplyButton, [data-testid="indeedApplyButton"], .ia-IndeedApplyButton'))
      return { easy: true };
    await new Promise((r) => setTimeout(r, 250));
  }
  return {};
}

async function inject(tabId, frameId) {
  try {
    const [frame] = await chrome.webNavigation
      .getAllFrames({ tabId })
      .then((all) => all.filter((f) => f.frameId === frameId));
    if (frame && NEVER.test(frame.url)) {
      // ZERO-DAY would wait 8 minutes for a tab that can never report: say why at once.
      const entry = frameId === 0 ? await read(tabId) : null;
      // ↯ HACK on an Indeed job opened Indeed's page and nothing more: follow its "Apply on company site" link to the
      // employer's own form, which RADAR fills. An expired listing leaves your lists; anything else is yours, and
      // RADAR's tab says what to do instead of a page with no form. Already followed: wait for the redirect.
      if (entry && !entry.auto && !entry.fromBoard && /(^|\.)indeed\./i.test(new URL(frame.url).hostname)) {
        const [{ result: on = {} } = {}] = await chrome.scripting
          .executeScript({ target: { tabId }, func: indeedApply })
          .catch(() => []);
        if (on.expired) {
          await update(tabId, { gone: true });
          tellRadar(entry, { type: 'gone' });
          setTimeout(() => chrome.tabs.remove(tabId).catch(() => {}), 2500);
          return;
        }
        if (on.href) {
          await update(tabId, { fromBoard: true });
          await chrome.tabs.update(tabId, { url: on.href });
          return;
        }
        tellRadar(entry, {
          type: 'launched',
          ok: false,
          error: on.button
            ? 'press "Apply on company site" in the Indeed tab: RADAR fills the employer\'s form in the tab it opens'
            : on.busy
              ? 'Indeed says too many requests. Open this job again in a minute'
              : on.easy
                ? 'this job uses Indeed Easy Apply, and RADAR does not fill Indeed forms: apply there yourself'
                : 'Indeed shows no "Apply on company site" link for this job: apply there yourself',
        });
        return;
      }
      if (entry && entry.auto)
        tellRadar(entry, {
          type: 'autopilot',
          state: 'parked',
          reasons: ['LinkedIn and Indeed forms are yours to fill'],
        });
      return;
    }
    if (frameId === 0 && frame && AGGREGATOR.test(frame.url)) {
      const [{ result: href }] = await chrome.scripting.executeScript({ target: { tabId }, func: boardApplyLink });
      // A link that stays on the board is its sign-up or its own apply flow, on your account there: not RADAR's to open.
      const site = (u) => new URL(u).hostname.split('.').slice(-2).join('.');
      if (href && /^https:/.test(href) && href !== frame.url && site(href) === site(frame.url)) {
        await update(tabId, { note: `${site(href)} applies through your account there. Sign in, then use its Apply.` });
      } else if (href && /^https:/.test(href) && href !== frame.url) {
        // Where the board's link ends up is told to RADAR on arrival (see onCompleted), so next time it opens there.
        await update(tabId, { fromBoard: true });
        await chrome.tabs.update(tabId, { url: href });
      } else {
        await update(tabId, { note: 'This listing has no Apply link (the job may be gone). Close the tab.' });
      }
      return;
    }
    await chrome.scripting.executeScript({
      target: { tabId, frameIds: [frameId] },
      files: ['preflight.js', 'fill.js'],
    });
  } catch {
    // A page the browser keeps scripts out of (chrome://, the Web Store): nothing to fill there.
  }
}

// ---- On / off and reset (the toolbar popup) ----

const isOff = async () => !!(await chrome.storage.local.get('off')).off;
const OFF_ERROR = 'the RADAR extension is switched off. Turn it on in RADAR Settings, or from its icon in the toolbar';

/**
 * The icon for the power state. Off, its panel opens on every tab: the switch used to go with the last tab RADAR held,
 * and nothing could turn the extension on again (2026-12-18). On, a click fills the page.
 */
async function paintPower() {
  const off = await isOff();
  await chrome.action.setPopup({ popup: off ? PANEL : '' });
  if (off) {
    await chrome.action.setBadgeBackgroundColor({ color: '#5B6B5F' });
    await chrome.action.setBadgeText({ text: 'OFF' });
  } else if ((await chrome.action.getBadgeText({})) === 'OFF') await chrome.action.setBadgeText({ text: '' });
}
// One at a time: a worker that wakes up to a switch paints the old state and the new one, in that order.
let painting = Promise.resolve();
const showPower = () => (painting = painting.then(paintPower, paintPower));

/** A tab's own setting wins over the one above: the panel while RADAR is off or holds the tab, else none. */
const setTabIcon = async (tabId) => {
  const popup = (await isOff()) || (await read(tabId)) ? PANEL : '';
  await chrome.action.setPopup({ tabId, popup }).catch(() => {}); // the tab was closed
};
const setEveryIcon = async () => {
  await showPower();
  await Promise.all((await chrome.tabs.query({})).map((t) => setTabIcon(t.id)));
};

/** RADAR lets go of a tab: it fills nothing more there, its panel goes, and a ZERO-DAY run hears why. */
async function releaseTab(tabId, reason) {
  const entry = await read(tabId);
  if (!entry) return;
  await TABS.remove(key(tabId));
  await setTabIcon(tabId);
  chrome.tabs.sendMessage(tabId, { type: 'radar-off' }).catch(() => {}); // every frame of the tab stops
  if (entry.auto && entry.radarTab && !entry.done)
    tellRadar(entry, { type: 'autopilot', state: 'parked', reasons: [reason] });
}

async function releaseAll(reason) {
  const all = await TABS.get(null);
  for (const k of Object.keys(all)) if (k.startsWith('tab:')) await releaseTab(Number(k.slice(4)), reason);
}

chrome.webNavigation.onCompleted.addListener(async ({ tabId, frameId, url }) => {
  const entry = /^https?:/.test(url) ? await read(tabId) : null;
  if (entry && frameId === 0) setTabIcon(tabId); // Chrome drops a tab's panel on every page load
  // Logged already: the pages you open next in this tab are yours, without a panel. Off: no page is touched.
  if (!entry || entry.done || (await isOff())) return;
  // Arrived from a job board's link (the redirects in between never complete): the employer's page, for RADAR.
  if (frameId === 0 && entry.fromBoard && !AGGREGATOR.test(url) && !NEVER.test(url)) {
    // Another job board behind the first one (Adzuna India sends most jobs to Cutshort): its Apply button uses
    // your account there, so RADAR cannot fill it. Say so instead of looking for a form that is not there.
    const host = new URL(url).hostname.replace(/^www\./, '');
    const hosted = HOSTED_BOARD.test(host);
    await update(tabId, {
      fromBoard: false,
      note: hosted
        ? `${host} applies with your ${host} account: sign in once, then press its Apply. RADAR logs it.`
        : null,
    });
    if (entry.matchId && entry.radarTab) tellRadar(entry, { type: 'landed', url });
  }
  if (frameId === 0 || FORM_FRAME.test(url)) inject(tabId, frameId);
});

// A step that changes the address without loading a page (SmartRecruiters' step 2): a panel the app dropped comes back.
// fill.js runs once per page, so a tab that still has it is left alone.
chrome.webNavigation.onHistoryStateUpdated.addListener(async ({ tabId, frameId, url }) => {
  if (frameId !== 0 || !/^https:/.test(url)) return;
  const entry = await read(tabId);
  if (entry && !entry.done && !(await isOff())) inject(tabId, 0);
});

/** Open the form next to the RADAR tab and remember the tab as RADAR's (or fill the tab you adopted). */
async function openForm(msg, sender) {
  if (msg.tabId) {
    const entry = await read(msg.tabId);
    if (!entry) return { ok: false, error: 'that tab was closed' };
    await write(msg.tabId, {
      ...entry,
      matchId: msg.matchId,
      tailoredId: msg.tailoredId || null,
      radarTab: sender.tab.id,
      origin: new URL(sender.tab.url).origin,
    });
    return { ok: true };
  }
  let url;
  try {
    url = new URL(msg.url);
  } catch {
    return { ok: false, error: 'not a valid link' };
  }
  if (url.protocol !== 'https:') return { ok: false, error: 'only https forms are opened' };
  if (msg.packet && msg.packet.radar !== 1) return { ok: false, error: 'not a RADAR fill packet' };
  // ZERO-DAY opens forms in the background, so they never steal your screen.
  // Next to the RADAR tab, in its window and tab group: not in whichever window you happen to be looking at.
  const tab = await chrome.tabs.create({
    url: url.href,
    windowId: sender.tab.windowId,
    index: sender.tab.index + 1,
    openerTabId: sender.tab.id,
    active: !msg.auto,
  });
  if (sender.tab.groupId > -1) chrome.tabs.group({ groupId: sender.tab.groupId, tabIds: tab.id }).catch(() => {});
  await write(tab.id, {
    packet: msg.packet || null,
    version: msg.packet ? 1 : 0,
    error: null,
    note: null,
    more: null,
    matchId: msg.matchId,
    tailoredId: msg.tailoredId || null,
    radarTab: sender.tab.id,
    origin: new URL(sender.tab.url).origin,
    armedAt: 0,
    report: null,
    done: false,
    // ZERO-DAY: { dryRun, consents }. Absent for ↯ HACK and INFILTRATE (the 60 s fuse sends those).
    auto: msg.auto || null,
  });
  // A fast page can finish loading before the entry above existed; fill it now in that case.
  const now = await chrome.tabs.get(tab.id).catch(() => null);
  if (now && now.status === 'complete') inject(tab.id, 0);
  return { ok: true };
}

// PATCH the match to applied, 3 tries with backoff (a 502 from a deploy, a dropped connection).
async function markApplied(entry, url) {
  let error = '';
  for (const wait of [0, 1500, 4000]) {
    if (wait) await new Promise((r) => setTimeout(r, wait));
    try {
      const res = await fetch(entry.origin + '/api/vault', {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ids: [entry.matchId], status: 'applied', sourceUrl: url }),
      });
      if (res.ok) return { ok: true };
      error =
        res.status === 401 ? 'signed out of RADAR: sign in, then press ✓ I SUBMITTED IT again' : 'HTTP ' + res.status;
      if (res.status < 500) break;
    } catch (e) {
      error = String((e && e.message) || e);
    }
  }
  return { ok: false, error };
}

// A launch still opening its tab: answers that arrive meanwhile wait for it instead of finding no tab.
const launching = new Map();

// RADAR's own pages (the bridge runs only there): the only senders whose resume the extension keeps.
const RADAR_PAGE = /^(http:\/\/localhost:(3000|3100)|https:\/\/radar-jobs\.tech)\//;

// After an install, reload, update or enable, RADAR tabs that were already open still hold the old bridge, which is cut
// off from this worker: ↯ HACK would do nothing until you reloaded the page. Give them a fresh one now.
async function bridgeOpenTabs() {
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getManifest().content_scripts[0].matches });
  for (const { id: tabId } of tabs)
    chrome.scripting
      .executeScript({ target: { tabId }, func: () => !globalThis.__radarBridge })
      .then(([cut]) => cut.result && chrome.scripting.executeScript({ target: { tabId }, files: ['radar-bridge.js'] }))
      .catch(() => {});
}
// On every start of this worker, not on an event: Chrome sends none when you disable and enable RADAR in
// chrome://extensions. The startup listener is what starts the worker with the browser.
showPower();
bridgeOpenTabs();
reattachForms();
chrome.runtime.onStartup.addListener(showPower);
chrome.runtime.onStartup.addListener(async () => {
  const all = await TABS.get(null);
  await TABS.remove(Object.keys(all).filter((k) => k.startsWith('tab:')));
});

/** fill.js into the page and into every form frame in it. */
async function injectAll(tabId) {
  await inject(tabId, 0);
  for (const f of await chrome.webNavigation.getAllFrames({ tabId }).catch(() => []))
    if (f.frameId && FORM_FRAME.test(f.url)) await inject(tabId, f.frameId);
}

/** Runs in the form's page: the cut-off copy steps down and a bar offers RADAR back. A live copy is left alone. */
function showReattachBar() {
  if (window.__radarFillAlive && window.__radarFillAlive()) return;
  document.dispatchEvent(new CustomEvent('radar-takeover'));
  if (document.getElementById('radar-reattach')) document.getElementById('radar-reattach').remove();
  const bar = document.createElement('button');
  bar.id = 'radar-reattach';
  bar.type = 'button';
  bar.textContent = 'RADAR updated · click to re-attach';
  bar.style.cssText =
    'all:initial;position:fixed;z-index:2147483647;top:12px;right:12px;padding:8px 12px;background:#020703;color:#00FF41;border:1px solid #00FF41;font:12px ui-monospace,Consolas,monospace;cursor:pointer';
  bar.addEventListener('click', () => {
    try {
      chrome.runtime.sendMessage({ type: 'reattach' }, () => void chrome.runtime.lastError);
    } catch {
      location.reload(); // reloaded once more since: the page load brings RADAR back
    }
  });
  document.documentElement.append(bar);
}

// After a reload or update, every form tab RADAR was filling shows "RADAR updated": a click puts the panel back with the
// answers it had, and what you typed on the page stays. ZERO-DAY's tabs have nobody to click, so they get it at once.
// Tabs that are gone are forgotten. This also runs each time the worker wakes: a tab with a live panel is left alone.
async function reattachForms() {
  const all = await TABS.get(null);
  for (const k of Object.keys(all).filter((k) => k.startsWith('tab:'))) {
    const tabId = Number(k.slice(4));
    const tab = await chrome.tabs.get(tabId).catch(() => null);
    if (!tab) await TABS.remove(k);
    else if (all[k].done) continue;
    else if (all[k].auto) injectAll(tabId);
    else if (!NEVER.test(tab.url || '') && !AGGREGATOR.test(tab.url || ''))
      chrome.scripting.executeScript({ target: { tabId }, func: showReattachBar }).catch(() => {});
  }
}

const handlers = {
  // The "RADAR updated" bar on a form tab was clicked.
  async reattach(msg, sender) {
    if (await read(sender.tab.id)) await injectAll(sender.tab.id);
    return { ok: true };
  },
  // From a RADAR page that just loaded: the page you adopted, unless RADAR took it, or let go of it, in the meantime.
  async 'pending-adopt'(msg, sender) {
    if (!RADAR_PAGE.test(sender.url || '')) return null;
    if (/\/dashboard/.test(sender.url)) {
      // Answers you gave while no RADAR tab was open.
      const { learnLater = [] } = await chrome.storage.local.get('learnLater');
      await chrome.storage.local.remove('learnLater');
      for (const taught of learnLater) chrome.tabs.sendMessage(sender.tab.id, taught).catch(() => {});
    }
    const { pendingAdopt } = await chrome.storage.session.get('pendingAdopt');
    if (!pendingAdopt || !/\/dashboard/.test(sender.url)) return null;
    await chrome.storage.session.remove('pendingAdopt');
    const entry = await read(pendingAdopt.tabId);
    return entry && !entry.matchId && !entry.error ? pendingAdopt : null;
  },
  // From RADAR: it could not take the page you adopted. The tab's panel says why, and the icon tries again.
  async 'adopt-failed'(msg, sender) {
    const entry = RADAR_PAGE.test(sender.url || '') ? await read(msg.tabId) : null;
    if (!entry || entry.matchId) return { ok: false };
    await write(msg.tabId, { ...entry, error: String(msg.error || 'RADAR could not take this page').slice(0, 300) });
    return { ok: true };
  },
  // From RADAR: open the form now. The packet may come with it, or a moment later through `arm`.
  async launch(msg, sender) {
    if (!RADAR_PAGE.test(sender.url || '')) return { ok: false };
    const opening = isOff().then((off) => (off ? { ok: false, error: OFF_ERROR } : openForm(msg, sender)));
    launching.set(msg.matchId, opening);
    return opening.finally(() => launching.get(msg.matchId) === opening && launching.delete(msg.matchId));
  },
  // From RADAR: answers for a form that is already open (added to what it has), answers to the questions the tab
  // asked (`more`), or why there are none (`error`: before any answers it stops the tab, after them it is a note).
  async arm(msg) {
    await launching.get(msg.matchId)?.catch(() => {});
    const tabs = await tabsForMatch(msg.matchId);
    for (const tabId of tabs) {
      const entry = await read(tabId);
      const next = { ...entry, tailoredId: msg.tailoredId ?? entry.tailoredId };
      // Answers by request id: a second step's questions no longer wipe the first step's answers before they land
      // (SmartRecruiters' "Preliminary questions" waited 120 s+ for an answer that had been replaced).
      if (msg.more)
        next.more = Object.fromEntries(
          [...Object.entries(entry.more && !entry.more.id ? entry.more : {}), [String(msg.more.id), msg.more]].slice(
            -8,
          ),
        );
      else if (msg.packet) Object.assign(next, { packet: merge(entry.packet, msg.packet), version: entry.version + 1 });
      else if (msg.error && entry.packet)
        Object.assign(next, {
          note: msg.error,
          packet: { ...entry.packet, partial: false },
          version: entry.version + 1,
        });
      else if (msg.error) next.error = msg.error;
      await write(tabId, next);
    }
    return tabs.length ? { ok: true } : { ok: false, error: 'the form tab was closed' };
  },
  // From the form page: everything it needs to know about its tab. No packet and no error: still preparing.
  async packet(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry) return null;
    const { packet, version, error, note, more, done, armedAt, report, auto, matchId } = entry;
    const { review } = await chrome.storage.local.get('review');
    const taken = !!matchId; // false: a page you adopted that no RADAR tab has picked up yet
    // A batch (other HACK tabs still open) never sends by itself: each tab waits for its SEND NOW (owner, 2026-12-19).
    // The 60 s fuse is for one tab at a time.
    const all = await TABS.get(null);
    const others = Object.entries(all).filter(
      ([k, v]) => k.startsWith('tab:') && k !== 'tab:' + sender.tab.id && v && v.packet && !v.done && !v.auto,
    ).length;
    const hold = others
      ? `held: ${others} more RADAR tab${others > 1 ? 's are' : ' is'} open, so this one waits for your SEND NOW`
      : '';
    return { packet, version, error, note, more, done, armedAt, report, auto, taken, review: review === true || hold };
  },
  // From the form page: questions RADAR could not read ahead. RADAR's tab answers them (arm with `more`).
  async questions(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry) return { ok: false, error: 'not a RADAR tab' };
    try {
      await toRadar(sender.tab.id, entry, {
        type: 'questions',
        id: msg.id,
        fields: msg.fields,
        matchId: entry.matchId,
        tailoredId: entry.tailoredId,
      });
      return { ok: true };
    } catch {
      return { ok: false, error: 'the RADAR tab was closed' };
    }
  },
  // The form tab found the posting gone: RADAR says so instead of leaving you with an empty tab.
  async gone(msg, sender) {
    const entry = await read(sender.tab.id);
    if (entry) await update(sender.tab.id, { gone: true }); // closed by RADAR, not by you: no "closed" verdict
    if (entry) tellRadar(entry, { type: 'gone' });
    // A ZERO-DAY run waits for its tab's verdict: give it one before the tab goes.
    if (entry && entry.auto)
      tellRadar(entry, { type: 'autopilot', state: 'parked', reasons: ['the posting no longer exists'] });
    // Nothing to do in a dead posting's tab: close it once the panel has said why (RADAR already heard).
    setTimeout(() => chrome.tabs.remove(sender.tab.id).catch(() => {}), 2500);
    return { ok: true };
  },

  // The panel's health dot: is RADAR's server reachable, and are you signed in there?
  async health(msg, sender) {
    const entry = await read(sender.tab.id);
    const origin = (entry && entry.origin) || PROD;
    try {
      const res = await fetch(origin + '/api/settings', { credentials: 'include' });
      if (res.ok) return { ok: true };
      return {
        ok: false,
        why: res.status === 401 ? 'signed out of RADAR: sign in at ' + origin : 'RADAR answered HTTP ' + res.status,
      };
    } catch {
      return { ok: false, why: 'RADAR server not reachable' };
    }
  },
  // A tab whose page says you already applied (and is logged): closed for you.
  async 'close-tab'(msg, sender) {
    const entry = await read(sender.tab.id);
    if (entry && entry.done) chrome.tabs.remove(sender.tab.id).catch(() => {});
    return { ok: true };
  },

  // A frame filled the form: RADAR hears it, and the page's panel shows it (also a panel that loads after it).
  async filled(msg, sender) {
    const report = { frameId: sender.frameId, lines: msg.lines, labels: msg.labels };
    // Filled once is filled: a later report can be empty (it follows the questions asked) or about the next step.
    const entry = await update(sender.tab.id, { report, ...(msg.filled ? { filled: true } : {}) });
    if (!entry) return { ok: false };
    tellRadar(entry, { type: 'filled', filled: msg.filled, needs: msg.needs });
    if (sender.frameId !== 0) tellPage(sender.tab.id, { type: 'frame-report', ...report });
    return { ok: true };
  },
  // From RADAR: your resume PDF, kept on this computer (storage.local) so every form gets it, whichever RADAR
  // address you use. A new upload replaces it.
  async resume(msg, sender) {
    if (!RADAR_PAGE.test(sender.url || '') || typeof msg.data !== 'string' || !msg.data) return { ok: false };
    await chrome.storage.local.set({
      resume: { name: String(msg.name || 'Resume.pdf').slice(0, 200), data: msg.data },
    });
    return { ok: true };
  },
  // From a form tab RADAR opened that got no PDF with its answers: the resume kept here.
  async 'resume-file'(msg, sender) {
    if (!(await read(sender.tab.id))) return null;
    return (await chrome.storage.local.get('resume')).resume || null;
  },
  // From a ZERO-DAY form tab: ready (checks passed), submitting, or parked with the reasons. Relayed to RADAR.
  async autopilot(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry || !entry.auto) return { ok: false };
    tellRadar(entry, { type: 'autopilot', state: msg.state, reasons: msg.reasons || [] });
    return { ok: true };
  },
  // From a ZERO-DAY form tab, right before it presses Submit: only while the run is on (the kill switch).
  async 'may-submit'(msg, sender) {
    const entry = await read(sender.tab.id);
    const { autopilotOn } = await chrome.storage.session.get('autopilotOn');
    return { ok: !!(entry && entry.auto && !entry.auto.dryRun && autopilotOn) };
  },
  // From a ZERO-DAY form tab about to submit: show it, so you see its countdown.
  async front(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry || !entry.auto) return { ok: false };
    await chrome.tabs.update(sender.tab.id, { active: true });
    await chrome.windows.update(sender.tab.windowId, { focused: true }).catch(() => {});
    return { ok: true };
  },
  // A form tab opened behind others: a hidden tab gets no rendering, so Ashby never drew its fields (Mistral,
  // 2026-12-19). Each takes a turn in front for its first fill, one at a time, then the tab you were on comes back.
  async turn(msg, sender) {
    const [was] = await chrome.tabs.query({ active: true, windowId: sender.tab.windowId });
    const go = turns.then(() => chrome.tabs.update(sender.tab.id, { active: true }).catch(() => {}));
    turns = go.then(
      () =>
        new Promise((done) => {
          turnDone.set(sender.tab.id, () => {
            if (was && was.id !== sender.tab.id) chrome.tabs.update(was.id, { active: true }).catch(() => {});
            done();
          });
          setTimeout(() => turnDone.get(sender.tab.id)?.(), 20_000);
        }),
    );
    await go;
    return { ok: true };
  },
  async 'turn-done'(msg, sender) {
    const done = turnDone.get(sender.tab.id);
    turnDone.delete(sender.tab.id);
    if (done) done();
    return { ok: true };
  },
  // From a form tab: an answer you typed in the panel, for RADAR to remember (relayed to the RADAR tab, which saves it).
  async learn(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry || !msg.question || !msg.answer) return { ok: false };
    const taught = {
      type: 'learn',
      matchId: entry.matchId,
      tailoredId: entry.tailoredId,
      question: String(msg.question).slice(0, 600),
      answer: String(msg.answer).slice(0, 2000),
      // The field's kind and choices, for the answer bank (only a kind it knows, at most 200 short choices).
      ...(['text', 'email', 'tel', 'url', 'textarea', 'select', 'multiselect'].includes(msg.fieldType)
        ? { fieldType: msg.fieldType }
        : {}),
      ...(Array.isArray(msg.options) ? { options: msg.options.slice(0, 200).map((o) => String(o).slice(0, 500)) } : {}),
    };
    // Into this tab's own answers too: after a reload of the page the form is filled from them, and a taught answer
    // that lived only on the server came back empty (City on CERN, 2026-12-21).
    if (entry.packet) {
      const same = (f) => f.label.trim().toLowerCase() === taught.question.trim().toLowerCase();
      const field = { name: 'taught:' + taught.question.slice(0, 60), label: taught.question, type: 'text' };
      const fields = entry.packet.fields.some(same)
        ? entry.packet.fields.map((f) => (same(f) ? { ...f, value: taught.answer } : f))
        : [...entry.packet.fields, { ...field, value: taught.answer }];
      await write(sender.tab.id, { ...entry, packet: { ...entry.packet, fields } });
    }
    try {
      await toRadar(sender.tab.id, entry, taught);
    } catch {
      // No RADAR tab is open to save it: kept until one is (pending-adopt).
      const { learnLater = [] } = await chrome.storage.local.get('learnLater');
      await chrome.storage.local.set({ learnLater: [...learnLater, taught].slice(-200) });
      return { ok: true, later: true };
    }
    return { ok: true };
  },
  // From RADAR: START (on) or PAUSE / KILL SWITCH (off). Off stops every Submit at once.
  async switch(msg) {
    await chrome.storage.session.set({ autopilotOn: !!msg.on });
    return { ok: true };
  },
  // From RADAR: bring a job's tab to the front (JUMP TO TAB), or close it (done, or skipped).
  async focus(msg, sender) {
    const [held] = await tabsForMatch(msg.matchId, true);
    // RADAR forgets its tabs when the browser or the extension restarts (an update too), and a closed tab is gone:
    // then find the form by its address, or open it again next to RADAR, so the button always lands on the form.
    const url = /^https:\/\//.test(msg.url || '') ? msg.url : null;
    const tabId = held ?? (url ? (await chrome.tabs.query({})).find((t) => t.url === url)?.id : undefined);
    if (tabId === undefined) {
      if (!url) return { ok: false, error: 'that tab was closed' };
      const tab = await chrome.tabs.create({
        url,
        windowId: sender.tab.windowId,
        index: sender.tab.index + 1,
        openerTabId: sender.tab.id,
      });
      if (sender.tab.groupId > -1) chrome.tabs.group({ groupId: sender.tab.groupId, tabIds: tab.id }).catch(() => {});
      return { ok: true, reopened: true };
    }
    const tab = await chrome.tabs.update(tabId, { active: true });
    await chrome.windows.update(tab.windowId, { focused: true });
    return { ok: true };
  },
  async close(msg) {
    for (const tabId of await tabsForMatch(msg.matchId, true)) {
      await TABS.remove(key(tabId)); // closed by RADAR, not by you: no "closed" verdict
      await chrome.tabs.remove(tabId).catch(() => {});
    }
    return { ok: true };
  },
  // From a form tab's panel (✕, or CLOSE RADAR ON THIS TAB after logging): RADAR lets go of that tab.
  async release(msg, sender) {
    await releaseTab(sender.tab.id, 'you closed RADAR on that tab');
    return { ok: true };
  },
  // From RADAR: how many jobs need you, on the extension's icon (OFF stays there while it is off).
  async badge(msg) {
    if (await isOff()) return { ok: true };
    await chrome.action.setBadgeBackgroundColor({ color: '#FACC15' });
    await chrome.action.setBadgeText({ text: msg.count ? String(msg.count) : '' });
    return { ok: true };
  },
  // From RADAR: the daily ZERO-DAY alarm (your local time), or none.
  async schedule(msg, sender) {
    await chrome.alarms.clear('autopilot');
    if (!msg.enabled || !RADAR_PAGE.test(sender.url || '')) return { ok: true };
    const [h, m] = String(msg.time || '10:00')
      .split(':')
      .map(Number);
    const at = new Date();
    at.setHours(h, m, 0, 0);
    if (at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);
    chrome.alarms.create('autopilot', { when: at.getTime(), periodInMinutes: 24 * 60 });
    await chrome.storage.local.set({ autopilotUrl: new URL('/zero-day?autostart=1', sender.url).href });
    return { ok: true };
  },
  // You pressed the employer's Submit: remembered across the confirmation page load.
  // The form is about to be sent: what it holds rides along, so C2 · OPS can show it once the employer confirms.
  async armed(msg, sender) {
    const sent = Array.isArray(msg.sent) ? { sent: msg.sent.slice(0, 80) } : {};
    return { ok: !!(await update(sender.tab.id, { armedAt: Date.now(), ...sent })) };
  },
  // A form asks for the code the employer emailed: the RADAR tab reads it from your Gmail (its own session).
  async 'security-code'(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry) return { code: null };
    return chrome.tabs
      .sendMessage(entry.radarTab, { type: 'security-code', since: Number(msg.since) || 0 })
      .catch(() => ({ code: null }));
  },
  // The employer confirmed, or you pressed "I submitted it": RADAR logs the application once.
  async submitted(msg, sender) {
    const entry = await read(sender.tab.id);
    if (!entry || entry.done) return { ok: !!entry, already: !!entry };
    await write(sender.tab.id, { ...entry, done: true });
    tellRadar(entry, { type: 'applied', confirmation: msg.confirmation || null, sent: entry.sent || null });
    // Saved on the server too, so it reaches C2 · OPS even with no RADAR tab open to pass it on (batch 03: submitted
    // jobs stayed "new"). The answer goes back to the panel, which shows a failure.
    if (entry.matchId && entry.origin) {
      const saved = await markApplied(entry, sender.tab.url);
      if (!saved.ok) {
        await write(sender.tab.id, { ...entry, done: false });
        return { ok: false, error: saved.error };
      }
    }
    if (sender.frameId !== 0) tellPage(sender.tab.id, { type: 'frame-report', done: true });
    return { ok: true };
  },
  // The panel (top frame) answered a question that lives in an embedded form: every frame of the tab tries it.
  async 'teach-frames'(msg, sender) {
    chrome.tabs.sendMessage(sender.tab.id, { type: 'teach', question: msg.question, value: msg.value }).catch(() => {});
    return { ok: true };
  },
  // From a RADAR tab: REVIEW BEFORE SEND on or off, the popup's switch (every fuse starts held while it is on).
  async 'review-mode'(msg, sender) {
    // radar-jobs.tech too: without it the live site's switch did nothing.
    if (
      !RADAR_PAGE.test(sender.tab?.url || '') &&
      !/^https:\/\/radar-[a-z0-9-]+\.vercel\.app\//.test(sender.tab?.url || '') &&
      !/^http:\/\/localhost[:/]/.test(sender.tab?.url || '')
    )
      return { ok: false };
    await chrome.storage.local.set({ review: !!msg.on });
    return { ok: true, review: !!msg.on };
  },
  // From RADAR Settings: switch the extension back on. Only on, and only from RADAR's own pages.
  async power(msg, sender) {
    if (!RADAR_PAGE.test(sender.url || '') || msg.on !== true) return { ok: false };
    await popupHandlers.power({ on: true });
    return { ok: true };
  },
  // From a RADAR tab: load the extension's files again (picks up an update of an unpacked install).
  async reload() {
    setTimeout(() => chrome.runtime.reload(), 100);
    return { ok: true };
  },
};

// Your plan and the form fills left today (GET /api/usage). The server counts and refuses; this only shows it.
// null when RADAR has no plans switched on, you are signed out, or the server is not reachable.
async function planLeft() {
  try {
    const res = await fetch(PROD + '/api/usage', { credentials: 'include', signal: AbortSignal.timeout(4000) });
    const d = res.ok ? await res.json() : null;
    return d && d.available ? { plan: d.plan, fills: d.left ? d.left.fill : null } : null;
  } catch {
    return null;
  }
}

// From the toolbar popup.
const popupHandlers = {
  async state() {
    const all = await TABS.get(null);
    const { resume, off, review } = await chrome.storage.local.get(['resume', 'off', 'review']);
    return {
      on: !off,
      review: review === true,
      tabs: Object.entries(all).filter(([k, v]) => k.startsWith('tab:') && v && !v.done).length,
      resume: resume ? resume.name : null,
      version: chrome.runtime.getManifest().version,
      plan: await planLeft(),
    };
  },
  // REVIEW BEFORE SEND: HACK's fuse starts held, so a form leaves only after someone read it and pressed SEND NOW.
  async review(msg) {
    await chrome.storage.local.set({ review: !!msg.on });
    return popupHandlers.state();
  },
  async power(msg) {
    if (msg.on) {
      await chrome.storage.local.remove('off');
    } else {
      await chrome.storage.local.set({ off: true });
      await chrome.storage.session.set({ autopilotOn: false }); // no tab may press Submit
      await releaseAll('the RADAR extension was switched off');
    }
    await setEveryIcon();
    return popupHandlers.state();
  },
  // Stuck tabs, a ZERO-DAY switch left on, an adopt that never finished: all cleared, and RADAR is on again.
  // Your resume and the daily ZERO-DAY time stay (forms need the one, RADAR's ZERO-DAY page set the other).
  async reset() {
    await releaseAll('the RADAR extension was reset');
    await chrome.storage.session.clear();
    await chrome.storage.local.remove('off');
    await chrome.action.setBadgeText({ text: '' });
    await setEveryIcon();
    launching.clear();
    return popupHandlers.state();
  },
  async fill(msg) {
    const tab = await chrome.tabs.get(msg.tabId).catch(() => null);
    if (tab) await adopt(tab);
    return { ok: !!tab };
  },
};

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  // The popup is a page of this extension (no tab); everything else comes from a tab RADAR knows.
  const fromPopup =
    !sender.tab &&
    sender.id === chrome.runtime.id &&
    (sender.url || '').startsWith(chrome.runtime.getURL('popup.html'));
  const handler = msg && (fromPopup ? popupHandlers[msg.type] : sender.tab && handlers[msg.type]);
  if (!handler) return false;
  handler(msg, sender).then(reply, (err) => reply({ ok: false, error: String((err && err.message) || err) }));
  return true; // the reply is async
});

// The daily alarm opens (or brings back) the /autopilot tab; the page starts the run itself.
chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name !== 'autopilot' || (await isOff())) return;
  const { autopilotUrl } = await chrome.storage.local.get('autopilotUrl');
  if (!autopilotUrl) return;
  const [open] = await chrome.tabs.query({ url: autopilotUrl.split('?')[0] + '*' });
  if (open) await chrome.tabs.update(open.id, { active: true, url: autopilotUrl });
  else await chrome.tabs.create({ url: autopilotUrl, pinned: true });
});

// A tab RADAR opened that you close: you sent it, did not like the job, or had applied before. RADAR logs it as
// applied when the form was filled, else dismisses it, and never opens it again (owner, 2026-12-19).
// A tab RADAR could not fill (no answers came, they failed, e.g. Indeed's "too many requests", or none fitted the form)
// says nothing about the job, and neither does an unfilled tab in a window closed at once: those are left as they were.
// A filled tab is logged however it closed.
chrome.tabs.onRemoved.addListener(async (tabId, removeInfo) => {
  const entry = await read(tabId);
  await TABS.remove(key(tabId));
  if (!entry || entry.done || entry.gone || entry.auto || !entry.matchId) return;
  const filled = entry.filled ? 1 : 0;
  if (!entry.packet || (!filled && (removeInfo?.isWindowClosing || entry.error || entry.report))) return;
  // The same job is still open in another tab (an Apply that opened a new one): the last one you close speaks for all.
  const others = await tabsForMatch(entry.matchId);
  if (others.length) {
    if (filled) for (const other of others) await update(other, { filled: true });
    return;
  }
  tellRadar(entry, { type: 'closed', filled });
});

// An Apply button that opens the employer's form in a new tab: that tab is RADAR's too, with the same answers.
chrome.webNavigation.onCreatedNavigationTarget.addListener(async ({ sourceTabId, tabId }) => {
  const entry = await read(sourceTabId);
  if (entry && !entry.done) await write(tabId, { ...entry, report: null, filled: false, armedAt: 0 });
});

// ---- Adopt: the icon on any careers page ----

const PROD = 'https://radar-jobs.tech';
const flash = (tabId, text, color) => {
  chrome.action.setBadgeBackgroundColor({ color, tabId });
  chrome.action.setBadgeText({ text, tabId });
  // Null, not '': an empty text of its own would hide OFF and the ZERO-DAY count on this tab.
  // A tab's colour cannot be dropped the same way, so it takes the one every tab has.
  setTimeout(async () => {
    const everywhere = await chrome.action.getBadgeBackgroundColor({});
    chrome.action.setBadgeBackgroundColor({ color: everywhere, tabId }).catch(() => {});
    chrome.action.setBadgeText({ text: null, tabId }).catch(() => {});
  }, 4000);
};

/** What RADAR needs to know about the page: read in the page, nothing else is taken. */
function readPage() {
  const meta = (p) => (document.querySelector(`meta[property="${p}"]`) || {}).content || '';
  const h1 = document.querySelector('h1');
  return {
    url: location.href,
    title: document.title || '',
    heading: (h1 && h1.innerText.trim().slice(0, 300)) || '',
    siteName: meta('og:site_name').slice(0, 150),
    text: (document.body ? document.body.innerText : '').replace(/[ \t]+/g, ' ').slice(0, 15000),
  };
}

async function adopt(tab) {
  // Off: Alt+Shift+R opens the panel, where the switch is (a click on the icon opens it by itself).
  if (await isOff()) return chrome.action.openPopup().catch(() => {});
  if (!tab || !/^https:/.test(tab.url || '')) return flash(tab && tab.id, 'https', '#FF5555');
  if (NEVER.test(tab.url)) return flash(tab.id, 'NO', '#FF5555'); // their terms forbid automation
  const held = await read(tab.id);
  if (held && (held.packet || held.done || held.auto)) return flash(tab.id, 'ON', '#00FF41'); // already RADAR's
  if (held) await releaseTab(tab.id, 'you started it again'); // it never got its answers: start over
  let page;
  try {
    [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: readPage });
  } catch {
    return flash(tab.id, 'ERR', '#FF5555');
  }
  // The tab is RADAR's from here: fill.js shows PREPARING until the answers come.
  await write(tab.id, {
    packet: null,
    version: 0,
    error: null,
    note: null,
    more: null,
    matchId: null,
    tailoredId: null,
    radarTab: null,
    armedAt: 0,
    report: null,
    done: false,
    auto: null,
  });
  injectAll(tab.id);
  flash(tab.id, '↯', '#22D3EE');

  // A RADAR dashboard tab does the work (it holds your session): an open one, else one opened in the background.
  const matches = chrome.runtime.getManifest().content_scripts[0].matches;
  const message = { type: 'adopt', tabId: tab.id, page };
  // Kept as well as sent: a dashboard that is still loading has nobody listening, and asks for it once it is up.
  await chrome.storage.session.set({ pendingAdopt: message });
  for (const radar of await chrome.tabs.query({ url: matches }))
    if (
      /\/dashboard/.test(radar.url || '') &&
      (await chrome.tabs.sendMessage(radar.id, message).then(
        () => true,
        () => false,
      ))
    )
      return;
  await chrome.tabs.create({ url: PROD + '/dashboard', active: false, index: tab.index + 1 });
}

chrome.action.onClicked.addListener(adopt);
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command === 'adopt') adopt(tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0]);
});
