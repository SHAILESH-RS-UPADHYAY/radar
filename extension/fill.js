// RADAR · Auto-Fill — fills an application form in a tab RADAR opened (the worker injects it into no other tab).
//
//   1. answers    your profile facts and PDF arrive about a second after the tab opens; the AI's written answers
//                 follow (drafted, then humanized) and fill in as they come.
//   2. the form   on the page, in a frame (Greenhouse embedded in a company site), or appearing later (an Apply
//                 button, a modal); multi-step forms step by step. It presses only what opens the form (Apply, and on
//                 Workday its "how do you want to apply" choice and Save and Continue between steps).
//   3. questions  anything RADAR could not read ahead (Ashby keeps its form behind a robots-disallowed /api/; company
//                 sites) is read here, in your browser, answered by RADAR the same way, and filled: text, dropdowns,
//                 search-and-pick boxes, Yes/No buttons, radios, checkboxes. It never overwrites an answer.
//   4. submit     marked, never pressed; never a CAPTCHA. When the employer confirms the application (or you press
//                 "I submitted it"), RADAR logs it in C2 · OPS.

(() => {
  // One live copy per page. A copy left from before an extension reload or update is cut off (its chrome.runtime has
  // no id): the new one tells it to step down and takes over.
  const alive = () => {
    try {
      return !!chrome.runtime.id;
    } catch {
      return false;
    }
  };
  if (window.__radarFill && window.__radarFillAlive && window.__radarFillAlive()) return;
  // Always said: a reloaded extension runs in a new script world, where the old copy's __radarFill cannot be seen. Two
  // panels stood on one form that way (2026-12-19). A live copy ignores it.
  document.dispatchEvent(new CustomEvent('radar-takeover'));
  if (document.getElementById('radar-reattach')) document.getElementById('radar-reattach').remove();
  window.__radarFill = true;
  window.__radarFillAlive = alive;

  const TOP = window === window.top;
  // ZERO-DAY's settings for this tab ({ dryRun, consents }), or null: then the 60 s fuse sends the form, or you do.
  let AUTO = null;
  // Switched off (the panel's ✕, the extension's OFF switch, or RESET): every wait below stops where it is, for good,
  // so nothing more is typed, clicked or sent, and the panel goes away.
  let OFF = false;
  const offHooks = [];
  const shutDown = () => {
    if (OFF) return;
    OFF = true;
    window.__radarFill = false; // handed to RADAR again, this same page gets a fresh copy
    for (const hook of offHooks)
      try {
        hook();
      } catch {
        // a page that already removed it: nothing to undo
      }
  };
  chrome.runtime.onMessage.addListener((msg) => msg && msg.type === 'radar-off' && shutDown());
  document.addEventListener('radar-takeover', () => {
    if (!alive()) shutDown();
  });
  const sleep = (ms) => new Promise((resolve) => setTimeout(() => OFF || resolve(), ms));
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  // A reply that has not come in 20 s counts as none: a worker that hangs holds a reply up to 5 minutes, and a form
  // froze on one before its fuse lit (DistantJob, 2026-12-09).
  const ask = (msg) =>
    new Promise((resolve) => {
      if (OFF) return; // switched off: never answers, so whatever waited on it stops
      const late = setTimeout(() => resolve(null), 20_000);
      try {
        chrome.runtime.sendMessage(msg, (res) => {
          void chrome.runtime.lastError;
          clearTimeout(late);
          resolve(res || null);
        });
      } catch {
        resolve(null); // the extension was reloaded: this page's script is orphaned
        orphaned();
      }
    });
  // Cut off by a reload or update and nothing took over yet: say so in a bar, a click reloads the page (RADAR keeps the
  // tab's answers and fills it again).
  let orphanBar = null;
  // Answers RADAR remembers from another form, close but not sure (0.78 to 0.90): NEEDS YOU offers each for one tap.
  const suggestions = new Map();
  function orphaned() {
    if (orphanBar || window !== window.top || !document.body) return;
    orphanBar = document.createElement('button');
    orphanBar.textContent = 'RADAR updated · click to re-attach';
    orphanBar.style.cssText =
      'all:initial;position:fixed;z-index:2147483647;top:12px;right:12px;padding:8px 12px;background:#020703;color:#00FF41;border:1px solid #00FF41;font:12px ui-monospace,Consolas,monospace;cursor:pointer';
    orphanBar.addEventListener('click', () => location.reload());
    document.body.append(orphanBar);
  }
  offHooks.push(() => orphanBar && orphanBar.remove());
  const norm = (s) =>
    String(s || '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
  const visible = (el) => !!(el && (el.offsetWidth || el.offsetHeight || el.getClientRects().length));
  const WORKDAY = /\.myworkday(jobs|site)\.com$/.test(location.hostname);
  const byAuto = (id) => deepAll(document, `[data-automation-id="${id}"]`).find(visible) || null;

  // Fills one at a time: answers arriving while a pass runs wait for it, so two never type into the page at once.
  let queue = Promise.resolve();
  const exclusive = (job) => (queue = queue.then(job, job));

  // =====================================================================================================
  // Reading the form: every question as one object (its label, kind, options, controls)
  // =====================================================================================================

  const FIELD = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=search]), textarea, select';
  /** Controls a question can be answered with: fields, and Yes/No style toggle buttons (Ashby). */
  const CONTROL = FIELD + ', button[aria-pressed], button[aria-haspopup="listbox"]';
  const isShown = (el) => el.type === 'file' || visible(el);

  // Forms built from web components (SmartRecruiters) keep their inputs inside shadow roots: search those too.
  function deepAll(root, selector) {
    const out = [...root.querySelectorAll(selector)];
    // Never RADAR's own panel: its NEEDS YOU boxes were read as questions and sent to RADAR (Ramp's Ashby form).
    for (const host of root.querySelectorAll('*'))
      if (host.shadowRoot && !host.hasAttribute('data-radar-hud')) out.push(...deepAll(host.shadowRoot, selector));
    return out;
  }
  /** The name a web component gives its inner input (<spl-input label="First name">). */
  const hostLabel = (el) => {
    const host = el.getRootNode().host;
    return (host && (host.getAttribute('label') || host.getAttribute('aria-label'))) || '';
  };

  // Where the application form is, so a newsletter or search box elsewhere on the page is never filled: the <form>
  // with the upload, the long answers and the most fields; the whole page when the form is not a <form> (Workday).
  let scope = document;
  function formRoot() {
    let best = null;
    let top = 2;
    for (const form of document.querySelectorAll('form')) {
      const n =
        deepAll(form, CONTROL).filter(isShown).length +
        (form.querySelector('input[type=file]') ? 10 : 0) +
        (form.querySelector('textarea') ? 3 : 0);
      if (n > top) [best, top] = [form, n];
    }
    return best || document;
  }

  // Standard fields have many spellings across forms; one key for each.
  const KEYS = [
    ['first_name', /^(legal |preferred )?first name|^given name/],
    ['last_name', /^(legal )?(last|family) name|^surname/],
    ['full_name', /^(full |your )?name$|^full name|^legal name/],
    ['email', /\be ?mail\b/],
    ['phone', /\bphone\b|\bmobile\b/],
    ['linkedin', /linkedin/],
    ['github', /github/],
    ['portfolio', /portfolio|personal (site|website)|^website/],
    ['location', /^(current )?location\b|^city\b|^address$|where are you (currently )?(based|located)/],
    ['company', /^current (company|employer)|^company$|^organi[sz]ation/],
    ['country', /^country( of residence| territory)?\b/],
  ];
  const keyOf = (label) => {
    const l = norm(label);
    // A long question or one about someone else ("referred by… their email") is not your standard field.
    if (l.split(' ').length > 7 || /\brefer|recruiter|manager|reference|emergency\b/.test(l)) return null;
    for (const [k, re] of KEYS) if (re.test(l)) return k;
    return null;
  };

  // A label lives in the same document (or shadow root) as its input.
  const labelOf = (id, near = document) =>
    id && (near.getRootNode ? near.getRootNode() : document).querySelector('label[for="' + CSS.escape(id) + '"]');

  /** The title of the smallest block around a control that holds no other question (Ashby, most custom forms). */
  function blockHead(el, own) {
    const mine = new Set(own);
    const inOwnLabel = (h) => own.some((c) => (c.closest('label') || c).contains(h));
    let node = (el.closest('label') || el).parentElement;
    for (let i = 0; node && node !== document.body && i < 6; node = node.parentElement, i++) {
      if ([...node.querySelectorAll(CONTROL)].some((c) => !mine.has(c) && isShown(c))) return null;
      const head = [
        ...node.querySelectorAll('label, legend, [class*="title" i], [class*="label" i], [class*="question" i]'),
      ].find(
        (h) => !mine.has(h) && !h.contains(el) && !inOwnLabel(h) && !h.querySelector(CONTROL) && h.textContent.trim(),
      );
      if (head) return head;
    }
    return null;
  }

  /** The element that names a control: <label for>, aria-labelledby, Lever's card title, a wrapping label, its block. */
  function labelFor(el) {
    const forIt = labelOf(el.id, el);
    // Workable's file label holds only an icon's fallback text; its name is in aria-labelledby.
    if (forIt && textOf(forIt).trim()) return forIt;
    const by = el.getAttribute('aria-labelledby');
    const named =
      by &&
      by
        .split(/\s+/)
        .map((id) => document.getElementById(id))
        .find((n) => n && textOf(n).trim());
    if (named) return named;
    // Lever writes the question once per card (.application-label); the input's own label may hold helper text.
    const card = el.closest('.application-question');
    const head = card && card.querySelector('.application-label');
    if (head) return head;
    return el.closest('label') || blockHead(el, [el]);
  }
  // A label's words without its icons: an <svg> may carry fallback text ("SVGs not supported by this browser.").
  const textOf = (n) =>
    n.nodeType === 3 ? n.nodeValue : n.nodeName.toLowerCase() === 'svg' ? '' : [...n.childNodes].map(textOf).join('');
  const labelText = (el) => {
    const l = labelFor(el);
    return (
      (l && textOf(l).trim()) ||
      el.getAttribute('aria-label') ||
      hostLabel(el) ||
      el.getAttribute('placeholder') ||
      ''
    ).trim();
  };

  /** The question a radio/checkbox group asks (each box's own label is just an option). */
  function groupHead(el, own) {
    const box = el.closest('fieldset, [role=radiogroup], [role=group], .application-question');
    // Workable names its YES/NO group only through aria-labelledby ("Do you consider relocation to Montenegro?"):
    // without it the question had no label and was never asked or owed (Libertex, 2026-12-09).
    const named = box && box.getAttribute('aria-labelledby');
    const byId =
      named && (el.getRootNode().getElementById?.(named.split(' ')[0]) || document.getElementById(named.split(' ')[0]));
    if (byId && byId.textContent.trim()) return byId;
    for (const sel of ['legend', '.application-label', '[class*="question-title"]', ':scope > label', '.text']) {
      const head = box && box.querySelector(sel);
      if (head && head.textContent.trim()) return head;
    }
    return blockHead(el, own);
  }

  // A choice group is its fieldset when there is one: Ashby names each checkbox by its option ("Yes", "No"), so the
  // name alone would join every "Yes" on the form into one question.
  const groupOf = (el) => {
    const box = el.closest('fieldset, [role=radiogroup], [role=group]');
    const inBox = box ? [...box.querySelectorAll(`input[type=${el.type}]`)] : [];
    if (inBox.length > 1) return inBox;
    return el.name ? [...document.getElementsByName(el.name)].filter((b) => b.type === el.type) : [el];
  };
  const choiceText = (box) =>
    (
      (box.closest('label, [role="radio"], [role="checkbox"]') || labelOf(box.id) || {}).textContent ||
      box.value ||
      ''
    ).trim();
  const PLACEHOLDER = /^(select|choose|please|pick|--|—)/i;
  const selectAnswered = (el) =>
    !!el.value && !PLACEHOLDER.test(((el.selectedOptions && el.selectedOptions[0]) || {}).textContent?.trim() || '');
  // A search-and-pick box shows its choice beside the input (React Select: .select__control > .select__single-value).
  const COMBO_CHOICE = '[class*="single-value"], [class*="singleValue"], [class*="multi-value"], [class*="multiValue"]';
  const comboBox = (input) =>
    input.closest('[class*="control"]') || input.closest('[class*="value-container"]') || input.parentElement;
  const comboHasValue = (input) => {
    const box = comboBox(input);
    return !!(box && box.querySelector(COMBO_CHOICE));
  };
  /** The choice a search-and-pick box shows, as text ("Chandigarh, India"). */
  const comboChoice = (input) => {
    const box = comboBox(input);
    const texts = box ? [...box.querySelectorAll(COMBO_CHOICE)].map((e) => e.textContent.trim()).filter(Boolean) : [];
    return [...new Set(texts)].join(', ');
  };

  /** The nearest ancestor that matches, through shadow roots too. */
  const inside = (el, selector) => {
    for (let n = el; n; n = n.parentElement || n.getRootNode().host) if (n.matches && n.matches(selector)) return n;
    return null;
  };
  // Not questions (SmartRecruiters): the search box inside an open dropdown, and the page's own experience and
  // education entry forms, which RADAR fills as whole entries. The country-code list's search box read as a new
  // question made each open list look like a new step, and the pass that followed opened the list again (2026-12-21).
  const NOT_ASKED = 'spl-dropdown-search, oc-experience-edit-form, oc-education-edit-form';

  /** Every question in the form, in order. */
  function questions() {
    const out = [];
    const seen = new Set();
    for (const el of deepAll(scope, CONTROL)) {
      if (seen.has(el) || inside(el, NOT_ASKED)) continue;
      let q;
      if (el.matches('button[aria-haspopup="listbox"]')) {
        if (!visible(el)) continue;
        q = { kind: 'listbox', el, els: [el] };
      } else if (el.tagName === 'BUTTON') {
        const els = [...el.parentElement.querySelectorAll('button[aria-pressed]')];
        q = { kind: 'buttons', el, els, hidden: [...el.parentElement.querySelectorAll('input')] };
        q.options = els.map((b) => b.textContent.trim());
      } else if (el.type === 'radio' || el.type === 'checkbox') {
        const els = groupOf(el);
        els.forEach((b) => seen.add(b));
        // Workable hides the input inside a visible role="radio" box with its label beside it (MediaRadar, 2026-12-09).
        if (
          !els.some(
            (b) => visible(b) || visible(b.closest('label, [role="radio"], [role="checkbox"]') || labelOf(b.id)),
          )
        )
          continue; // behind buttons
        const kind = el.type === 'radio' ? 'radio' : els.length > 1 ? 'checkboxes' : 'checkbox';
        q = { kind, el, els, options: els.map(choiceText) };
      } else if (!isShown(el)) continue;
      else if (el.type === 'file') q = { kind: 'file', el, els: [el] };
      else if (el.tagName === 'SELECT') {
        q = { kind: 'select', el, els: [el] };
        q.options = [...el.options].map((o) => o.textContent.trim()).filter((t) => t && !PLACEHOLDER.test(t));
      } else if (
        el.getAttribute('role') === 'combobox' ||
        el.getAttribute('aria-autocomplete') === 'list' ||
        // Lever's "Current location" keeps only a place picked from its list (XM, 2026-12-10): typed text is cleared.
        el.classList.contains('location-input') ||
        /autocomplete/i.test((el.getRootNode().host || {}).tagName || '') ||
        el.closest('[data-automation-id="multiSelectContainer"]')
      )
        q = { kind: 'combo', el, els: [el] };
      else q = { kind: el.tagName === 'TEXTAREA' ? 'textarea' : 'text', el, els: [el] };
      [...q.els, ...(q.hidden || [])].forEach((e) => seen.add(e));
      const head = ['buttons', 'radio', 'checkboxes'].includes(q.kind) ? groupHead(el, q.els) : labelFor(el);
      const text =
        (head && head.textContent) ||
        el.getAttribute('aria-label') ||
        hostLabel(el) ||
        el.getAttribute('placeholder') ||
        '';
      q.label = text.replace(/[*✱]/g, '').replace(/\s+/g, ' ').trim();
      q.required =
        [...q.els, ...(q.hidden || [])].some((e) => e.required || e.getAttribute('aria-required') === 'true') ||
        /\*\s*$/.test(text.trim()) ||
        /\(required\)\s*$/i.test(text.trim()) ||
        // Nielsen marks the block, not the input (18+, legal authorisation, sponsorship, OCI were left out silently).
        !!el.closest('[aria-required="true"], [data-required="true"], .required, [class*="is-required" i]') ||
        (!!head && /required/i.test(String(head.className))) ||
        // Ashby marks the block's title, not a lone checkbox's own label ("Privacy Notice*" → "Acknowledge").
        !!el.closest('[class*="fieldEntry"]')?.querySelector(':scope > label[class*="required" i]');
      // A disabled field (End date while "Current role" is ticked) cannot be answered, so it is never owed.
      if (q.els.every((e) => e.disabled || e.getAttribute('aria-disabled') === 'true')) q.required = false;
      out.push(q);
    }
    return out;
  }

  // The choice a question holds now, as text ("No", "Yes, I am a U.S. person").
  function chosenText(q) {
    if (q.kind === 'buttons')
      return (q.els.find((b) => b.getAttribute('aria-pressed') === 'true') || {}).textContent || '';
    if (q.kind === 'radio') {
      const on = q.els.find((b) => b.checked);
      return on ? choiceText(on) : '';
    }
    if (q.kind === 'select') return (q.el.selectedOptions[0] || {}).textContent || '';
    if (q.kind === 'listbox') return deepText(q.el) || '';
    return q.el.value || '';
  }
  // A requirement you answered No to (Apex: U.S. person for export control; Foodics: 3+ years; Parallel: French):
  // the form would only be turned down, so it never sends by itself.
  const MUST_HAVE =
    /\bU\.?S\.? person|export control|security clearance|citizenship (is )?required|fluen(t|cy)|native (speaker|level)|minimum of \d|at least [3-9]\+? years|\b[3-9]\+ years/i;
  const notEligible = () => {
    const qs = questions();
    // A form written in Japanese, Chinese or Korean (Tailor, 2026-12-09: "not looking to change jobs", English
    // "beginner"): RADAR cannot answer it truthfully, so it never sends by itself.
    const cjk = qs.filter((q) => /[\u3040-\u30ff\u4e00-\u9fff\uac00-\ud7af]/.test(q.label)).length;
    if (qs.length && cjk * 3 >= qs.length) return { label: 'the form is in Japanese, Chinese or Korean' };
    return qs.find((q) => MUST_HAVE.test(q.label) && /^\s*no\b/i.test(chosenText(q)));
  };

  function answered(q) {
    switch (q.kind) {
      case 'buttons':
        return q.els.some((b) => b.getAttribute('aria-pressed') === 'true');
      case 'radio':
      case 'checkboxes':
      case 'checkbox':
        return q.els.some((b) => b.checked);
      case 'file': {
        if (q.el.files && q.el.files.length) return true;
        // Ashby/Greenhouse clear the input after uploading and show the file's name with Replace/Remove instead.
        const block = q.el.closest('[class*="fieldEntry"], .field, fieldset, [class*="upload"]') || q.el.parentElement;
        return (
          !!block &&
          /\.(pdf|docx?|rtf|txt)\b/i.test(block.textContent || '') &&
          /replace|remove|delete/i.test(block.textContent || '')
        );
      }
      case 'select':
        return selectAnswered(q.el);
      case 'combo':
        return comboHasValue(q.el) || (!!q.el.value.trim() && !radarPreflight.isPanelText(q.el.value));
      case 'listbox': {
        // The words as drawn: SmartRecruiters slots "+91" into its dial-code button, which holds no text of its own,
        // so it read as unanswered and every pass opened its list again.
        const said = deepText(q.el).trim();
        return !PLACEHOLDER.test(said) && !!said;
      }
      default:
        // RADAR's own panel words in a field are a leak, not an answer: the field still needs one.
        // A restored answer longer than the box allows is not an answer: the form refuses it (Luxasia, 2026-12-09).
        // So is one filled to the limit that stops mid-sentence: it was cut off.
        if (q.el.maxLength > 0 && q.el.value.length > q.el.maxLength) return false;
        // A link box holding words is not answered: the form refuses it ("Company careers page" in a Loom URL box,
        // Secfix 2026-12-10), so it stays owed and the fuse waits.
        if (q.el.type === 'url' && q.el.value.trim() && !/^https?:\/\/\S+\.\S+/i.test(q.el.value.trim())) return false;
        if (q.el.maxLength > 40 && q.el.value.length >= q.el.maxLength - 3 && !/[.!?)]\s*$/.test(q.el.value))
          return false;
        return !!q.el.value.trim() && !radarPreflight.isPanelText(q.el.value);
    }
  }

  const questionOf = (el) => questions().find((q) => q.els.includes(el) || (q.hidden || []).includes(el));

  // "Please avoid AI-generated responses" (PriceLabs), on the form or in the JD: facts and choices are still filled, the
  // written answers are yours. They are owed, required or not, so the form waits for them.
  let noAi = '';
  const isWritten = (q) =>
    q.kind === 'textarea' ||
    (q.kind === 'text' &&
      /^\W*(why|how|describe|tell us|explain|share|what (makes|excites|interests|specifically))\b/i.test(q.label));
  const owed = (q) => q.required || (!!noAi && isWritten(q));
  function readNoAi(packet, hud) {
    if (noAi) return;
    noAi =
      (packet && packet.noAi) || radarPreflight.noAiRule([...questions().map((q) => q.label), pageText()].join('\n'));
    if (noAi && hud)
      hud.log(
        'YOU',
        `this form asks for no AI help ("${noAi.slice(0, 80)}"): its written answers are yours, under NEEDS YOU`,
        'you',
      );
  }

  /** "If yes, please provide details" under a question whose answer is not Yes (Horace Mann, Ivanti): stays empty. */
  function followUpOff(q) {
    const want = radarPreflight.followUp(q.label);
    if (!want) return false;
    const qs = questions();
    const at = qs.findIndex((x) => x.el === q.el);
    const said = (x) =>
      x.kind === 'checkbox'
        ? x.el.checked
          ? 'yes'
          : 'no'
        : ((x.kind === 'combo' && comboChoice(x.el)) || chosenText(x)).trim();
    const parent = qs
      .slice(0, Math.max(at, 0))
      .reverse()
      .find(
        (x) =>
          !radarPreflight.followUp(x.label) &&
          (!['text', 'textarea', 'file'].includes(x.kind) || /^(yes|no)\b/i.test(said(x))),
      );
    return !!parent && !said(parent).toLowerCase().startsWith(want);
  }

  function byNameOrId(name) {
    const el = document.getElementById(name);
    if (el && scope.contains(el)) {
      if (el.matches(FIELD)) return el;
      const inner = el.querySelector(FIELD);
      if (inner) return inner;
    }
    return [...document.getElementsByName(name)].find((e) => scope.contains(e)) || null;
  }

  function byLabel(label) {
    const want = norm(label);
    const key = keyOf(label);
    let fallback = null;
    for (const el of deepAll(scope, FIELD)) {
      if (!isShown(el)) continue;
      const have = norm(labelText(el));
      if (!have) continue;
      if (have === want || (want.length > 12 && (have.startsWith(want) || want.startsWith(have)))) return el;
      if (!fallback && key && keyOf(have) === key) fallback = el;
    }
    return fallback;
  }

  const visibleFields = (root = scope) => deepAll(root, FIELD).filter(isShown);
  // A form that asks only for a note (YC Work at a Startup: "a short note to the founders").
  const NOTE_BOX = /why|interest|excit|motivat|cover|message|founder|note/;

  // An application form, not a search box or a newsletter signup: a file upload, two of the form's own field names,
  // three standard fields (name, email, phone…), or the one note box a short form asks for.
  function hasForm(packet) {
    if (accountWall()) return false;
    if (WORKDAY && byAuto('pageFooterNextButton')) return true; // inside the application, on any of its steps
    if (deepAll(document, 'input[type=file]').length) return true;
    if (packet.fields.filter((f) => byNameOrId(f.name)).length >= 2) return true;
    const fields = visibleFields(document);
    if (fields.filter((el) => keyOf(labelText(el))).length >= 3) return true;
    return fields.some((el) => el.tagName === 'TEXTAREA' && NOTE_BOX.test(norm(labelText(el))));
  }

  /** A sign-in or create-account page (Workday asks for one per employer). Passwords are yours: RADAR waits here. */
  const accountWall = () =>
    deepAll(document, 'input[type=password]').some(visible) && visibleFields(document).length <= 6;

  /** The posting is gone: an error page, or the ATS sent the link back to its board with ?error=true. */
  function postingGone(onPage) {
    if (/[?&]error=true\b/.test(location.search)) return true;
    // SmartRecruiters writes "Sorry, this job has expired" in a web component: the heading sits in a shadow root and
    // its words are slotted in, so a plain search of the page never read it and the tab kept WAITING (Nielsen).
    const heads = [
      ...(onPage ? [] : [document.title]),
      ...deepAll(document, 'h1, h2, h3, [role=alert]')
        .slice(0, 12)
        .map((h) => optionText(h)),
    ];
    return heads.some((t) =>
      /page not found|^\s*404\b|(job|position|posting|vacancy) (is |has )?(not found|no longer|closed|expired|been (filled|closed|removed))|(this|the) job has expired|no longer (available|accepting|listed|open)|doesn.t exist|couldn.t find this|sorry, this job/i.test(
        t || '',
      ),
    );
  }

  /**
   * Workday's way in: Apply opens a choice. A saved application carries your answers, your resume fills the experience
   * pages by itself, and typing it all by hand is the last resort. Resolves once a choice was pressed or there was none.
   */
  async function enterWorkday(packet, hud) {
    let applied = false;
    for (let i = 0; i < 24; i++) {
      if (accountWall() || hasForm(packet) || /\/apply\//.test(location.pathname)) return;
      const choice = ['useMyLastApplication', 'autofillWithResume', 'applyManually'].map(byAuto).find(Boolean);
      if (choice) {
        hud.log('SYS', `Workday: ${choice.textContent.trim()}`, 'dim');
        return pressSafely(choice);
      }
      const apply = !applied && byAuto('adventureButton');
      if (apply) {
        pressSafely(apply);
        applied = true;
      }
      await sleep(500);
    }
  }

  // Workday's steps, pressed for you only when this step has nothing left empty and showed no error. "Submit" (the same
  // button on the Review step) never matches, and each step is pressed once: if it comes back, it is yours.
  const workdayPressed = new Set();
  function workdayNext() {
    const next = byAuto('pageFooterNextButton');
    if (!next || next.disabled || !/^(save and continue|continue|next)$/i.test(next.textContent.trim())) return false;
    if (byAuto('errorBanner') || stillEmpty().length) return false;
    const step = (byAuto('progressBarActiveStep') || document.querySelector('h2') || {}).textContent || location.href;
    if (workdayPressed.has(step)) return false;
    workdayPressed.add(step);
    pressSafely(next);
    return true;
  }

  // A job page whose form opens only behind its own button ("Apply for this job", "I'm interested", Workable's
  // APPLICATION tab). Opening it is not applying; "Apply with LinkedIn / Indeed" is never pressed.
  const OPENER =
    /^(apply( now| here| for this (job|position|role))?|i['’]?m interested|easy apply|start (my |your )?application|application)$/i;
  function openForm() {
    const button = deepAll(document, 'button, a, [role="button"], [role="tab"]').find(
      (b) => visible(b) && !b.closest('form') && OPENER.test((b.textContent || '').replace(/\s+/g, ' ').trim()),
    );
    if (!button) return false;
    pressSafely(button);
    return true;
  }

  /** Wait for the form (by default 10 minutes: you may open it with the page's own Apply button). */
  async function formAppears(packet, stop = () => false, seconds = 600) {
    for (let i = 0; i < seconds; i++) {
      if (stop()) return false;
      if (hasForm(packet)) return true;
      await sleep(1000);
    }
    return false;
  }

  const SUBMIT = /submit|apply|send/i;
  // The form's own Submit: after its last field (an "Apply" button above the form only opened it).
  function submitButton() {
    const text = (b) => (b.textContent || b.value || '').trim();
    const fields = visibleFields();
    const last = fields[fields.length - 1];
    // SmartRecruiters' steps end in a <spl-button>Next</spl-button>, not a <button>. "Apply with Indeed / LinkedIn"
    // signs you in elsewhere: never a submit.
    const SR = /(^|\.)smartrecruiters\.com$/.test(location.hostname);
    const all = deepAll(scope, 'button, input[type=submit]' + (SR ? ', spl-button' : '')).filter(
      (b) =>
        visible(b) &&
        !/\bwith (indeed|linkedin|google|seek)\b/i.test(text(b)) &&
        (SUBMIT.test(text(b)) || (SR && /^next$/i.test(text(b)))),
    );
    const after = last ? all.filter((b) => last.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) : all;
    const pool = after.length ? after : all;
    const pick =
      pool.find((b) => /submit application|^submit$/i.test(text(b))) ||
      pool.find((b) => b.type === 'submit') ||
      (SR && pool.find((b) => /^next$/i.test(text(b)))) ||
      null;
    // An <spl-button> host ignores a click: its own <button> inside takes it (M3USA stayed on step 1, 2026-12-09).
    return pick?.shadowRoot?.querySelector('button') || pick;
  }

  /** A step's own Next (SmartRecruiters' page 1): it opens the next page and sends nothing. */
  function stepNext() {
    const b = submitButton();
    const host = b && b.getRootNode().host;
    return b && /^next$/i.test(((host || b).textContent || '').trim()) ? b : null;
  }

  function fileInput() {
    return (
      scope.querySelector(
        'input[type=file]#resume, input[type=file][name="resume"], input[type=file][id*="resume" i], input[type=file][name*="resume" i], input[type=file][aria-label*="resume" i]',
      ) ||
      deepAll(scope, 'input[type=file]').find((i) => /resume|\bcv\b/i.test(labelText(i))) ||
      // Never a photo / avatar / cover-letter box: a resume there is worse than none.
      deepAll(scope, 'input[type=file]').find(
        (i) => !/photo|avatar|picture|image|cover/i.test(labelText(i) + ' ' + i.accept),
      )
    );
  }

  // =====================================================================================================
  // Writing (React-controlled inputs need the native setter, then the events React listens to)
  // =====================================================================================================

  // Every box RADAR wrote in on this page: a written answer that is not here, and that you did not type, is a draft
  // the site restored.
  const radarWrote = new WeakSet();
  const wroteValue = new WeakMap();
  const linkPutBack = new WeakSet();
  function setValue(el, value) {
    radarWrote.add(el);
    wroteValue.set(el, String(value));
    let proto = el;
    let desc;
    while ((proto = Object.getPrototypeOf(proto)) && !(desc = Object.getOwnPropertyDescriptor(proto, 'value')));
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }

  // While you type or click in the page, RADAR writes without taking the cursor from you.
  let userAt = 0;
  for (const type of ['keydown', 'pointerdown'])
    document.addEventListener(type, (e) => e.isTrusted && (userAt = Date.now()), true);
  const userBusy = () => Date.now() - userAt < 3000;

  async function typeInto(el, text) {
    if (!userBusy()) el.focus({ preventScroll: true });
    if (!still && text.length > 24) {
      const step = Math.max(3, Math.ceil(text.length / 16));
      for (let i = step; i < text.length; i += step) {
        setValue(el, text.slice(0, i));
        await sleep(10);
      }
    }
    setValue(el, text);
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  // Composed, as a person's click is: SmartRecruiters' city list hears a click outside the option's shadow root, so the
  // click never reached it and the list stayed open (Indegene, 2026-12-19).
  const clickLike = (el) => {
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click'])
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, composed: true, view: window }));
  };

  // A Yes/No button can be a submit button of the form (Ashby's are): its click must never submit the application.
  function pressSafely(button) {
    const block = (e) => {
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    window.addEventListener('submit', block, true);
    try {
      button.click();
    } finally {
      setTimeout(() => window.removeEventListener('submit', block, true), 100);
    }
  }

  /**
   * A search-and-pick box (React Select, Ashby's Location): type the answer, wait for the suggestions (they may come
   * from the network), click the one that matches. `loose` (a place) takes the first suggestion. Nothing picked: the
   * typed text is cleared, so the question shows up as yours.
   */
  // React Select (Greenhouse boards and their embeds) gives options no role, only ids/classes like these.
  const OPTION_SEL =
    '[role="option"], [data-automation-id="promptLeafNode"], [id^="react-select-"][id*="-option-"], [class*="select__option"], ' +
    '.dropdown-location, .dropdown-results > div';

  // SmartRecruiters draws an option's words through a slot: its role="option" node holds none, and they belong to the
  // component around it. With no words to read, no city and no country code was ever picked (CERN, 2026-12-21).
  const optionText = (o) => {
    let n = o;
    let text = n.textContent;
    while (!text.trim() && (n = n.getRootNode().host)) text = n.textContent;
    return text;
  };

  /** The suggestions a search-and-pick box shows now. */
  function comboOptions(input) {
    const listId = input.getAttribute('aria-controls') || input.getAttribute('aria-owns');
    // SmartRecruiters' City box keeps its list in the shadow root around the input's own, and each option in two
    // more: look outward for the list, and inward for its options.
    let list = null;
    for (let root = input.getRootNode(); listId && !list && root; root = root.host && root.host.getRootNode())
      list = root.getElementById ? root.getElementById(listId) : null;
    return deepAll(list || document, OPTION_SEL).filter(visible);
  }

  async function pickCombo(input, wanted, loose, strict) {
    // A list needs the cursor: it waits until you have stopped typing elsewhere.
    for (let i = 0; i < 40 && userBusy(); i++) await sleep(500);
    const w = norm(wanted);
    // Whole words only: "india" must not pick "Indianapolis" (or "Indiana").
    // norm() leaves only [a-z0-9 ], so w needs no escaping.
    const word = new RegExp('(^|[^a-z0-9])' + w + '($|[^a-z0-9])');
    const tokens = w.split(' ').filter((t) => t.length > 2);
    const optionsNow = () => comboOptions(input);
    // Best option by meaning: exact, then whole word, then most of the answer's words ("Yes, I am authorized" ~ "Yes").
    const best = (options, i) => {
      const t = (o) => norm(optionText(o));
      // A school takes only its own name: "Chandigarh University" is not "Chandigarh University Uttar Pradesh"
      // (Quora, 2026-12-09), another campus in another state.
      // With no exact name, the list's own "Other" is the true answer (Quora lists only the Uttar Pradesh campus).
      if (strict) return options.find((o) => t(o) === w) || null;
      const exact = options.find((o) => t(o) === w) || options.find((o) => word.test(t(o)));
      if (exact) return exact;
      const yesNo = /^(yes|no)( |$)/.exec(w);
      if (yesNo) {
        const yn = options.find((o) => t(o) === yesNo[1] || t(o).startsWith(yesNo[1] + ' '));
        if (yn) return yn;
      }
      let top = null;
      let score = 0;
      for (const o of options) {
        const s = tokens.filter((k) => t(o).split(' ').includes(k)).length / Math.max(tokens.length, 1);
        if (s > score) [top, score] = [o, s];
      }
      if (top && score >= 0.5) return top;
      // Declining a voluntary question (EEO): each form words it its own way ("Decline to self-identify",
      // "I don't wish to answer", "Prefer not to say").
      const DECLINE = /\b(decline|don ?t wish|do not wish|prefer not|not to (say|answer|disclose)|rather not)\b/;
      if (DECLINE.test(w)) {
        const no = options.find((o) => DECLINE.test(t(o)));
        if (no) return no;
      }
      const source = sourceFallback(options, w, t);
      if (source) return source;
      // A place is never guessed: "Chandigarh, India" once picked "New York" this way (Ultralytics, 2026-12-09).
      return null;
    };
    const choose = async (hit) => {
      hit.scrollIntoView({ block: 'nearest' });
      clickLike(hit);
      await sleep(200);
      // A place list still open did not take the click: its own keys, then Escape, so it never covers the next field.
      if (loose && hit.isConnected && visible(hit))
        for (const key of ['ArrowDown', 'Enter', 'Escape']) {
          if (!hit.isConnected || !visible(hit)) break;
          const keyCode = { ArrowDown: 40, Enter: 13, Escape: 27 }[key];
          input.dispatchEvent(new KeyboardEvent('keydown', { key, keyCode, bubbles: true, composed: true }));
          await sleep(150);
        }
      return true;
    };

    // 1. Open the dropdown as a person would and read its options; pick from the full list when it is short.
    input.focus({ preventScroll: true });
    clickLike(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }));
    for (let i = 0; i < 8; i++) {
      await sleep(100);
      const options = optionsNow();
      if (options.length && options.length <= 60) {
        const hit = best(options, 0);
        if (hit) return choose(hit);
        break;
      }
    }
    // 2. A long or searched list: type to narrow it, then pick the matching suggestion.
    setValue(input, wanted);
    // Lever searches places on a keydown that is not an arrow or Enter, not on input (retrieveLocations.js).
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
    // Workday searches on Enter, not as you type.
    if (WORKDAY) input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 13, bubbles: true }));
    for (let i = 0; i < 40; i++) {
      await sleep(100);
      const hit = best(optionsNow(), i);
      if (hit) return choose(hit);
    }
    // A place search that knows only the city ("Chandigarh" for "Chandigarh, India"): search the city alone and
    // take a suggestion that names it.
    if (loose && wanted.includes(',')) {
      setValue(input, wanted.split(',')[0].trim());
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
      for (let i = 0; i < 40; i++) {
        await sleep(100);
        const hit = optionsNow().find((o) => radarPreflight.namesPlace(optionText(o), wanted));
        if (hit) return choose(hit);
      }
    }
    // A school the list does not name: its own "Other" is the true answer (Quora lists only the Uttar Pradesh campus
    // of Chandigarh University, 2026-12-09).
    if (strict) {
      setValue(input, 'Other');
      for (let i = 0; i < 30; i++) {
        await sleep(100);
        const hit = optionsNow().find((o) => /^other\b/.test(norm(optionText(o))));
        if (hit) return choose(hit);
      }
    }
    // A list that filters on the typed words knows "Immediately available", not "Immediately (no notice period)"
    // (Trainline, 2026-12-10): try the answer without its bracket.
    if (!strict && /\S\s*\(/.test(wanted))
      return pickCombo(input, wanted.replace(/\s*\(.*$/, '').trim(), loose, strict);
    // "Company careers page" in a list that filters on the typed words finds nothing in "EDITED career's page"
    // (EDITED, 2026-12-10): search "career" and take the company's own page, else its website, else "Other".
    if (!strict && /\b(careers?|website)\b/.test(w) && !['career', 'website', 'other'].includes(w))
      for (const [typed, want] of [
        ['career', /\bcareer s? (page|site|website)\b|\bcareers? (page|site|website)\b/],
        ['website', /\b(company|our|corporate) website\b|^website\b/],
        ['other', /^other\b/],
      ]) {
        setValue(input, typed);
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Unidentified', bubbles: true }));
        for (let i = 0; i < 20; i++) {
          await sleep(100);
          const hit = optionsNow().find((o) => want.test(norm(optionText(o))));
          if (hit) return choose(hit);
        }
      }
    // A gender-identity list says "Man" and "Woman" where your profile says "Male" (Trainline's survey, 2026-12-10).
    const identity = { male: 'Man', female: 'Woman' }[w];
    if (!strict && identity) return pickCombo(input, identity, loose, strict);
    // A place list without Kharar or another Tricity town (WNS, Indegene on SmartRecruiters, 2026-12-19): the nearest
    // city it surely lists, Chandigarh, then Mohali. Never left open or half typed.
    if (loose && /\b(kharar|mohali|zirakpur|panchkula|sas nagar)\b/i.test(wanted)) {
      for (const near of ['Chandigarh, India', 'Mohali, India'])
        if (norm(near) !== w && (await pickCombo(input, near, loose, strict))) return true;
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    input.blur();
    setValue(input, '');
    return false;
  }

  /** What a search dropdown offers, read by opening it as a person would. Nothing is typed into it. */
  async function comboChoices(input) {
    input.focus({ preventScroll: true });
    clickLike(input);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }));
    let options = [];
    for (let i = 0; i < 8 && !options.length; i++) {
      await sleep(100);
      options = comboOptions(input);
    }
    const texts = options.map((o) => optionText(o).trim()).filter(Boolean);
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));
    return texts;
  }

  /** A dropdown that is a button and a pop-up list (Workday): open it, then read or pick. */
  async function openListbox(button) {
    clickLike(button);
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const options = deepAll(document, OPTION_SEL).filter(visible);
      if (options.length) return options;
    }
    return [];
  }
  const closeListbox = (button) =>
    button.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true }));

  async function pickListbox(button, values) {
    const options = await openListbox(button);
    const wanted = values.map(norm);
    const hit =
      options.find((o) => wanted.includes(norm(optionText(o)))) ||
      options.find((o) => wanted.some((w) => w.length > 3 && norm(optionText(o)).startsWith(w)));
    if (!hit) {
      closeListbox(button);
      return false;
    }
    hit.scrollIntoView({ block: 'nearest' });
    clickLike(hit);
    await sleep(200);
    // Never left open: an open list takes every click on the page.
    if (button.getAttribute('aria-expanded') === 'true') closeListbox(button);
    return true;
  }

  async function listboxOptions(button) {
    const options = (await openListbox(button)).map((o) => optionText(o).trim());
    closeListbox(button);
    await sleep(100);
    return options.filter((t) => t && !PLACEHOLDER.test(t));
  }

  /** The option closest in meaning to an answer: exact, Yes/No, whole word, then most shared words (≥ half). */
  function closest(options, answer) {
    const w = norm(answer);
    const exact = options.find((o) => o.t === w);
    if (exact) return exact;
    const yn = /^(yes|no)( |$)/.exec(w);
    if (yn) return options.find((o) => o.t === yn[1] || o.t.startsWith(yn[1] + ' ')) || null;
    const word = options.find((o) => new RegExp('(^| )' + w + '( |$)').test(o.t));
    if (word) return word;
    const tokens = w.split(' ').filter((k) => k.length > 2);
    let top = null;
    let score = 0;
    for (const o of options) {
      const s = tokens.filter((k) => o.t.split(' ').includes(k)).length / Math.max(tokens.length, 1);
      if (s > score) [top, score] = [o, s];
    }
    if (score >= 0.5) return top;
    return sourceFallback(options, w, (o) => o.t);
  }

  // "How did you hear about us?" with no option like the answer ("Company website"): the careers-page option first,
  // then the form's catch-all (Other, Elsewhere).
  function sourceFallback(options, w, t) {
    if (!/\b(career|website|job board|online|internet|other|elsewhere|search)\b/.test(w)) return null;
    return (
      options.find((o) => /^(company website|careers? (page|site|website)|company careers?|website)\b/.test(t(o))) ||
      // "Search Engine/ Our Website" (Speechmatics, 2026-12-09).
      // "XM Careers Website" (XM, 2026-12-10): the company's name comes first.
      options.find((o) =>
        /\b(our|company|corporate) (website|careers?)\b|\bcareers? (page|site|website)\b|\bcareer s (page|site)\b/.test(
          t(o),
        ),
      ) ||
      // No careers page in the list: a job board, "Other job board" first. Never a named board, never a person.
      options.find((o) => /^other job (board|site)s?\b/.test(t(o))) ||
      options.find((o) => /^(online )?job (board|site|portal)s?\b/.test(t(o))) ||
      options.find((o) => /^(other|elsewhere)\b/.test(t(o))) ||
      null
    );
  }

  function pickChoices(els, values) {
    let hit = false;
    for (const box of els) {
      const text = norm(choiceText(box));
      if (!values.some((v) => norm(v) === norm(box.value) || norm(v) === text)) continue;
      hit = true;
      if (!box.checked) box.click();
    }
    // A group of boxes (Evio's 12 skills): tick every option whose words name one of the answers ("React" ~ "React.js").
    if (!hit && els.length > 1 && els[0].type === 'checkbox') {
      const yes = new Set(radarPreflight.matchingChoices(els.map(choiceText), values));
      for (const box of els)
        if (yes.has(choiceText(box))) {
          hit = true;
          if (!box.checked) box.click();
        }
    }
    // No exact option (a taught "Y Combinator job board" vs "Job Board (Indeed, …)"): one radio by meaning.
    if (!hit && els[0] && els[0].type === 'radio') {
      const pick = closest(
        els.map((b) => ({ b, t: norm(choiceText(b)) })),
        values[0] || '',
      );
      if (pick) {
        if (!pick.b.checked) pick.b.click();
        hit = true;
      }
    }
    return hit;
  }

  function pickSelect(el, submit, values) {
    const real = [...el.options].filter(
      (o) => o.value && !PLACEHOLDER.test(o.textContent.trim()) && !/^-?\s*none\s*-?$/i.test(o.textContent.trim()),
    );
    const option =
      [...el.options].find(
        (o) => (submit && o.value === submit) || values.some((v) => o.value === v || norm(o.textContent) === norm(v)),
      ) ||
      // No exact option ("Chandigarh" in a Preferred Location list that says "Chandigarh / Mohali"): one by meaning.
      closest(
        real.map((o) => ({ o, t: norm(o.textContent) })),
        values[0] || '',
      )?.o;
    if (!option) return false;
    setValue(el, option.value);
    return true;
  }

  function glow(el, color = '0,255,65') {
    const target = el.type === 'file' ? el.closest('div') || el : el;
    const before = target.style.boxShadow;
    target.style.transition = 'box-shadow .35s ease';
    target.style.boxShadow = `0 0 0 2px rgba(${color},.95), 0 0 18px rgba(${color},.5)`;
    setTimeout(() => (target.style.boxShadow = before), 1800);
  }

  // The resume PDF the extension keeps (uploaded in RADAR → Settings → RESUME), asked for once per page.
  let keptPdf;
  const keptResume = async () => (keptPdf === undefined ? (keptPdf = await ask({ type: 'resume-file' })) : keptPdf);

  // Greenhouse takes the file and empties its input: remember it, or the next pass uploads it again and pre-flight
  // says "no resume attached" about a form that shows your PDF.
  let attachedHere = false;
  let whoAmI = ''; // your full name, for the files' names (First_Last_Resume.pdf)
  const fileFor = (kind, kept) =>
    whoAmI
      ? radarPreflight.fileName(whoAmI, kind)
      : String(kept || '')
          .replace(/\s*_\s*/g, '_')
          .replace(/\s+/g, '_');
  function attach(resume) {
    const input = fileInput();
    if (attachedHere) return 'kept';
    if (!input || !resume) return 'none';
    if (input.files && input.files.length) return 'kept';
    const bin = atob(resume.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], fileFor('resume', resume.name), { type: 'application/pdf' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    glow(input);
    attachedHere = true;
    return 'attached';
  }

  // The cover letter RADAR wrote for this job goes only into an upload that asks for one by name.
  let coverHere = false;
  const isCoverInput = (i) =>
    /cover[\s_-]?letter|motivation|anschreiben/i.test(labelText(i) + ' ' + i.name + ' ' + i.id);
  function attachCover(cover) {
    if (!cover || coverHere) return;
    const input = deepAll(scope, 'input[type=file]').find(isCoverInput);
    if (!input || (input.files && input.files.length)) return;
    const bin = atob(cover.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const dt = new DataTransfer();
    dt.items.add(new File([bytes], fileFor('cover', cover.name), { type: 'application/pdf' }));
    input.files = dt.files;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
    glow(input);
    coverHere = true;
  }

  // =====================================================================================================
  // Filling
  // =====================================================================================================

  /** One answer into one question, whatever its kind. */
  async function answer(q, values, submit) {
    let ok = false;
    if (q.kind === 'buttons') {
      const button = q.els.find((b) => values.some((v) => norm(v) === norm(b.textContent)));
      if (button && button.getAttribute('aria-pressed') !== 'true') pressSafely(button);
      ok = !!button;
    } else if (q.kind === 'radio' || q.kind === 'checkboxes' || q.kind === 'checkbox') ok = pickChoices(q.els, values);
    else if (q.kind === 'select') ok = pickSelect(q.el, submit, values);
    else if (q.kind === 'listbox') ok = await pickListbox(q.el, values);
    else if (q.kind === 'combo') {
      const place = /location|city|where.*(based|live|located)/i.test(q.label);
      ok = true;
      const school = /\b(school|university|college|institution)\b/i.test(q.label);
      for (const v of values) ok = (await pickCombo(q.el, v, place, school)) && ok;
      // A place picker keeps only a suggestion picked from its list (SmartRecruiters' City cleared typed text): read
      // the field again after it settles, and pick with the keyboard when the click did not take.
      if (place) {
        q.el.blur(); // a real blur: the picker drops typed text it did not take
        await sleep(900);
        if (!answered(q) && values[0]) {
          q.el.focus({ preventScroll: true });
          setValue(q.el, String(values[0]).split(',')[0].trim());
          await sleep(1200);
          for (const key of ['ArrowDown', 'Enter'])
            q.el.dispatchEvent(
              new KeyboardEvent('keydown', { key, keyCode: key === 'Enter' ? 13 : 40, bubbles: true, composed: true }),
            );
          q.el.blur();
          await sleep(900);
        }
        ok = answered(q);
      }
    } else if (q.kind !== 'file') {
      let text = values.join(', ');
      // A number box takes only the number: "4.5 LPA" → 4.5, "USD 120k" → 120000. A text box can be one too: a
      // numeric keyboard, or a pay box whose hint is a bare number.
      const numeric =
        q.el.type === 'number' ||
        (/salary|ctc|compensation|\bpay\b|lakh|lpa/i.test(q.label) &&
          (/^(numeric|decimal)$/.test(q.el.inputMode) ||
            /^\^?(\\d|\[0-9)/.test(q.el.getAttribute('pattern') || '') ||
            /^\s*(e\.?g\.?,?\s*)?[\d.,]+\s*$/.test(q.el.placeholder || '')));
      if (numeric) {
        text = radarPreflight.bareNumber(text);
        if (!text) return false;
      }
      // A box with a length limit takes whole sentences that fit, never a cut-off word (Luxasia's 127, 2026-12-09).
      const max = q.el.maxLength > 0 ? q.el.maxLength : 0;
      if (max && text.length > max) {
        // Sentences end at . ! ? before a space: "1.2s" and "99.9%" stay whole. Only leading sentences are kept
        // (Dwelly got "2 seconds to 660 milliseconds. 9%." from the old split, 2026-12-09).
        let fit = '';
        for (const s of text.split(/(?<=[.!?])\s+/)) {
          if ((fit ? fit + ' ' + s : s).length > max) break;
          fit = fit ? fit + ' ' + s : s;
        }
        // One long sentence: keep it up to its last comma that fits, ended as a sentence.
        const clause = text.slice(0, max - 1).replace(/,[^,]*$/, '');
        text =
          fit.trim() ||
          (clause.length > 20 && clause.length < max ? clause + '.' : text.slice(0, max).replace(/\s+\S*$/, ''));
      }
      // A date picker ("Pick date...", type=date) takes a date, not "15 days": today plus the notice period, and for
      // "Immediately" 1 Jan or two weeks from today, whichever comes first (the owner's rule, 2026-12-19).
      const hint = q.el.placeholder || '';
      const picker =
        q.el.type === 'date' || /(pick|select|choose) (a )?date|mm\s*\/\s*dd|dd\s*\/\s*mm|yyyy/i.test(hint);
      if (picker && !/\d{1,4}[/-]\d{1,2}[/-]\d{1,4}/.test(text)) {
        const m = /(\d+)\s*(day|week|month)/i.exec(text);
        // "June 2026" or "2026" (a graduation date, Quora 2026-12-09) is that date, never today.
        const year = /\b(19|20)\d{2}\b/.exec(text);
        const month = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.exec(text);
        const months = 'janfebmaraprmayjunjulaugsepoctnovdec';
        const d = year
          ? new Date(Number(year[0]), month ? months.indexOf(month[1].toLowerCase()) / 3 : 5, 1)
          : m
            ? new Date(Date.now() + Number(m[1]) * { day: 1, week: 7, month: 30 }[m[2].toLowerCase()] * 864e5)
            : radarPreflight.startDay();
        const p = (n) => String(n).padStart(2, '0');
        const [dd, mm, yyyy] = [p(d.getDate()), p(d.getMonth() + 1), d.getFullYear()];
        // A "DD/MM/YYYY" box read 12/01 as 12 January: the day goes first where the hint says so.
        text =
          q.el.type === 'date'
            ? `${yyyy}-${mm}-${dd}`
            : /dd\s*[/.-]\s*mm/i.test(hint)
              ? `${dd}/${mm}/${yyyy}`
              : `${mm}/${dd}/${yyyy}`;
      }
      // A phone box beside its own country-code picker takes the local number only, once the picker holds the
      // country (chosen here from the number's code when it is empty). A picker RADAR cannot set keeps the full number.
      const code = (q.el.type === 'tel' || keyOf(q.label) === 'phone') && countryCodeBeside(q.el);
      // A picker already on another country is set again: DataArt sat on United States and sent +1 979… (2026-12-19).
      const country = code && countryOf(text);
      const dial = country && Object.keys(DIAL).find((k) => DIAL[k] === country);
      const wrong =
        code &&
        code.shows &&
        country &&
        !(code.text || '').includes('+' + dial) &&
        !new RegExp(country, 'i').test(code.text || '');
      if (country && (!code.shows || wrong)) {
        const pick = questionOf(code.ctrl);
        // One try per picker: a list RADAR cannot pick from is never opened a second time.
        if (pick && !userTyped.has(pick.el) && !dialTried.has(pick.el)) {
          dialTried.add(pick.el);
          await answer(pick, [country]);
        }
      }
      const now = code && countryCodeBeside(q.el);
      // A picker left on another country's code keeps the full number: without it the number would be a wrong one.
      if (now && now.shows && !(dial && /\+\d/.test(now.text) && !now.text.includes('+' + dial)))
        text = radarPreflight.localPhone(text);
      // An Indian number in a box made for 10 digits (maxlength 10, "10-digit mobile") takes the 10 digits only.
      else if (
        /^\+?91/.test(text.replace(/[\s()-]/g, '')) &&
        (q.el.maxLength === 10 || /10.?digit/i.test(`${q.label} ${q.el.placeholder || ''}`))
      )
        text = text.replace(/\D/g, '').slice(-10);
      // A number box is emptied first, then given the plain figure once. A box that puts in commas as you type reads a
      // value set over an old one as typed after it: ProArch's held "15", got "1,500,000" and showed "151,500,000"
      // (2026-12-19).
      if (numeric && q.el.value) {
        setValue(q.el, '');
        await sleep(60);
      }
      await typeInto(q.el, text);
      // A box that puts the code in front by itself: "+91" and "+9198…" make "+91 9198…".
      const typed = q.el.value.replace(/\D/g, '');
      if (dial && typed.startsWith(dial + dial) && typed.length > dial.length + 10)
        await typeInto(q.el, radarPreflight.localPhone(text));
      // A box that keeps only digits turned "USD 40k a year" into "40" (Serko's Workable salary, 2026-12-10): give it
      // the whole number instead.
      if (/^\d+$/.test(q.el.value) && /\d\s*k\b/i.test(text) && q.el.value !== text) {
        const m = /(\d+(?:\.\d+)?)\s*k\b/i.exec(text.replace(/,(?=\d{3}\b)/g, ''));
        if (m) await typeInto(q.el, String(Math.round(Number(m[1]) * 1000)));
      }
      if (picker) q.el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
      ok = true;
    }
    if (ok) glow(q.kind === 'buttons' ? q.el.parentElement : q.el);
    return ok;
  }

  /**
   * The country-code control beside a phone box (Greenhouse's Country list, SmartRecruiters' dial-code picker), or
   * null when the box stands alone. `shows` tells whether it holds a country now.
   */
  const deepText = (n) =>
    n.nodeType === 3
      ? n.nodeValue
      : /^(style|script|svg)$/i.test(n.nodeName)
        ? ''
        : // What is drawn: a component's own tree, with the words slotted into it. SmartRecruiters slots "+91" into its
          // dial-code button, so the picker read as empty on every pass and was opened again each time.
          [
            ...(n.shadowRoot
              ? n.shadowRoot.childNodes
              : n.nodeName === 'SLOT' && n.assignedNodes().length
                ? n.assignedNodes()
                : n.childNodes),
          ]
            .map(deepText)
            .join('');
  const CODE_CTRL = /country|dial|flag|calling.?code|phone.?code|\biti\b/i;
  function countryCodeBeside(el) {
    let node = el;
    for (let i = 0; i < 5 && node; i++) {
      node = node.parentElement || node.getRootNode().host || null;
      // Past the phone block (the whole form holds a "Country" select of its own): stop looking.
      if (!node || deepAll(node, FIELD).filter(isShown).length > 3) break;
      const others = deepAll(node, 'select, button, [role="combobox"], input').filter((c) => c !== el && isShown(c));
      const said = (c) =>
        c.tagName === 'SELECT' ? (c.selectedOptions[0] || {}).textContent || '' : deepText(c) || c.value || '';
      const ctrl = others.find(
        (c) =>
          /\+\d{1,4}\b/.test(said(c)) ||
          CODE_CTRL.test(`${c.className} ${c.name || ''} ${c.id} ${c.getAttribute('aria-label') || ''}`),
      );
      if (!ctrl) {
        // No picker, only the code written beside the box.
        const code = deepAll(node, '*').find(
          (e) => e !== el && !e.children.length && isShown(e) && /^\s*\(?\+\d{1,4}\)?\s*$/.test(e.textContent),
        );
        if (code) return { ctrl: code, shows: true, text: code.textContent };
        continue;
      }
      const shows =
        /\+\d{1,4}\b/.test(said(ctrl)) ||
        (ctrl.tagName === 'SELECT' ? selectAnswered(ctrl) : ctrl.tagName === 'INPUT' && comboHasValue(ctrl));
      return { ctrl, shows, text: said(ctrl) };
    }
    return null;
  }
  // ponytail: the dial codes RADAR's users have had; a number from elsewhere keeps its code in the box.
  const DIAL = { 91: 'India', 1: 'United States', 44: 'United Kingdom', 49: 'Germany', 971: 'United Arab Emirates' };
  const countryOf = (phone) => {
    const m = /^\+(\d{1,3})/.exec(String(phone).replace(/[\s()-]/g, ''));
    return m && (DIAL[m[1]] || DIAL[m[1].slice(0, 2)] || DIAL[m[1].slice(0, 1)]);
  };

  // Controls you typed into yourself (trusted keystrokes): RADAR never replaces those.
  const userTyped = new WeakSet();
  const dialTried = new WeakSet();
  // Inside a shadow root (SmartRecruiters' phone box) the event reaches the document retargeted to the host: the real
  // input is the first node of its path. A field you cleared or changed is yours from then on.
  const edit = (e) => e.isTrusted && userTyped.add(e.composedPath()[0] || e.target);
  document.addEventListener('input', edit, true);
  document.addEventListener('change', edit, true);

  /** One packet answer, found by the form's own name or id, else by its label. Never overwrites your own answer. */
  async function fillField(field) {
    const values = [].concat(field.value).filter(Boolean);
    if (!values.length || field.type === 'file') return { status: 'skip' };
    const el = byNameOrId(field.name) || byLabel(field.label);
    const q = el && questionOf(el);
    if (!q) return { status: 'missing' };
    if (followUpOff(q) || (noAi && field.ai && ['text', 'textarea'].includes(q.kind))) return { status: 'skip' };
    // A field you typed in, changed or cleared yourself is never written again (the phone box, SmartRecruiters), and
    // one RADAR already filled on this page keeps it: rewriting it on every pass logged "4 more fields filled on this
    // step" over and over.
    if (userTyped.has(q.el) || (radarWrote.has(q.el) && answered(q))) return { status: 'kept', q };
    // A written answer already on the page that you did not type here is the site's saved draft (Workable restores one
    // from another application, naming another company; Ottimate kept an old "Python and Angular" headline): RADAR's
    // answer for this job replaces it, in a text box as in a textarea. A search box too: Greenhouse brought back
    // "New York, New York, United States" for Location (City) from another application (PathAI, 2026-12-09).
    if (answered(q) && !(['textarea', 'text', 'combo'].includes(q.kind) && !userTyped.has(q.el)))
      return { status: 'kept', q };
    // The packet's field landed on the wrong control: a phone number or an email never answers a written question.
    if (q.kind === 'textarea' && values.length === 1 && /^(\+?[\d\s()-]{7,}|\S+@\S+\.\S+)$/.test(values[0].trim()))
      return { status: 'missing', q };
    return { status: (await answer(q, values, field.submit)) ? 'filled' : 'missing', q };
  }

  /**
   * A link RADAR filled that the page then changed, and you did not (Conduct's LinkedIn box ended in "/ia",
   * 2026-12-19): it goes back exactly as saved, once per box.
   */
  function putLinksBack(hud) {
    for (const q of questions()) {
      const wrote = wroteValue.get(q.el) || '';
      if (q.kind !== 'text' || !radarWrote.has(q.el) || userTyped.has(q.el) || linkPutBack.has(q.el)) continue;
      if (!/^https?:\/\/\S+$/i.test(wrote) || !q.el.value || q.el.value === wrote) continue;
      linkPutBack.add(q.el);
      const was = q.el.value;
      setValue(q.el, wrote);
      if (hud)
        hud.log('OK', `the page changed "${q.label.slice(0, 40)}" to …${was.slice(-16)}: put back as saved`, 'ok');
    }
  }

  /** Standard fields the packet names differently (first + last vs full name): filled by their meaning. */
  function profileMap(packet) {
    const map = {};
    for (const f of packet.fields) {
      const k = keyOf(f.label) || keyOf(f.name.replace(/[_[\]]+/g, ' '));
      const v = [].concat(f.value)[0];
      if (k && v && !map[k]) map[k] = v;
    }
    if (map.full_name) {
      const [first, ...rest] = map.full_name.split(/\s+/);
      if (!map.first_name) map.first_name = first;
      if (!map.last_name) map.last_name = rest.join(' ');
    }
    // Forms ask for the country on their own line; your phone's code says it. The AI still answers it elsewhere.
    if (!map.country && countryOf(map.phone || '')) map.country = countryOf(map.phone);
    if (!map.full_name && map.first_name) map.full_name = [map.first_name, map.last_name].filter(Boolean).join(' ');
    return map;
  }

  async function sweep(map, used) {
    let n = 0;
    for (const q of questions()) {
      if (used.has(q.el) || userTyped.has(q.el) || !['text', 'combo', 'listbox'].includes(q.kind)) continue;
      const k = keyOf(q.label);
      // A place the site filled from your resume that is not your city ("Patiala, India" on Workable's Address,
      // MediaRadar 2026-12-09) is replaced; anything else already answered stays.
      const wrongPlace =
        k === 'location' &&
        map[k] &&
        !userTyped.has(q.el) &&
        q.kind !== 'listbox' &&
        !norm(q.el.value).includes(norm(map[k]).split(' ')[0]);
      if (answered(q) && !wrongPlace) continue;
      if (wrongPlace) setValue(q.el, '');
      if (k && map[k] && (await answer(q, [map[k]]))) n++;
    }
    return n;
  }

  // =====================================================================================================
  // SmartRecruiters' Experience and Education: whole entries from your resume, typed into the page's own entry form
  // (Add, the fields, the month picker, Save), one at a time. An entry the page already shows is left as it is, and
  // nothing is ever deleted.
  // =====================================================================================================

  const MONTH_NAMES = 'january february march april may june july august september october november december'.split(
    ' ',
  );
  const innerButton = (b) => (b && b.shadowRoot && b.shadowRoot.querySelector('button')) || b;
  const ENTRY_FORM = 'oc-experience-edit-form, oc-education-edit-form';
  const entryFormOpen = () => deepAll(document, ENTRY_FORM).some(visible);
  // One try per entry: a form RADAR could not save is left open for you, never started again.
  const historyTried = new Set();
  const historySaid = new Set();

  /** Type into one of the entry form's search boxes and click the first suggestion `wants` accepts. */
  async function pickSuggestion(input, text, wants) {
    if (!userBusy()) input.focus({ preventScroll: true });
    setValue(input, text);
    for (let i = 0; i < 30; i++) {
      await sleep(100);
      const hit = comboOptions(input).find((o) => wants(optionText(o).trim()));
      if (!hit) continue;
      hit.scrollIntoView({ block: 'nearest' });
      clickLike(hit);
      await sleep(250);
      return true;
    }
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 27, bubbles: true, composed: true }));
    return false;
  }

  /** The entry form's month picker ("2026-06"): its year arrows until the year shows, then the month. */
  async function pickMonth(form, label, yearMonth) {
    const [year, month] = String(yearMonth).split('-').map(Number);
    const box = deepAll(form, 'input').find((i) => norm(i.getAttribute('aria-label')) === label && i.type === 'text');
    if (!box || !year || !month) return false;
    if (box.value) return true;
    const root = box.getRootNode();
    const dialog = () => [...root.querySelectorAll('[role="dialog"]')].find(visible);
    if (!dialog()) {
      if (!userBusy()) box.focus({ preventScroll: true });
      clickLike(box);
    }
    for (let i = 0; i < 20 && !dialog(); i++) await sleep(100);
    const open = dialog();
    if (!open) return false;
    const cells = () => [...open.querySelectorAll('[role="gridcell"]')];
    const shown = () => Number((/(\d{4})\s*$/.exec((cells()[0] || open).getAttribute('aria-label') || '') || [])[1]);
    for (let i = 0; i < 80 && shown() !== year; i++) {
      const arrow = open.querySelector(`[aria-label="${shown() > year ? 'Previous' : 'Next'} year"]`);
      if (!arrow) return false;
      clickLike(arrow);
      await sleep(120);
    }
    const cell = cells().find((c) =>
      (c.getAttribute('aria-label') || '').toLowerCase().startsWith(MONTH_NAMES[month - 1]),
    );
    if (shown() !== year || !cell) return false;
    clickLike(cell);
    await sleep(300);
    return !!box.value;
  }

  /** One entry into an open entry form. A box that already holds something keeps it. */
  async function fillEntry(form, e) {
    const box = (re) =>
      deepAll(form, 'input, textarea').find(
        (i) =>
          !['checkbox', 'number'].includes(i.type) &&
          visible(i) &&
          re.test(norm(hostLabel(i) || i.getAttribute('aria-label'))),
      );
    const write = async (re, value, place) => {
      const el = box(re);
      if (!el || !value || el.value.trim()) return;
      const listed = el.getAttribute('role') === 'combobox' || el.getAttribute('aria-autocomplete') === 'list';
      if (!listed) setValue(el, value);
      else if (place) {
        // A place is only ever one from the list ("Mohali, Punjab, India"), in this country unless the list has none.
        const from = (t) => norm(t).startsWith(norm(value) + ' ');
        const picked =
          (await pickSuggestion(el, value, (t) => from(t) && /\bindia$/i.test(t))) ||
          (await pickSuggestion(el, value, from));
        if (!picked) setValue(el, '');
      }
      // A title, company or school the list does not know stays as typed.
      else if (!(await pickSuggestion(el, value, (t) => norm(t) === norm(value)))) setValue(el, value);
      glow(el);
    };
    await write(/^(job )?title$/, e.title);
    await write(/^company/, e.company);
    await write(/^(institution|school|university)( name)?$/, e.school);
    await write(/^(major|field of study)/, e.major);
    await write(/^degree/, e.degree);
    await write(/location/, e.city, true);
    await write(/^description/, e.description);
    await pickMonth(form, 'from', e.from);
    if (e.current) {
      const now = deepAll(form, 'input[type="checkbox"]').find((c) =>
        /current/i.test(deepText(c.getRootNode().host || c.parentElement)),
      );
      if (now && !now.checked) now.click();
    } else await pickMonth(form, 'to', e.to);
  }

  /** Add the entries the page does not show yet. Safe to repeat: each entry is tried once. */
  async function fillHistory(packet, hud) {
    const history = packet && packet.history;
    if (!history || !document.querySelector('oc-experience, oc-education')) return;
    const say = (tag, text, tone) => hud && !historySaid.has(text) && historySaid.add(text) && hud.log(tag, text, tone);
    for (const kind of ['experience', 'education']) {
      const section = () => document.querySelector('oc-' + kind);
      const openForm = () => (section() ? deepAll(section(), ENTRY_FORM).find(visible) : null);
      const button = (root, re) =>
        innerButton(
          deepAll(root, 'spl-button, button').find((b) =>
            re.test((b.getAttribute('aria-label') || b.textContent || '').trim()),
          ),
        );
      for (const e of history[kind] || []) {
        if (OFF || !section() || !visible(section())) break;
        const name = e.company || e.school || e.title;
        const label = [e.title || e.degree, name].filter(Boolean).join(', ');
        if (!name || historyTried.has(kind + norm(name)) || norm(deepText(section())).includes(norm(name))) continue;
        let form = openForm();
        if (form) {
          // An entry form that is already open (the site's resume reader opens them, and so can you) is this entry
          // only when it names the same company or school. Any other is yours: RADAR waits for it to close.
          if (!deepAll(form, 'input').some((i) => norm(i.value).includes(norm(name)))) {
            say('YOU', `an ${kind} entry is open in the form: save or cancel it and RADAR adds the rest`, 'you');
            break;
          }
        } else {
          const add = button(section(), /^add\b/i);
          if (!add || !visible(add)) break;
          add.click();
          for (let i = 0; i < 30 && !(form = openForm()); i++) await sleep(100);
          if (!form) break;
        }
        historyTried.add(kind + norm(name));
        await fillEntry(form, e);
        const save = button(form, /^save\b/i);
        if (save) save.click();
        let saved = false;
        for (let i = 0; i < 80 && !saved; i++) {
          await sleep(100);
          saved = !form.isConnected || !visible(form);
        }
        if (saved) say('OK', `${kind} added: ${label}`, 'ok');
        else say('YOU', `${kind} "${label}" is open in the form but did not save: finish it there`, 'you');
        if (!saved) break;
      }
    }
  }

  /** One pass over the form as it is now. Safe to repeat: it never overwrites an answer. */
  async function fillPass(packet) {
    scope = formRoot();
    // SmartRecruiters' Experience and Education entries are never cancelled or deleted here: what its resume reader
    // parsed stays, and fillHistory adds the ones that are missing (owner, 2026-12-21). An older rule deleted every
    // card on each pass, which also removed the entry RADAR itself had just started.
    const used = new Set();
    // Workable brings back what an earlier try at this job wrote in its own questions, so they read as answered and
    // the old text was sent ("m. m." on Multiplica, 2026-12-09): those restored drafts are cleared and asked again.
    if (/(^|\.)workable\.com$/.test(location.hostname))
      for (const el of scope.querySelectorAll('textarea[name^="QA_"], input[type="text"][name^="QA_"]'))
        if (el.value && !radarWrote.has(el) && !userTyped.has(el)) setValue(el, '');
    const pass = { filled: 0, kept: 0, pdf: 'none' };
    whoAmI = profileMap(packet).full_name || whoAmI;
    // The resume goes first: Workable reads it and writes its own Address ("Patiala, India") over what RADAR filled
    // (MediaRadar, 2026-12-09), so RADAR's answers come after that read.
    pass.pdf = attach(packet.resume || (await keptResume()));
    if (pass.pdf === 'attached' && /(^|\.)workable\.com$/.test(location.hostname)) await sleep(4000);
    for (const field of packet.fields) {
      if (field.suggest && ![].concat(field.value).filter(Boolean).length)
        suggestions.set(norm(field.label), field.suggest);
      const { status, q } = await fillField(field);
      if (q) used.add(q.el);
      if (status === 'filled' || status === 'kept') pass[status]++;
    }
    pass.filled += await sweep(profileMap(packet), used);
    attachCover(packet.cover);
    return pass;
  }

  /** Required questions still empty: these are yours. */
  function stillEmpty() {
    const seen = new Set();
    return questions()
      .filter((q) => owed(q) && q.label && !answered(q) && !seen.has(q.label) && seen.add(q.label))
      .map((q) => ({ label: q.label, el: q.el }));
  }

  function markSubmit() {
    const submit = submitButton();
    if (!submit) return;
    submit.style.outline = '2px solid #00FF41';
    submit.style.outlineOffset = '3px';
    submit.style.boxShadow = '0 0 0 6px rgba(0,255,65,.18), 0 0 28px rgba(0,255,65,.55)';
  }

  // =====================================================================================================
  // Questions RADAR could not read ahead: read here, answered by RADAR (profile, AI, HUMANIZE), filled
  // =====================================================================================================

  const TYPE = {
    text: 'text',
    textarea: 'textarea',
    combo: 'text',
    select: 'select',
    listbox: 'select',
    radio: 'select',
    buttons: 'select',
    checkboxes: 'multiselect',
    file: 'file', // only a cover-letter upload is asked about (askRadar): RADAR writes the letter and sends its PDF
  };
  const sentToRadar = new Set(); // labels already asked in this tab: never twice

  /** Ask RADAR about the open questions it has not seen; fill its answers. Returns how many were filled. */
  /** The question as RADAR should read it: a bare "Start date month" says whose date it is. */
  /** The kind of field and its choices, so RADAR's answer bank reuses an answer only in the same kind of field. */
  const shapeOf = (q) => {
    if (!q) return {};
    if (q.kind === 'textarea') return { fieldType: 'textarea' };
    if (q.kind === 'select' && q.el.options)
      return {
        fieldType: q.el.multiple ? 'multiselect' : 'select',
        options: [...q.el.options]
          .filter((o) => o.value !== '')
          .map((o) => o.text.trim())
          .slice(0, 200),
      };
    if (q.kind === 'text' && ['email', 'tel', 'url'].includes(q.el.type)) return { fieldType: q.el.type };
    return q.kind === 'text' ? { fieldType: 'text' } : {};
  };
  const askedAs = (q) => {
    const all = questions();
    const at = all.findIndex((x) => x.el === q.el);
    const above = all
      .slice(0, Math.max(at, 0))
      .reverse()
      .map((x) => x.label);
    return radarPreflight.dateSection(q.label, above) + q.label;
  };

  async function askRadar(packet, hud) {
    const known = (packet.asked || []).map(norm);
    const isKnown = (l) =>
      known.some((a) => a === l || (Math.min(a.length, l.length) > 12 && (a.startsWith(l) || l.startsWith(a))));
    const open = questions().filter(
      (q) =>
        TYPE[q.kind] &&
        q.label &&
        (q.kind !== 'file' || isCoverInput(q.el)) &&
        !answered(q) &&
        !followUpOff(q) &&
        !isKnown(norm(q.label)) &&
        !sentToRadar.has(norm(q.label)),
    );
    if (!open.length) return null;
    open.forEach((q) => sentToRadar.add(norm(q.label)));
    // A pop-up list shows its options only while it is open.
    await exclusive(async () => {
      for (const q of open) if (q.kind === 'listbox') q.options = await listboxOptions(q.el);
    });
    const id = Date.now();
    const byName = new Map(open.map((q, i) => ['q' + i, q]));
    const status = hud
      ? hud.live('AI', `${open.length} more questions on this form: RADAR is answering them…`)
      : () => {};
    const started = Date.now();
    const tick = setInterval(
      () => status(`${open.length} more questions: RADAR is answering… ${Math.round((Date.now() - started) / 1000)}s`),
      1000,
    );
    try {
      return await waitAnswers();
    } finally {
      clearInterval(tick);
    }
    async function waitAnswers() {
      const request = {
        type: 'questions',
        id,
        fields: [...byName].map(([name, q]) => ({
          name,
          label: askedAs(q).slice(0, 600),
          type: q.kind === 'text' && ['email', 'tel', 'url'].includes(q.el.type) ? q.el.type : TYPE[q.kind],
          required: q.required,
          ...(q.options && q.options.length ? { options: q.options.slice(0, 200).map((o) => o.slice(0, 300)) } : {}),
          // A box's hint can be the only sign it wants a cover letter ("Add a cover letter or anything else…").
          ...(q.el.placeholder || q.el.maxLength > 0
            ? {
                help: [q.el.placeholder, q.el.maxLength > 0 ? `At most ${q.el.maxLength} characters.` : '']
                  .filter(Boolean)
                  .join(' ')
                  .slice(0, 300),
              }
            : {}),
        })),
      };
      const sent = await ask(request);
      if (!sent || !sent.ok) {
        status(`${(sent && sent.error) || 'RADAR did not get them'}: these questions are yours`, 'err');
        return null;
      }
      for (let i = 0; ; i++) {
        await sleep(1000);
        // RADAR answers within 245 s. Nothing by 250 s means the request died (the RADAR tab was reloaded or closed
        // mid-answer): ask once more rather than wait for an answer that can never come.
        // RADAR answers most within a minute. Nothing at 45 s: ask once more (the RADAR tab may have been reloaded);
        // nothing by 100 s: say so, and the questions go to NEEDS YOU instead of a spinner that never ends.
        if (i === 45) await ask(request);
        if (i >= 100) {
          status(
            `couldn't answer ${open.length} question${open.length > 1 ? 's' : ''} in time: they're under NEEDS YOU`,
            'err',
          );
          return 0;
        }
        const entry = await ask({ type: 'packet' });
        if (entry && entry.done) return null;
        const got = entry && entry.more && (entry.more.id === id ? entry.more : entry.more[String(id)]);
        if (!got) continue; // no reply: try again (OFF ends a released tab)
        entry.more = got;
        if (entry.more.error) {
          status('RADAR could not answer them: ' + entry.more.error, 'err');
          return 0;
        }
        return exclusive(async () => {
          let n = 0;
          const more = entry.more.packet || {};
          readNoAi(more, hud);
          // The cover-letter upload gets the letter RADAR just wrote, as a PDF (a packet's fields carry no files).
          if ([...byName.values()].some((q) => q.kind === 'file')) {
            attachCover(more.cover);
            if (coverHere) n++;
          }
          for (const f of more.fields || []) {
            const asked = byName.get(f.name);
            // The page may have redrawn the question meanwhile: find it again by its label.
            const q = asked && (asked.el.isConnected ? asked : questions().find((x) => x.label === asked.label));
            if (noAi && f.ai && q && ['text', 'textarea'].includes(q.kind)) continue;
            if (q && !answered(q) && !followUpOff(q) && (await answer(q, [].concat(f.value).filter(Boolean), f.submit)))
              n++;
          }
          if (hud) for (const why of more.pay || []) hud.log('PAY', why, 'dim');
          const left = open.length - n;
          status(
            `${open.length} questions: ${n} answered by RADAR` +
              (left ? ` · ${left} left for you (NEEDS YOU)` : ' · all done'),
            left ? 'you' : 'ok',
          );
          return n;
        });
      }
    }
  }

  // =====================================================================================================
  // Confirmation: a new page (Lever's /thanks) or a thank-you text that was not on the page while you filled it
  // (a job description can say "thank you for your interest", so that phrase is not used at all)
  // =====================================================================================================

  const CONFIRM =
    /thanks? (you )?for (applying|your application|submitting)|application (has been |was |is )?(submitted|received|sent|complete)|we('ve| have) (received|got) your application|(successfully|been) submitted|successfully applied|your application (is|was) (on its way|in)|you('ve| have) (successfully )?applied|application submitted/gi;
  const confirmations = () => (pageText().match(CONFIRM) || []).length;
  const pageText = () => (document.body && document.body.innerText.slice(0, 20000)) || '';
  // Lever /thanks, SmartRecruiters /success (also .../confirmation), Greenhouse /confirmation, Zoho "Success".
  const confirmedPath = () =>
    /\/(thanks|thank-you|thankyou|confirmation|submitted|success|application-submitted)(\/|$|\?)/i.test(
      location.pathname,
    );
  // How many confirmation phrases the page had while you filled it: only a new one counts.
  let textBefore = 0;
  let fieldsBefore = 0;
  // Single-page forms (Ashby, Workable) swap the form for a message without a new page: the form is gone and no
  // field is marked invalid.
  // A form that only vanished is not proof: a multi-step form hides one step before the next shows (DataArt was logged
  // with half its form empty, 2026-12-19). It counts only with a success message on the page.
  const formGone = () =>
    fieldsBefore >= 3 &&
    visibleFields().length === 0 &&
    !deepAll(document, '[aria-invalid="true"]').some(visible) &&
    /thank|received|success|submitted|applied|we('ll| will) be in touch/i.test(pageText());
  // The employer turned the application away (Ramp's per-team limit, a duplicate): the form is gone, but nothing was sent.
  const REFUSED =
    /(couldn['’]?t|could not|unable to) submit your application|reached your application limit|not (eligible|able) to apply/i;
  const refused = () => REFUSED.test(pageText());
  // The employer already holds an application for this posting (Lever's /already-received): it is applied, so it is
  // logged as applied (C2 · OPS, and the duplicate check keeps RADAR from opening it again).
  const ALREADY =
    /already (applied|submitted an application)|application (was )?already (been )?(submitted|received)|\/already-received\b/i;
  const already = () => ALREADY.test(pageText()) || ALREADY.test(location.pathname);
  const confirmed = () => already() || (!refused() && (confirmedPath() || confirmations() > textBefore || formGone()));

  // =====================================================================================================
  // The panel (top frame only): shadow DOM, so the page's styles never touch it. Drag it by its header; ─ or a
  // double-click folds it. Each NEEDS YOU question has ✎: type the answer, RADAR fills it and remembers it.
  // =====================================================================================================

  const POS_KEY = 'radar-hud-pos';

  function mountHud(job) {
    // One panel per page: a host left behind by a copy that died without cleaning up goes first.
    for (const old of document.querySelectorAll('[data-radar-hud]')) old.remove();
    const host = document.createElement('div');
    // !important: a page rule that hides stray children of <html> cannot hide the panel.
    const PINNED = {
      position: 'fixed',
      'z-index': '2147483647',
      display: 'block',
      visibility: 'visible',
      opacity: '1',
    };
    host.style.cssText = 'all:initial;right:16px;bottom:16px;';
    const pin = () => {
      for (const [k, v] of Object.entries(PINNED))
        if (host.style.getPropertyValue(k) !== v || host.style.getPropertyPriority(k) !== 'important')
          host.style.setProperty(k, v, 'important');
    };
    pin();
    host.setAttribute('data-radar-hud', '');
    host.setAttribute('popover', 'manual');
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = `<style>
      :host{all:initial}[hidden]{display:none!important}
      .hud{position:relative;width:350px;max-width:calc(100vw - 32px);background:rgba(2,7,3,.95);border:1px solid rgba(0,255,65,.45);
        display:flex;flex-direction:column;max-height:max(50px,calc(100vh - var(--top,16px) - 16px));
        color:#d9ffe0;font:12px/1.55 "JetBrains Mono","Cascadia Code",Consolas,ui-monospace,monospace;overflow:hidden;
        box-shadow:0 0 0 1px rgba(0,0,0,.6),0 22px 70px rgba(0,0,0,.7),0 0 42px rgba(0,255,65,.16);backdrop-filter:blur(8px);
        transition:box-shadow .3s ease;animation:boot .7s steps(7) both,edge 3s ease-in-out .7s infinite}
      .hud.dragging{box-shadow:0 0 0 1px rgba(0,255,65,.7),0 28px 80px rgba(0,0,0,.75),0 0 60px rgba(0,255,65,.3);
        animation:jolt .18s steps(2) infinite}
      .hud:after{content:"";position:absolute;left:0;right:0;height:38px;top:-40px;pointer-events:none;z-index:2;
        background:linear-gradient(180deg,transparent,rgba(0,255,65,.09),transparent);animation:beam 3.4s linear infinite}
      .dragging:after{animation-duration:.7s}
      .dragging .title{animation:glitch .25s steps(1) infinite}
      .dragging .corner{border-color:#22D3EE}
      .trace{position:absolute;right:10px;bottom:4px;z-index:4;font-size:9px;letter-spacing:.14em;color:#22D3EE;opacity:0;transition:opacity .2s}
      .dragging .trace{opacity:1}
      .hex{flex:none;height:12px;overflow:hidden;font-size:9px;letter-spacing:.1em;color:rgba(0,255,65,.4);padding:0 10px;white-space:nowrap;
        border-bottom:1px solid rgba(0,255,65,.1)}
      .dragging .hex{color:#22D3EE}
      .hud:before{content:"";position:absolute;inset:0;pointer-events:none;z-index:2;
        background:repeating-linear-gradient(0deg,rgba(0,255,65,.035) 0 1px,transparent 1px 3px)}
      .corner{position:absolute;width:10px;height:10px;border:2px solid #00FF41;pointer-events:none;z-index:3}
      .c1{top:-1px;left:-1px;border-right:0;border-bottom:0}.c2{top:-1px;right:-1px;border-left:0;border-bottom:0}
      .c3{bottom:-1px;left:-1px;border-right:0;border-top:0}.c4{bottom:-1px;right:-1px;border-left:0;border-top:0}
      header{display:flex;align-items:center;gap:8px;padding:8px 10px;border-bottom:1px solid rgba(0,255,65,.18);position:relative;
        cursor:grab;user-select:none;touch-action:none}
      .dragging header{cursor:grabbing}
      header:after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,transparent,rgba(0,255,65,.10),transparent);
        transform:translateX(-100%);animation:scan 2.6s linear infinite;pointer-events:none}
      .ver{opacity:.55;font-size:10px;margin-left:4px}.hp{display:inline-block;width:7px;height:7px;border-radius:50%;margin-left:6px;background:#888}
      .dot{width:12px;height:12px;border-radius:50%;border:1px solid #00FF41;background:conic-gradient(from 0deg,rgba(0,255,65,.85),transparent 30%);
        animation:spin 1.6s linear infinite;flex:none}
      .title{letter-spacing:.28em;font-size:10px;color:#00FF41;animation:glitch 4s steps(1) infinite}
      .job{color:#8fae95;font-size:10px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;flex:1}
      .sig{display:flex;gap:2px;align-items:flex-end;height:10px}.sig i{width:2px;background:#00FF41;animation:sig 1.2s ease-in-out infinite}
      .sig i:nth-child(1){height:3px}.sig i:nth-child(2){height:6px;animation-delay:.15s}.sig i:nth-child(3){height:9px;animation-delay:.3s}
      .state{font-size:9px;letter-spacing:.2em;padding:1px 6px;border:1px solid currentColor;color:#FACC15;white-space:nowrap}
      .min{all:unset;cursor:pointer;color:#8fae95;display:grid;place-items:center;width:20px;height:20px;font-size:14px;line-height:1;
        transition:transform .35s ease,color .2s}
      .min:hover{color:#00FF41}.closed .min{transform:rotate(180deg)}
      .x{all:unset;box-sizing:border-box;cursor:pointer;flex:none;display:grid;place-items:center;width:20px;height:20px;margin-left:2px;
        border:1px solid rgba(143,174,149,.35);color:#8fae95;transition:color .15s,border-color .15s,background .15s,box-shadow .15s}
      .x svg{width:9px;height:9px;stroke:currentColor;stroke-width:2;stroke-linecap:square;transition:transform .2s ease}
      .x:hover,.x:focus-visible{color:#FF5555;border-color:#FF5555;background:rgba(255,85,85,.1);box-shadow:0 0 12px rgba(255,85,85,.35)}
      .x:hover svg{transform:rotate(90deg)}.x:active{background:rgba(255,85,85,.22)}.min:focus-visible{color:#00FF41}
      .swipe{--p:0;position:relative;flex:1;height:34px;border:1px solid rgba(0,255,65,.35);border-radius:999px;overflow:hidden;
        background:rgba(0,255,65,.04);touch-action:none;transition:border-color .3s}
      .swipe .trail{position:absolute;left:0;top:0;bottom:0;width:calc(var(--p)*100% + 30px);border-radius:999px;
        background:linear-gradient(90deg,rgba(0,255,65,.05),rgba(255,85,85,calc(.12 + var(--p)*.3)))}
      .swipe .chev{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;gap:5px;opacity:calc(1 - var(--p)*1.6)}
      .swipe .chev b{width:7px;height:7px;border-right:2px solid #00FF41;border-top:2px solid #00FF41;transform:rotate(45deg);
        animation:chev 1.4s ease-in-out infinite}
      .swipe .chev b:nth-child(2){animation-delay:.18s}.swipe .chev b:nth-child(3){animation-delay:.36s}
      .swipe .nest{position:absolute;right:5px;top:50%;width:24px;height:24px;margin-top:-12px;border-radius:50%;
        border:1.5px dashed rgba(255,85,85,.55);animation:spin 6s linear infinite}
      .swipe .knob{position:absolute;left:3px;top:3px;width:26px;height:26px;border-radius:50%;cursor:grab;z-index:2;
        background:radial-gradient(circle at 35% 30%,#7dffa0,#00FF41 60%,#00b82f);box-shadow:0 0 14px rgba(0,255,65,.55);
        transition:transform .45s cubic-bezier(.34,1.56,.64,1),background .3s,box-shadow .3s;animation:bob 2.2s ease-in-out infinite}
      .swipe.held .knob{cursor:grabbing;transition:background .3s,box-shadow .3s;animation:none}
      .swipe .knob:focus-visible{outline:2px solid #fff;outline-offset:2px}
      .swipe .eye{position:absolute;top:9px;width:4px;height:5px;border-radius:50%;background:#032b0d;animation:blink 3.4s infinite}
      .swipe .eye:nth-child(1){left:7px}.swipe .eye:nth-child(2){right:7px}
      .swipe .mouth{position:absolute;left:50%;top:15px;width:8px;height:4px;margin-left:-4px;border:2px solid #032b0d;
        border-top:0;border-radius:0 0 8px 8px;transition:all .3s}
      .swipe.sleepy .knob{background:radial-gradient(circle at 35% 30%,#ffb3b3,#FF5555 60%,#c22);box-shadow:0 0 16px rgba(255,85,85,.6)}
      .swipe.sleepy .eye{height:1.5px;top:11px;animation:none}
      .swipe.sleepy .mouth{width:4px;height:4px;margin-left:-2px;border:2px solid #3a0606;border-radius:50%}
      .swipe.gone{border-color:#FF5555}.swipe.gone .knob{animation:pop .38s ease forwards}
      @keyframes chev{0%,100%{opacity:.2;transform:rotate(45deg) translate(-2px,2px)}50%{opacity:1;transform:rotate(45deg) translate(1px,-1px)}}
      @keyframes bob{0%,100%{margin-top:0}50%{margin-top:-2px}}
      @keyframes blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
      @keyframes pop{60%{scale:1.35}100%{scale:0;opacity:0}}
      button.quit{display:flex;align-items:center;justify-content:center;gap:8px;border-color:rgba(255,85,85,.45);color:#ff8a8a}
      button.quit svg{width:9px;height:9px;stroke:currentColor;stroke-width:2}
      button.quit:hover{background:rgba(255,85,85,.1);color:#FF5555;border-color:#FF5555}
      .fold{display:grid;grid-template-rows:1fr;min-height:0;transition:grid-template-rows .38s cubic-bezier(.2,.8,.2,1),opacity .3s ease}
      .closed .fold{grid-template-rows:0fr;opacity:0}
      /* Folded, the whole panel shrinks to its title bar, so it no longer covers the page's own Next or Submit. */
      .hud.closed{width:250px}.closed .hex,.closed .job,.closed .sig{display:none}
      /* Never taller than the window: on a short screen the log and NEEDS YOU scroll, the header and SUBMIT stay. */
      .fold>div,.body,.needs{display:flex;flex-direction:column;min-height:0}
      .fold>div{overflow:hidden}
      .body{padding:8px 10px 10px;position:relative}.log{min-height:60px;max-height:200px;overflow:auto;scrollbar-width:thin}
      /* With questions open the log gives its room to them, so every open question shows at once. It used to keep
         200 px while the list shrank to a single row. */
      .asking .log{min-height:22px;max-height:66px}
      .list{overflow:auto;scrollbar-width:thin;min-height:58px}
      .list>div{border-left:2px solid rgba(250,204,21,.45);padding:1px 0 1px 8px;margin:0 0 7px}
      .line{white-space:pre-wrap;word-break:break-word;animation:in .25s ease}.tag{color:#6b8f73}
      .ok{color:#00FF41}.ai{color:#22D3EE}.you{color:#FACC15}.err{color:#FF5555}.dim{color:#6b8f73}
      .needs{margin-top:8px;border-top:1px dashed rgba(250,204,21,.35);padding-top:6px}
      .needs b{display:block;font-weight:600;font-size:10px;letter-spacing:.22em;color:#FACC15;margin-bottom:3px}
      .jump{all:unset;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:3;width:100%;box-sizing:border-box;cursor:pointer;color:#f5f0c8;padding:2px 0;overflow:hidden;word-break:break-word;
        /* When the list has to scroll, a question's label stays over its own box until both have left: a box is
           never in view under the label of the question above it (Bridgeway, 2026-12-19). */
        position:sticky;top:0;z-index:1;background:#020703}
      .jump:hover{color:#FACC15}
      .answer input:focus{border-color:#FACC15;box-shadow:0 0 12px rgba(250,204,21,.35)}
      .answer{display:flex;gap:6px;margin:4px 0 2px;animation:in .2s ease}
      .answer input{all:unset;flex:1;min-width:0;border:1px solid rgba(250,204,21,.5);padding:4px 6px;color:#fff8d6;background:rgba(250,204,21,.05)}
      .answer button{all:unset;cursor:pointer;background:#FACC15;color:#000;font-weight:700;padding:0 8px;font-size:10px;letter-spacing:.12em}
      .row{display:flex;gap:6px;margin-top:10px}
      button.btn{all:unset;flex:1;text-align:center;cursor:pointer;padding:7px 6px;font-size:10px;font-weight:700;letter-spacing:.18em;
        border:1px solid rgba(0,255,65,.5);color:#00FF41;transition:background .2s}
      button.btn:hover{background:rgba(0,255,65,.1)}
      button.go{background:#00FF41;color:#000;border-color:#00FF41}button.go:hover{background:#33ff66}
      .note{margin-top:7px;color:#6b8f73;font-size:10px}
      .done{font-size:15px;font-weight:800;letter-spacing:.08em;color:#00FF41;text-shadow:0 0 18px rgba(0,255,65,.6);margin:6px 0}
      @keyframes spin{to{transform:rotate(360deg)}}@keyframes scan{to{transform:translateX(100%)}}
      @keyframes sig{50%{opacity:.25}}@keyframes in{from{opacity:0;transform:translateY(3px)}}
      @keyframes boot{0%{clip-path:inset(0 0 100% 0);filter:brightness(3)}60%{clip-path:inset(0 0 30% 0)}100%{clip-path:inset(0);filter:none}}
      @keyframes edge{50%{border-color:rgba(0,255,65,.85)}}@keyframes beam{to{top:100%}}
      @keyframes jolt{0%{transform:translate(1px,0);filter:drop-shadow(-2px 0 rgba(255,42,109,.5))}
        100%{transform:translate(-1px,0);filter:drop-shadow(2px 0 rgba(34,211,238,.5))}}
      @keyframes glitch{0%,96%{text-shadow:none}97%{text-shadow:-2px 0 #FF2A6D,2px 0 #22D3EE}98%{text-shadow:2px 0 #FF2A6D,-2px 0 #22D3EE}}
      .arm{position:fixed;inset:0;z-index:9;display:grid;place-items:center start;padding:0 20px;pointer-events:none;font:12px/1.55 "JetBrains Mono","Cascadia Code",Consolas,ui-monospace,monospace}
      .arm>div{position:relative;width:330px;max-width:calc(100vw - 32px);border:1px solid #FF2A6D;background:rgba(10,2,5,.96);padding:18px;
        text-align:center;box-shadow:0 0 60px rgba(255,42,109,.35);pointer-events:auto;
        animation:armIn .62s cubic-bezier(.2,.9,.25,1.1) both,breathe 1.1s ease-in-out .7s infinite alternate}
      .arm>div:before{content:"";position:absolute;inset:0;pointer-events:none;
        background:repeating-linear-gradient(0deg,rgba(255,255,255,.03) 0 1px,transparent 1px 3px)}
      .arm>div:after{content:"";position:absolute;left:0;right:0;top:0;height:2px;pointer-events:none;opacity:0;
        background:linear-gradient(90deg,transparent,#FF2A6D,#fff,#FF2A6D,transparent);animation:sweep .7s .45s ease-in-out both}
      .arm .corner{animation:lock .4s .4s cubic-bezier(.3,1.6,.5,1) both}
      .arm .c1{--x:-18px;--y:-18px}.arm .c2{--x:18px;--y:-18px}.arm .c3{--x:-18px;--y:18px}.arm .c4{--x:18px;--y:18px}
      .arm b{display:block;font-size:10px;letter-spacing:.32em;color:#FF2A6D;animation:type .5s steps(28) .3s both,glitch 1s steps(1) infinite}
      .arm .t{font-size:58px;font-weight:800;line-height:1.1;margin:8px 0 2px;color:#fff;text-shadow:0 0 24px rgba(255,42,109,.8);
        animation:numIn .5s .38s cubic-bezier(.2,1.4,.4,1) both}
      .arm .t.tick{animation:tick .35s cubic-bezier(.2,1.6,.4,1)}
      .arm .bar{height:3px;background:#FF2A6D;box-shadow:0 0 12px #FF2A6D;margin:10px 0 14px;transform-origin:left;animation:drain 5s linear forwards}
      .arm .j{font-size:10px;color:#c9a3ae;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;animation:rise .4s .5s both}
      .arm>div{pointer-events:auto;cursor:grab;touch-action:none;transition:scale .18s cubic-bezier(.2,.9,.3,1.2),box-shadow .18s}
      .arm.grab>div{cursor:grabbing;scale:1.035;box-shadow:0 0 0 1px #FF2A6D,0 30px 90px rgba(0,0,0,.8),0 0 70px rgba(255,42,109,.45)}
      .arm.grab .t{animation:glitch .25s steps(1) infinite}
      .arm button{cursor:pointer}
      .arm .row{margin-top:0}.arm button.go{background:#FF2A6D;border-color:#FF2A6D;color:#000}
      .arm .row .btn{animation:rise .35s .55s both}.arm .row .btn+.btn{animation-delay:.62s}.arm .row .btn+.btn+.btn{animation-delay:.69s}
      .arm .track{height:3px;background:rgba(255,42,109,.18);margin:10px 0 14px}
      .arm .fill{display:block;height:100%;width:100%;background:#FF2A6D;box-shadow:0 0 12px #FF2A6D;transition:width .1s linear}
      .arm.fire>div,.arm.shatter>div{pointer-events:none}
      .arm.fire>div{animation:fire .42s cubic-bezier(.6,0,.9,.4) forwards}
      .arm.shatter>div{animation:shatter .55s forwards}
      .ring{position:fixed;width:40px;height:40px;margin:-20px 0 0 -20px;border:2px solid #FF2A6D;border-radius:50%;pointer-events:none;
        box-shadow:0 0 18px #FF2A6D,inset 0 0 12px #FF2A6D;animation:ring .6s .18s ease-out both}
      @keyframes armIn{0%{opacity:0;transform:translateX(-110%) scaleY(.02);filter:brightness(4)}
        40%{opacity:1;transform:translateX(0) scaleY(.02);filter:brightness(4)}65%{transform:translateX(0) scaleY(1.12);filter:brightness(1.6)}
        82%{transform:translateX(0) scaleY(.95)}100%{transform:translateX(0) scaleY(1);filter:none}}
      @keyframes breathe{to{box-shadow:0 0 90px rgba(255,42,109,.55)}}
      @keyframes sweep{0%{top:0;opacity:0}15%,85%{opacity:1}100%{top:100%;opacity:0}}
      @keyframes lock{from{opacity:0;transform:translate(var(--x),var(--y)) scale(1.8)}}
      @keyframes type{from{clip-path:inset(0 100% 0 0)}to{clip-path:inset(0)}}
      @keyframes numIn{from{opacity:0;transform:scale(2.4);filter:blur(10px)}}
      @keyframes tick{from{transform:scale(1.3);text-shadow:0 0 40px #FF2A6D,0 0 4px #fff}}
      @keyframes rise{from{opacity:0;transform:translateY(8px)}}
      @keyframes drain{to{transform:scaleX(0)}}
      @keyframes fire{25%{transform:scale(1.04,1.04);filter:brightness(2.5)}55%{transform:scale(1,.02);filter:brightness(4)}
        100%{transform:scale(0,.02);filter:brightness(5);opacity:0}}
      @keyframes ring{from{transform:scale(.1);opacity:1}to{transform:scale(10);opacity:0}}
      @keyframes shatter{0%{animation-timing-function:steps(1)}
        8%{clip-path:inset(12% 0 55% 0);transform:translateX(-14px) scaleY(1);filter:hue-rotate(205deg) brightness(1.6);animation-timing-function:steps(1)}
        16%{clip-path:inset(62% 0 6% 0);transform:translateX(18px) scaleY(1);animation-timing-function:steps(1)}
        24%{clip-path:inset(30% 0 40% 0);transform:translateX(-9px) scaleY(1);filter:hue-rotate(205deg) brightness(1.6) drop-shadow(3px 0 #22D3EE);animation-timing-function:steps(1)}
        32%{clip-path:inset(0 0 74% 0);transform:translateX(24px) scaleY(1);animation-timing-function:steps(1)}
        40%{clip-path:inset(80% 0 0 0);transform:translateX(-26px) scaleY(1);animation-timing-function:steps(1)}
        50%{clip-path:inset(44% 0 44% 0);transform:translateX(30px) scaleY(.7);opacity:1;filter:hue-rotate(205deg) brightness(1.6);animation-timing-function:cubic-bezier(.5,0,1,.5)}
        100%{clip-path:inset(50% 0 50% 0);transform:translateX(-150%) scaleY(.2);opacity:0;filter:hue-rotate(205deg) brightness(1.6)}}
      .fuse .row{display:flex;gap:6px}.fuse .row .btn{flex:1;padding-left:4px;padding-right:4px}
      /* Held pauses only the looping glow and glitch: a card that opens held (REVIEW BEFORE SEND) still boots in. */
      .fuse.held>div{border-color:#00FF41;animation-play-state:running,paused}
      .fuse.held .t{color:#8a8a8a;text-shadow:none}.fuse.held b{color:#00FF41;animation-play-state:running,paused}
      .fuse.held .fill{background:#555;box-shadow:none}
      @media (max-width:760px){.arm{place-items:end center;padding:0 0 12px}}
      .bye{pointer-events:none;transform-origin:50% 50%;animation:powerdown .85s cubic-bezier(.7,0,.3,1) forwards}
      .bye .state{color:#FF5555}.bye .title{color:#FF5555;animation:glitch .2s steps(1) infinite}
      .bye:before{content:"";position:absolute;inset:0;z-index:5;pointer-events:none;
        background:radial-gradient(ellipse at center,rgba(255,255,255,.9),rgba(0,255,65,.4) 40%,transparent 70%);opacity:0;animation:flash .85s ease forwards}
      @keyframes powerdown{
        0%{transform:none;filter:none}
        8%{transform:translate(3px,0) skewX(-4deg);filter:drop-shadow(-3px 0 rgba(255,42,109,.7)) drop-shadow(3px 0 rgba(34,211,238,.7))}
        16%{transform:translate(-3px,0) skewX(4deg)}
        24%{transform:none;filter:brightness(1.4)}
        55%{transform:scale(1,.008);filter:brightness(3)}
        78%{transform:scale(.02,.008);filter:brightness(4);opacity:1}
        100%{transform:scale(0,0);filter:brightness(5);opacity:0}}
      @keyframes flash{0%,30%{opacity:0}55%{opacity:1}100%{opacity:0}}
      /* A phone-width window: the panel is a sheet across the bottom, at most 60% of the screen high. It still moves up
         past the page's Submit, and folds to its title bar. */
      @media (max-width:480px){:host{left:0!important;right:0!important}
        .hud,.hud.closed{width:100vw;max-width:100vw;max-height:min(60vh,calc(100vh - var(--top,16px) - 16px));
          border-left:0;border-right:0;border-radius:14px 14px 0 0}}
      @media (prefers-reduced-motion: reduce){*{animation:none!important;transition:none!important}}
    </style>
    <section class="hud" role="status" aria-live="polite">
      <i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i>
      <header title="Drag to move · double-click to fold"><span class="dot"></span><span class="title">RADAR://FILL</span><span class="ver"></span><i class="hp" title="checking…"></i>
        <span class="job"></span><span class="sig" aria-hidden="true"><i></i><i></i><i></i></span>
        <span class="state">ARMED</span><button class="min" title="Fold / unfold" aria-label="Fold or unfold">▾</button>
        <button class="x" data-act="close" title="Close RADAR on this tab" aria-label="Close RADAR on this tab"><svg viewBox="0 0 10 10" aria-hidden="true"><path d="M1 1l8 8M9 1l-8 8"/></svg></button></header>
      <div class="hex" aria-hidden="true"></div><span class="trace" aria-hidden="true"></span>
      <div class="fold"><div><div class="body"><div class="log"></div>
        <div class="needs" hidden><b>NEEDS YOU · TYPE HERE, RADAR LEARNS</b><div class="list"></div></div>
        <div class="row"><button class="btn" data-act="submit">▼ SUBMIT</button><button class="btn go" data-act="sent">✓ I SUBMITTED IT</button></div>
        <div class="row after" hidden><div class="swipe"><i class="trail"></i><span class="chev" aria-hidden="true"><b></b><b></b><b></b></span>
          <span class="knob" role="button" tabindex="0" aria-label="Swipe right to close RADAR on this tab"><i class="eye"></i><i class="eye"></i><i class="mouth"></i></span>
          <span class="nest" aria-hidden="true"></span><button data-act="close" hidden></button></div></div>
        <div class="note">Once every field is filled, a 60 s fuse sends it. Hold it any time to review.</div></div></div></div>
    </section>`;
    // The panel is put back the moment the page takes it away, not on a timer (a hidden tab runs timers once a
    // minute): apps that render the whole document again drop nodes they did not make (Greenhouse's Remix,
    // SmartRecruiters' Angular), a page script or rule can hide it, and a page's own dialog can open over it. It sits
    // in the browser's top layer, so no z-index, transform or overlay of the page puts it out of sight.
    const watch = new MutationObserver(() => ensure());
    const observe = () => {
      watch.disconnect();
      watch.observe(document, { childList: true });
      watch.observe(document.documentElement, { childList: true });
      watch.observe(host, { attributes: true, attributeFilter: ['style', 'hidden', 'popover', 'class'] });
    };
    function ensure() {
      if (OFF) return;
      if (host.parentNode !== document.documentElement) {
        document.documentElement.appendChild(host);
        observe(); // <html> itself may be a new node
      }
      if (host.hidden) host.hidden = false;
      if (host.getAttribute('popover') !== 'manual') host.setAttribute('popover', 'manual');
      pin();
      try {
        if (!host.matches(':popover-open')) host.showPopover();
      } catch {
        // a browser without the top layer: the z-index above still holds
      }
    }
    ensure();
    observe();
    // Dragged, or still in its corner? Its inline style opens with all:initial, so style.left reads "initial" on a
    // panel nobody moved: taking that for a dragged spot sent it to the top left, with no height limit, on every
    // resize and every time its tab was shown.
    const dragged = () => parseFloat(host.style.left) >= 0;
    // A tab opened behind others is laid out when you first look at it: the panel is checked again then.
    const shown = () => {
      if (document.hidden) return;
      ensure();
      if (dragged()) place(parseFloat(host.style.left), parseFloat(host.style.top));
    };
    document.addEventListener('visibilitychange', shown);
    addEventListener('pageshow', shown);
    // Never over the form's own Next or Submit (SmartRecruiters keeps Next at the bottom right, under the panel's
    // corner): a panel you have not dragged moves up above that button, or to its left when there is no room above.
    const keepClear = () => {
      if (OFF || dragged() || document.hidden) return;
      // Looked up once a second at most: a scroll asks on every frame.
      if (Date.now() - pressAt > 1000) [press, pressAt] = [submitButton(), Date.now()];
      const b = press && press.isConnected ? press : null;
      const r = b && visible(b) ? b.getBoundingClientRect() : null;
      const p = hud.getBoundingClientRect();
      const home = { left: innerWidth - 16 - p.width, top: innerHeight - 16 - p.height };
      const over =
        r && r.bottom > home.top && r.top < innerHeight - 16 && r.right > home.left && r.left < innerWidth - 16;
      const up = over && r.top - 12 - p.height >= 8;
      const bottom = up ? innerHeight - r.top + 12 + 'px' : '16px';
      const right = over && !up && r.left - 12 - p.width >= 8 ? innerWidth - r.left + 12 + 'px' : '16px';
      if (host.style.bottom !== bottom) host.style.bottom = bottom;
      if (host.style.right !== right) host.style.right = right;
    };
    let press = null;
    let pressAt = 0;
    let clearing = 0;
    const clearSoon = () => (clearing ||= requestAnimationFrame(() => ((clearing = 0), keepClear())));
    addEventListener('scroll', clearSoon, { passive: true, capture: true });
    addEventListener('resize', clearSoon);
    const $ = (s) => root.querySelector(s);
    // Version, and a health dot: green when this script, the RADAR server and your sign-in all answer.
    $('.ver').textContent = 'v' + chrome.runtime.getManifest().version;
    const health = async () => {
      const h = (await ask({ type: 'health' })) || { ok: false, why: 'the extension worker did not answer' };
      $('.hp').style.background = h.ok ? '#00FF41' : '#FF5555';
      $('.hp').title = h.ok ? 'RADAR server reachable, signed in' : h.why;
    };
    health();
    const healthTimer = setInterval(health, 60_000);
    offHooks.push(() => clearInterval(healthTimer));
    const hud = $('.hud');
    let stopFuse = null;
    let fusing = null; // set while a fuse card is up: brings it into view
    // The armed card (ZERO-DAY's countdown, HACK's fuse) sits at the side: the form stays in view and editable.
    // Each new second punches in.
    const tickTo = (el, text) => {
      if (el.textContent === String(text)) return;
      el.textContent = text;
      el.classList.remove('tick');
      void el.offsetWidth; // restarts the punch
      el.classList.add('tick');
    };
    // The armed card moves where you drag it, like the panel: it follows the pointer 1:1, stretches a little past
    // the screen edge, and on release carries its throw and springs to rest inside the screen. The spot is remembered.
    const ARM_KEY = 'radar:arm-pos';
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const draggable = (box) => {
      const card = box.firstElementChild;
      let x = 0;
      let y = 0;
      let raf = 0;
      try {
        ({ x = 0, y = 0 } = JSON.parse(localStorage.getItem(ARM_KEY) || '{}'));
      } catch {
        // the default spot
      }
      const set = () => (card.style.translate = `${x}px ${y}px`);
      // How far the card may go each way from where the layout puts it. Offsets, not the drawn box: the card is
      // measured the moment it opens, while its boot-in still slides it 110% to the left.
      const room = () => {
        const o = box.getBoundingClientRect();
        const [l, t] = [o.left + card.offsetLeft, o.top + card.offsetTop];
        return {
          x0: 8 - l,
          x1: innerWidth - 8 - l - card.offsetWidth,
          y0: 8 - t,
          y1: innerHeight - 8 - t - card.offsetHeight,
        };
      };
      const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
      // Past an edge it gives less and less, never more than 80px (a rubber band, not a wall).
      const give = (d) => 80 * (1 - Math.exp(-d / 250));
      const stretch = (v, lo, hi) => (v < lo ? lo - give(lo - v) : v > hi ? hi + give(v - hi) : v);
      let b;
      // On screen when it opens, and again whenever the window shrinks.
      const fit = () => {
        if (!box.isConnected) return removeEventListener('resize', fit);
        cancelAnimationFrame(raf);
        b = room();
        [x, y] = [clamp(x, b.x0, b.x1), clamp(y, b.y0, b.y1)];
        // Not over the form's own Next or Submit either: the card moves up above it.
        const press = submitButton();
        const r = press && visible(press) ? press.getBoundingClientRect() : null;
        const o = box.getBoundingClientRect();
        const [l, t] = [o.left + card.offsetLeft + x, o.top + card.offsetTop + y];
        if (r && r.right > l && r.left < l + card.offsetWidth && r.bottom > t && r.top < t + card.offsetHeight)
          y = clamp(y - (t + card.offsetHeight - r.top + 12), b.y0, b.y1);
        set();
      };
      fit();
      addEventListener('resize', fit);
      card.addEventListener('pointerdown', (e) => {
        if (e.target.closest('button') || e.button > 0) return;
        cancelAnimationFrame(raf);
        b = room();
        card.setPointerCapture(e.pointerId);
        box.classList.add('grab');
        const [sx, sy] = [e.clientX - x, e.clientY - y];
        let [vx, vy, lt] = [0, 0, e.timeStamp];
        const move = (m) => {
          const dt = Math.max(1, m.timeStamp - lt);
          const [nx, ny] = [stretch(m.clientX - sx, b.x0, b.x1), stretch(m.clientY - sy, b.y0, b.y1)];
          // Smoothed velocity in px/ms, so one jittery frame does not decide the throw.
          vx = vx * 0.6 + ((nx - x) / dt) * 0.4;
          vy = vy * 0.6 + ((ny - y) / dt) * 0.4;
          [x, y, lt] = [nx, ny, m.timeStamp];
          set();
        };
        const up = () => {
          card.removeEventListener('pointermove', move);
          box.classList.remove('grab');
          // Where the throw would carry it, kept on screen.
          const tx = clamp(calm ? x : x + vx * 160, b.x0, b.x1);
          const ty = clamp(calm ? y : y + vy * 160, b.y0, b.y1);
          try {
            localStorage.setItem(ARM_KEY, JSON.stringify({ x: tx, y: ty }));
          } catch {
            // not remembered: fine
          }
          if (calm) return (([x, y] = [tx, ty]), set());
          // A spring (stiffness 320, damping 28) that starts with the release velocity.
          let [px, py] = [vx * 1000, vy * 1000];
          let t0 = performance.now();
          const step = (now) => {
            const dt = Math.min(0.032, (now - t0) / 1000);
            t0 = now;
            px += (-320 * (x - tx) - 28 * px) * dt;
            py += (-320 * (y - ty) - 28 * py) * dt;
            x += px * dt;
            y += py * dt;
            set();
            if (Math.abs(x - tx) + Math.abs(y - ty) > 0.4 || Math.abs(px) + Math.abs(py) > 8)
              raf = requestAnimationFrame(step);
            else (([x, y] = [tx, ty]), set());
          };
          raf = requestAnimationFrame(step);
        };
        card.addEventListener('pointermove', move);
        card.addEventListener('pointerup', up, { once: true });
        card.addEventListener('pointercancel', up, { once: true });
      });
    };
    // It leaves the way it ended: 'go' collapses to a line and fires a shockwave, FREEZE or ABORT glitches it apart.
    const leave = (box, how) => {
      if (how === 'go') {
        const r = box.firstElementChild.getBoundingClientRect();
        const ring = document.createElement('i');
        ring.className = 'ring';
        ring.style.left = r.left + r.width / 2 + 'px';
        ring.style.top = r.top + r.height / 2 + 'px';
        box.appendChild(ring);
      }
      box.classList.add(how === 'go' ? 'fire' : 'shatter');
      setTimeout(() => box.remove(), still ? 0 : 800);
    };
    // Swipe to close: drag the little face to the nest on the right. Let go early and it springs back; Enter works too.
    {
      const track = $('.swipe');
      const knob = $('.knob');
      let start = 0;
      let x = 0;
      const max = () => track.clientWidth - knob.offsetWidth - 6;
      const set = (v) => {
        x = Math.max(0, Math.min(max(), v));
        const p = x / (max() || 1);
        knob.style.transform = `translateX(${x}px) rotate(${p * 360}deg)`;
        track.style.setProperty('--p', p.toFixed(3));
        track.classList.toggle('sleepy', p > 0.7);
      };
      const done = () => {
        track.classList.add('gone');
        set(max());
        setTimeout(() => $('.swipe [data-act="close"]').click(), 380);
      };
      knob.addEventListener('pointerdown', (e) => {
        if (track.classList.contains('gone')) return;
        e.stopPropagation(); // the header drag must not take it
        knob.setPointerCapture(e.pointerId);
        start = e.clientX - x;
        track.classList.add('held');
      });
      knob.addEventListener('pointermove', (e) => track.classList.contains('held') && set(e.clientX - start));
      const release = () => {
        if (!track.classList.contains('held')) return;
        track.classList.remove('held');
        if (x / (max() || 1) > 0.85) return done();
        set(0);
      };
      knob.addEventListener('pointerup', release);
      knob.addEventListener('pointercancel', release);
      knob.addEventListener('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), done()));
    }
    $('.job').textContent = job;
    // A running packet stream under the header; it races while the panel is dragged.
    const hexLine = () =>
      Array.from({ length: 24 }, () => ((Math.random() * 256) | 0).toString(16).padStart(2, '0')).join(' ');
    let tick = 0;
    const hex = setInterval(() => {
      if (hud.classList.contains('dragging') || ++tick % 4 === 0) $('.hex').textContent = hexLine();
    }, 90);
    // Switched off: a burning fuse goes out (it never sends), and the panel leaves for good.
    offHooks.push(() => {
      if (stopFuse) stopFuse();
      watch.disconnect();
      document.removeEventListener('visibilitychange', shown);
      removeEventListener('pageshow', shown);
      removeEventListener('scroll', clearSoon, { capture: true });
      removeEventListener('resize', clearSoon);
      clearInterval(hex);
      // The panel powers down like an old monitor: a glitch, a collapse to one bright line, then a dot that fades.
      if (matchMedia('(prefers-reduced-motion: reduce)').matches) return host.remove();
      $('.title').textContent = 'RADAR://OFFLINE';
      $('.state').textContent = 'SIGNAL LOST';
      hud.classList.add('bye');
      setTimeout(() => host.remove(), 900);
    });

    // Fold and unfold, smoothly (the body's row height animates to 0).
    const fold = () => hud.classList.toggle('closed');
    $('.min').addEventListener('click', (e) => {
      e.stopPropagation();
      fold();
    });
    $('header').addEventListener('dblclick', fold);

    // Drag by the header; the spot is remembered for this site and kept on screen.
    const place = (left, top) => {
      const r = hud.getBoundingClientRect();
      // Never past the left or top edge: a window with no size yet (a tab behind others, a minimised window) put the
      // panel at a negative offset, off screen, and nothing brought it back.
      const x = Math.max(8, Math.min(left, innerWidth - r.width - 8));
      const y = Math.max(8, Math.min(top, innerHeight - 48));
      Object.assign(host.style, { left: x + 'px', top: y + 'px', right: 'auto', bottom: 'auto' });
      host.style.setProperty('--top', y + 'px'); // its height fits the room below, so SUBMIT stays on screen
      return { x, y };
    };
    try {
      const saved = JSON.parse(localStorage.getItem(POS_KEY) || 'null');
      if (saved) requestAnimationFrame(() => place(saved.x, saved.y));
    } catch {
      // no storage on this page: the default corner
    }
    // A dragged panel stays reachable when the window shrinks (snapped to half the screen, a smaller laptop).
    addEventListener('resize', () => dragged() && place(parseFloat(host.style.left), parseFloat(host.style.top)));
    $('header').addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      const r = host.getBoundingClientRect();
      const dx = e.clientX - r.left;
      const dy = e.clientY - r.top;
      hud.classList.add('dragging');
      $('header').setPointerCapture(e.pointerId);
      let last = null;
      const move = (m) => {
        last = place(m.clientX - dx, m.clientY - dy);
        $('.trace').textContent = `TRACE ${last.x | 0}:${last.y | 0}`;
      };
      const up = () => {
        hud.classList.remove('dragging');
        $('header').removeEventListener('pointermove', move);
        if (last)
          try {
            localStorage.setItem(POS_KEY, JSON.stringify(last));
          } catch {
            // not remembered: fine
          }
      };
      $('header').addEventListener('pointermove', move);
      $('header').addEventListener('pointerup', up, { once: true });
    });
    // The log gives room to NEEDS YOU on a short screen: its newest line stays in view as it shrinks.
    new ResizeObserver(() => ($('.log').scrollTop = $('.log').scrollHeight)).observe($('.log'));

    let teach = null; // set by the run: (question, answer, el) => void
    let mirror = null; // set by the run: (el, text) => void, each keystroke
    let pendingNeeds = null;
    const lastLine = { key: '', at: 0 };
    const api = {
      job: (text) => ($('.job').textContent = text),
      async log(tag, text, tone = 'ok') {
        // The same line twice in a row within a minute says nothing new ("4 more fields filled on this step" loop).
        const key = tag + text;
        if (key === lastLine.key && Date.now() - lastLine.at < 60_000) return;
        Object.assign(lastLine, { key, at: Date.now() });
        const line = document.createElement('div');
        line.className = 'line';
        line.append(Object.assign(document.createElement('span'), { className: 'tag', textContent: `[${tag}]` }), ' ');
        line.append(Object.assign(document.createElement('span'), { className: tone }));
        $('.log').appendChild(line);
        $('.log').scrollTop = $('.log').scrollHeight;
        const out = line.lastElementChild;
        if (!still)
          for (let i = 0; i < text.length; i += 3) {
            out.textContent = text.slice(0, i);
            await sleep(9);
          }
        out.textContent = text;
        $('.log').scrollTop = $('.log').scrollHeight; // a line that wrapped while typing pushed the newest one down
      },
      /** A status line that changes in place (no stale "answering…" left behind): returns set(text, tone). */
      live(tag, text, tone = 'ai') {
        const line = document.createElement('div');
        line.className = 'line';
        line.append(Object.assign(document.createElement('span'), { className: 'tag', textContent: `[${tag}]` }), ' ');
        line.append(document.createElement('span'));
        $('.log').appendChild(line);
        $('.log').scrollTop = $('.log').scrollHeight;
        const set = (t, k = tone) => {
          line.lastElementChild.className = k;
          line.lastElementChild.textContent = t;
        };
        set(text);
        return set;
      },
      state(label, color = '#FACC15') {
        $('.state').textContent = label;
        $('.state').style.color = color;
      },
      onTeach: (fn) => (teach = fn),
      onMirror: (fn) => (mirror = fn),
      // Every question you owe gets its own box: what you type goes straight into the form's field (text fields
      // live, as you type), and Enter or leaving the box teaches RADAR the answer for every later form.
      keepClear,
      needs(list) {
        // Not while you are typing in a box: the list waits until you leave it.
        if (root.activeElement && root.activeElement.closest('.list')) return (pendingNeeds = list);
        pendingNeeds = null;
        $('.needs').hidden = !list.length;
        hud.classList.toggle('asking', !!list.length);
        $('.list').replaceChildren(
          ...list.map(({ label, el }) => {
            const item = document.createElement('div');
            const jump = document.createElement('button');
            jump.className = 'jump';
            // A box to tick (a consent, a declaration) is yours to tick in the form: no answer box (DataArt, 2026-12-19).
            const tick = !!el && el.type === 'checkbox';
            jump.textContent = (tick ? '☐ yours to tick: ' : '⤷ ') + label;
            jump.title = label + ' · click to go to this question in the form';
            if (el)
              jump.addEventListener('click', () => {
                el.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
                glow(el, '250,204,21');
              });
            const box = document.createElement('form');
            box.className = 'answer';
            box.innerHTML =
              '<input autocomplete="off" spellcheck="false" aria-autocomplete="none" data-lpignore="true" data-1p-ignore data-form-type="other" placeholder="type here: fills the form, RADAR remembers"><button type="submit">↵</button>';
            const input = box.querySelector('input');
            // The box says which question it answers, for a screen reader and for a tool that types for you: a box read
            // as a bare "textbox" took the answer meant for the question under it (Bridgeway, 2026-12-19).
            input.setAttribute('aria-label', 'Answer to: ' + label);
            // Chrome keys its saved entries on a field's name and does not always honour autocomplete="off": a fresh
            // name per box leaves it nothing to offer.
            input.name = 'radar-teach-' + Math.random().toString(36).slice(2, 10);
            // Browser autofill never counts. On 8 Dec 2026 it put "RADAR" in every box, the boxes copied it into the form
            // and the fuse armed. Typing, pasting and dictation arrive as InputEvents with an inputType; autofill arrives
            // as a bare "input" Event and marks the box :autofill, so it is wiped at once.
            const autofilled = () => {
              try {
                return input.matches(':autofill');
              } catch {
                return input.matches(':-webkit-autofill');
              }
            };
            input.addEventListener('input', (e) => {
              if (!e.isTrusted) return; // a tool answering for you: saved on its change event
              if (!e.inputType || autofilled()) return void (input.value = '');
              if (mirror && !radarPreflight.isPanelText(input.value)) mirror(el, input.value);
            });
            let taught = '';
            // Saved on change, on leaving the box and on Enter, once per answer. Only Enter used to save what a tool set in
            // the box, and Sigmoid's answers were lost (2026-12-19).
            const commit = () => {
              const value = input.value.trim();
              if (autofilled() || !value || value === taught || !teach) return;
              if (radarPreflight.isPanelText(value)) return;
              taught = value;
              teach(label, value, el);
            };
            input.addEventListener('change', commit);
            box.addEventListener('submit', (e) => {
              e.preventDefault();
              commit();
              input.blur(); // focus leaving the list lets it redraw at once
            });
            input.addEventListener('blur', () => {
              commit();
              setTimeout(() => pendingNeeds && api.needs(pendingNeeds), 0);
            });
            // A remembered answer to confirm: one tap puts it in the box, fills the form and keeps it.
            const hint = !tick && suggestions.get(norm(label));
            if (hint) {
              const use = document.createElement('button');
              use.type = 'button';
              use.className = 'jump';
              use.textContent = '✓ use from memory: ' + hint.slice(0, 120);
              use.title = 'Your answer on an earlier form to a question worded like this one';
              use.addEventListener('click', () => {
                input.value = hint;
                if (mirror && !radarPreflight.isPanelText(hint)) mirror(el, hint);
                commit();
                suggestions.delete(norm(label));
              });
              item.append(jump, use, box);
            } else item.append(...(tick ? [jump] : [jump, box]));
            return item;
          }),
        );
      },
      on(act, fn) {
        root.querySelectorAll(`[data-act="${act}"]`).forEach((b) => b.addEventListener('click', fn));
      },
      note: (text) => ($('.note').textContent = text),
      /**
       * Before ZERO-DAY presses Submit: a 5 s countdown; resolves 'go' (time up or EXECUTE) or 'hold' (FREEZE).
       */
      countdown(sec, label) {
        return new Promise((resolve) => {
          const box = document.createElement('div');
          box.className = 'arm';
          box.innerHTML = `<div><i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i>
            <b>// PAYLOAD ARMED · SUBMIT IN</b><div class="t"></div><div class="j"></div><div class="bar"></div>
            <div class="row"><button class="btn" data-k="hold">⏸ FREEZE · REVIEW</button>
            <button class="btn go" data-k="go">⚡ EXECUTE NOW</button></div></div>`;
          box.querySelector('.j').textContent = label;
          box.querySelector('.bar').style.animationDuration = sec + 's';
          root.appendChild(box);
          draggable(box);
          let left = sec;
          let over = false;
          const t = box.querySelector('.t');
          const end = (how) => {
            if (over) return;
            over = true;
            clearInterval(timer);
            leave(box, how);
            resolve(how);
          };
          t.textContent = left;
          const due = Date.now() + sec * 1000; // wall clock: a background tab throttles ticks
          const timer = setInterval(() => {
            left = Math.ceil((due - Date.now()) / 1000);
            if (left <= 0) end('go');
            else tickTo(t, left);
          }, 250);
          box.addEventListener('click', (e) => {
            const k = e.target.closest('button')?.dataset.k;
            if (k) end(k);
          });
        });
      },
      /**
       * HACK's auto-send: a burning fuse for `sec` seconds. Only HOLD pauses it, SEND NOW skips the wait, CANCEL leaves
       * Submit to you. With `review` (the popup's REVIEW BEFORE SEND, or a reason such as a CAPTCHA on the form) it
       * starts held, so nothing leaves before someone has read it. Resolves 'go' or 'abort'.
       */
      fuse(sec, review) {
        return new Promise((resolve) => {
          const box = document.createElement('div');
          box.className = 'arm fuse';
          box.innerHTML = `<div><i class="corner c1"></i><i class="corner c2"></i><i class="corner c3"></i><i class="corner c4"></i>
            <b>// PAYLOAD ARMED · AUTO-SEND IN</b><div class="t"></div><div class="j"></div><div class="track"><i class="fill"></i></div>
            <div class="row"><button class="btn" data-k="hold">⏸ HOLD</button><button class="btn" data-k="abort">✕ CANCEL</button>
            <button class="btn go" data-k="go">⚡ SEND NOW</button></div></div>`;
          root.appendChild(box);
          draggable(box);
          const [clock, fill, why, hold] = ['.t', '.fill', '.j', '[data-k="hold"]'].map((s) => box.querySelector(s));
          // Wall clock, not ticks: a background tab throttles timers to 1/s (1/min after 5 min), so the time left is
          // worked out from timestamps. Only HOLD and CANCEL stop it: switching tabs, leaving the window and clicking or
          // typing in the form do not (they held it before, and it waited for a RESUME nobody knew was needed).
          const clockMs = radarPreflight.fuseClock(sec * 1000);
          let over = false;
          const shown = () => {
            const s = Math.ceil(clockMs.left() / 1000);
            return s >= 60 ? '1:00' : s >= 10 ? '0:' + s : String(s);
          };
          const paint = () => {
            fill.style.width = (100 * clockMs.left()) / (sec * 1000) + '%';
            tickTo(clock, shown());
          };
          const setHeld = (on, reason) => {
            if (on) clockMs.hold();
            else clockMs.resume();
            box.classList.toggle('held', on);
            hold.textContent = on ? '▶ RESUME' : '⏸ HOLD';
            why.textContent = on ? reason : 'every field is filled · it sends itself unless you hold it';
          };
          const end = (how) => {
            if (over) return;
            over = true;
            clearInterval(timer);
            leave(box, how);
            stopFuse = null;
            fusing = null;
            resolve(how);
          };
          // The application was logged another way (you pressed Submit yourself): the fuse stops for good.
          stopFuse = () => end('abort');
          fusing = () => box.scrollIntoView({ block: 'nearest' });
          setHeld(
            !!review,
            typeof review === 'string' ? review : 'held for your review: read every answer, then SEND NOW',
          );
          clock.textContent = shown(); // the first number pops in with the card, not with a punch
          paint();
          const timer = setInterval(() => {
            if (clockMs.held()) return;
            paint();
            if (clockMs.left() <= 0) end('go');
          }, 100);
          box.addEventListener('click', (e) => {
            const k = e.target.closest('button')?.dataset.k;
            if (k === 'hold') setHeld(!clockMs.held(), 'held: review it, then RESUME or SEND NOW');
            else if (k) end(k);
          });
        });
      },
      /** True (and the card shown) when a fuse is already burning or held: ▼ SUBMIT must not open a second one. */
      fuseUp: () => !!(fusing && (fusing(), true)),
      hideSubmitJump: () => (root.querySelector('[data-act="submit"]').hidden = true),
      done(text) {
        if (stopFuse) stopFuse();
        if (root.querySelector('.done')) return; // the watcher and the fuse can both see the confirmation
        // After a send, a site may offer to save a profile: "Not now", never "Update profile" (owner, 2026-12-19).
        setTimeout(() => {
          const later = deepAll(document, 'button, a[role="button"]').find(
            (b) => visible(b) && /^\s*(not now|no,? thanks|maybe later|skip( for now)?)\s*$/i.test(b.textContent || ''),
          );
          if (later) later.click();
        }, 1500);
        // A page that already says you applied has nothing left to do: logged, then the tab closes.
        if (already()) setTimeout(() => ask({ type: 'close-tab' }), 4000);
        api.state('LOGGED', '#00FF41');
        $('.needs').hidden = true;
        $('.row').hidden = true;
        $('.after').hidden = false; // nothing left to do here: one click closes RADAR on this tab
        $('.note').textContent = text;
        const big = document.createElement('div');
        big.className = 'done';
        big.textContent = '✓ APPLICATION LOGGED';
        // Pinned above the log, panel unfolded, so it is seen the moment it happens (not buried under old lines).
        $('.body').prepend(big);
        hud.classList.remove('closed');
        $('.log').scrollTop = $('.log').scrollHeight;
      },
    };
    return api;
  }

  // =====================================================================================================
  // Run
  // =====================================================================================================

  const LOGGED = 'Logged in RADAR · C2 · OPS. RADAR now watches for the reply.';
  // The server's answer to a send: logged, or why not (it was retried 3 times), so a lost save is never silent.
  function logged(hud, res) {
    if (res && res.ok) return hud.done(LOGGED);
    hud.log(
      'ERR',
      'not saved in RADAR: ' + ((res && res.error) || 'no answer from RADAR') + ' · press ✓ I SUBMITTED IT to retry',
      'err',
    );
  }
  const PDF = {
    attached: (p) => [`${fileFor('resume', (p.resume || keptPdf).name)} attached`, 'ok'],
    kept: () => ['a resume is already attached', 'ok'],
    none: (p) => [
      p.resume || keptPdf ? 'no upload field found' : 'no resume PDF: upload yours once in RADAR → Settings → RESUME',
      'you',
    ],
  };

  // Questions RADAR left empty on any pass. What you type into them yourself is learned when you press Submit, so the
  // next form that asks gets your words. Never secrets: passwords, OTPs, card or ID numbers are skipped.
  const leftForYou = new Set();
  const LEARNABLE = new Set(['text', 'textarea', 'select', 'radio', 'buttons']);
  const SECRET =
    /password|passcode|otp|one[- ]time|captcha|cvv|card number|aadhaa?r|\bpan\b|ssn|social security|passport/i;
  const noteLeft = () => {
    for (const q of questions()) if (q.label && LEARNABLE.has(q.kind) && !answered(q)) leftForYou.add(q.label);
  };
  function answerText(q) {
    if (q.kind === 'select') return [...q.el.selectedOptions].map((o) => o.textContent.trim()).join(', ');
    if (q.kind === 'radio') return choiceText(q.els.find((b) => b.checked));
    if (q.kind === 'buttons')
      return (q.els.find((b) => b.getAttribute('aria-pressed') === 'true') || {}).textContent || '';
    return q.el.value;
  }
  // A RADAR-filled answer you correct in the form itself (current CTC, a city, a written answer) is learned when you
  // leave the field, like one typed under NEEDS YOU. Only questions RADAR had left empty were learned, and only when
  // the form was sent, so a corrected figure came back wrong on the next form.
  const fixLearned = new WeakMap();
  function learnFixes(hud) {
    const onLeave = (e) => {
      const el = e.composedPath()[0] || e.target;
      if (!e.isTrusted || !el || !radarWrote.has(el) || !userTyped.has(el)) return;
      const q = questionOf(el);
      if (!q || !q.label || !['text', 'textarea', 'combo', 'select'].includes(q.kind) || !answered(q)) return;
      if (el.type === 'password' || SECRET.test(q.label)) return;
      const value = String(answerText(q) || '').trim();
      if (!value || value.length > 2000 || radarPreflight.isPanelText(value)) return;
      if (value === fixLearned.get(el) || value === (wroteValue.get(el) || '').trim()) return;
      fixLearned.set(el, value);
      leftForYou.delete(q.label); // learned now: not once more when the form is sent
      ask({ type: 'learn', question: askedAs(q), answer: value, ...shapeOf(q) }).then(
        (saved) => hud && saved && saved.ok && hud.log('OK', `learned your fix for "${q.label.slice(0, 48)}"`, 'ok'),
      );
    };
    document.addEventListener('change', onLeave, true);
    document.addEventListener('focusout', onLeave, true);
  }

  function learnYours() {
    for (const q of questions()) {
      if (!leftForYou.has(q.label) || !answered(q) || q.el.type === 'password' || SECRET.test(q.label)) continue;
      const value = String(answerText(q) || '').trim();
      if (value && value.length <= 2000) ask({ type: 'learn', question: q.label, answer: value, ...shapeOf(q) });
      leftForYou.delete(q.label);
    }
  }

  /** What the form holds as it is sent, question → answer, so C2 · OPS can show what went. Secrets and files stay out. */
  function sentAnswers() {
    const out = [];
    for (const q of questions()) {
      if (!q.label || q.kind === 'file' || q.el.type === 'password' || SECRET.test(q.label) || !answered(q)) continue;
      const shown =
        q.kind === 'checkbox'
          ? 'ticked'
          : q.kind === 'checkboxes'
            ? q.els
                .filter((b) => b.checked)
                .map(choiceText)
                .join(', ')
            : q.kind === 'listbox'
              ? q.el.textContent
              : q.kind === 'combo' && !q.el.value.trim()
                ? comboChoice(q.el)
                : answerText(q);
      const answer = String(shown || '').trim();
      if (answer) out.push({ q: q.label.slice(0, 300), a: answer.slice(0, 4000) });
      if (out.length === 80) break;
    }
    return out;
  }

  /** What the form looks like now, to RADAR (toast) and to the panel (lines, NEEDS YOU). */
  function report(hud, lines) {
    noteLeft();
    const needs = stillEmpty();
    markSubmit();
    const filled = questions().filter(answered).length;
    ask({ type: 'filled', filled, needs: needs.length, lines, labels: needs.map((n) => n.label) });
    if (hud) {
      for (const [tag, text, tone] of lines) hud.log(tag, text, tone);
      hud.needs(needs);
    }
  }

  /** After you press the employer's Submit: log the application when the employer confirms it. */
  function watchForConfirmation(hud) {
    let armedAt = 0;
    const arm = () => {
      if (!armedAt) learnYours();
      armedAt = Date.now();
      ask({ type: 'armed', sent: sentAnswers() });
    };
    document.addEventListener(
      'click',
      (e) => {
        const b = e.target instanceof Element && e.target.closest('button, input[type=submit]');
        if (b && SUBMIT.test(b.textContent || b.value || '')) arm();
      },
      true,
    );
    document.addEventListener('submit', arm, true);
    const watch = setInterval(async () => {
      if (!armedAt || Date.now() - armedAt > 5 * 60_000 || !confirmed()) return;
      clearInterval(watch);
      const res = await ask({ type: 'submitted' });
      if (hud) logged(hud, res);
    }, 900);
  }

  // =====================================================================================================
  // ZERO-DAY: pre-flight, then (unless DRY RUN) the form's own Submit, then the employer's confirmation
  // =====================================================================================================

  function captchaNow() {
    const frames = [...document.querySelectorAll('iframe')]
      // Invisible reCAPTCHA preloads its challenge frame hidden (visibility: hidden): only a frame you can see counts.
      .filter((f) => {
        if (!visible(f) || f.getBoundingClientRect().height <= 10) return false;
        for (let n = f; n && n.nodeType === 1; n = n.parentElement) {
          const st = getComputedStyle(n);
          if (st.visibility === 'hidden' || st.opacity === '0') return false;
        }
        return true;
      })
      .map((f) => ({ src: f.src || '' }));
    const solved = [
      ...document.querySelectorAll(
        '[name="g-recaptcha-response"], [name="h-captcha-response"], [name="cf-turnstile-response"]',
      ),
    ].some((t) => t.value);
    // Cloudflare Turnstile draws its checkbox inside a closed shadow root: its response field's box is what shows.
    const turnstile =
      [...document.querySelectorAll('[id^="turnstile-container"], .cf-turnstile')].some(
        (b) => visible(b) && b.getBoundingClientRect().height > 30,
      ) && ![...document.querySelectorAll('[name="cf-turnstile-response"]')].some((t) => t.value);
    // A CAPTCHA you can see, solved or not: once one was on the form, the fuse never burns by itself (OptiSol sent the
    // moment its CAPTCHA was ticked, before anyone read the form).
    if (turnstile || radarPreflight.captchaIn({ frames, solved: false })) captchaSeen = true;
    return turnstile || radarPreflight.captchaIn({ frames, solved });
  }
  let captchaSeen = false;
  const CAPTCHA_HOLD = 'held: this form had a CAPTCHA. Check every answer, then SEND NOW';

  /** The job's own text on this page: not the form's questions, not the panel. */
  function jobText() {
    const out = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n && out.length < 4000; n = walk.nextNode())
      if (
        !n.parentElement.closest('form, label, fieldset, select, [role="radiogroup"], [role="listbox"], script, style')
      )
        out.push(n.nodeValue);
    return out.join(' ');
  }
  /**
   * A JD on this page that asks 3+ years when you have less never sends by itself. Alert jobs reach RADAR without
   * their JD (Capgemini's 10-15 years showed as a 77% match), so the page is the first place RADAR can read it.
   */
  function seniorHold(p) {
    const years = p && p.years;
    if (typeof years !== 'number' || years >= 3) return '';
    const asked = radarPreflight.yearsAsked(jobText());
    return asked !== null && asked >= 3
      ? `held: this job asks for ${asked}+ years and you have ${years}, so it waits for your SEND NOW`
      : '';
  }
  // You opt in to AI processing of applications (Application Kit): RADAR ticks those boxes once, even optional ones,
  // and the form then waits for your SEND NOW, since a consent stays yours to confirm. A box you untick stays unticked.
  const aiTicked = new Set();
  function tickAi(p, hud) {
    if (!p || !p.aiConsent) return;
    for (const q of questions())
      if (
        q.kind === 'checkbox' &&
        !q.el.checked &&
        !aiTicked.has(q.el) &&
        !userTyped.has(q.el) &&
        radarPreflight.aiConsent(consentText(q))
      ) {
        aiTicked.add(q.el);
        q.el.click();
        if (hud) hud.log('YOU', 'ticked the AI-screening consent for you: check it, then SEND NOW', 'you');
      }
  }
  const AI_HOLD = 'held: RADAR ticked an AI-screening consent for you, so it waits for your SEND NOW';
  // Declarations stay yours (owner, 2026-12-19): RADAR may pre-select your saved answer to work authorisation,
  // sponsorship, 18+, self-ID, citizenship / OCI or a consent, but a form holding one never sends by itself.
  const DECLARATION =
    /sponsor|authori[sz](ed|ation) to work|work authori[sz]ation|right to work|eligible to work|legally (able|permitted)|\b18\b|legal age|age of majority|gender|\bsex\b|race|ethnic|veteran|disabilit|self[- ]?identif|\boci\b|overseas citizen|citizen|consent|privacy|terms|i agree|acknowledg|certif/i;
  function declarationHold() {
    const set = questions().filter(
      (q) => q.label && DECLARATION.test(q.label) && answered(q) && !q.els.some((el) => userTyped.has(el)),
    );
    return set.length
      ? `held: RADAR set "${set[0].label.slice(0, 50)}"${set.length > 1 ? ` and ${set.length - 1} more declaration(s)` : ''}: confirm, then SEND NOW`
      : '';
  }
  const holdWhy = (p) =>
    captchaSeen ? CAPTCHA_HOLD : seniorHold(p) || (aiTicked.size ? AI_HOLD : '') || declarationHold();

  const SUBMIT_TEXT = /^(submit( (my )?application)?|send( application)?|apply( now)?)$/i;
  function submitCandidates() {
    const named = deepAll(scope, 'button, input[type=submit]').filter(
      (b) => visible(b) && SUBMIT_TEXT.test((b.textContent || b.value || '').trim()),
    );
    if (named.length) return named;
    const b = submitButton();
    return b ? [b] : [];
  }

  /** What pre-flight sees: the form as it is now. */
  function snapshot(packet) {
    const open = questions().filter((q) => owed(q) && q.label && !answered(q));
    const fields = packet.fields.filter((f) => f.type !== 'file' && [].concat(f.value).filter(Boolean).length);
    const found = fields.filter((f) => {
      const el = byNameOrId(f.name) || byLabel(f.label);
      const q = el && questionOf(el);
      return q && answered(q);
    }).length;
    const input = fileInput();
    return {
      https: location.protocol === 'https:',
      host: location.hostname,
      hasForm: hasForm(packet),
      needs: open.filter((q) => q.kind !== 'checkbox' && q.kind !== 'file').map((q) => q.label),
      consents: open.filter((q) => q.kind === 'checkbox').map((q) => q.label),
      // Optional fields too: RADAR's panel words must never leave in any box.
      leaked: questions()
        .filter((q) => q.el && typeof q.el.value === 'string' && radarPreflight.isPanelText(q.el.value))
        .map((q) => q.label),
      fileInput: !!input,
      resume: attachedHere || (input && input.files && input.files.length) ? 'attached' : 'none',
      captcha: captchaNow(),
      password: deepAll(document, 'input[type=password]').some(visible),
      submits: submitCandidates().length,
      // Only measurable on a form RADAR read ahead (its own field names): is this the form the answers are for?
      coverage: packet.asked && packet.asked.length && fields.length ? found / fields.length : null,
    };
  }

  function park(hud, reasons) {
    ask({ type: 'autopilot', state: 'parked', reasons });
    if (!hud) return;
    hud.state('NEEDS YOU', '#FACC15');
    for (const r of reasons) hud.log('YOU', r, 'you');
    hud.note('ZERO-DAY left this one to you. Fix what is listed, then press Submit; RADAR logs it.');
  }

  const FUSE_SECONDS = 60;
  const CONSENTISH =
    /agree|consent|acknowledg|certif|confirm|accept|understand|authori[sz]|privacy|terms|policy|accurate|attest/i;
  // A "consent" that states a fact about you is not a consent: Masabi's "I confirm that I currently live in the
  // country this role is advertised in and that I have the legal right to work there" was ticked for a UK job
  // (2026-12-10). It stays yours, and the form waits.
  const FALSE_FACT =
    /\b(i )?(currently )?(live|reside|am based|am located) in (the|this) (country|location|region|city)\b|\b(legal )?right to work\b|\bauthori[sz]ed to work\b|\bwork permit\b|\b(citizen|permanent resident)\b/i;
  const blockText = (el) =>
    (
      el.closest('[class*="fieldEntry"], fieldset, .field, .application-question') || el.parentElement?.parentElement
    )?.innerText?.slice(0, 800) || '';
  /** The text around one control, up to where the next question starts. */
  const besideText = (el) => {
    let box = el;
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (deepAll(up, CONTROL).some((c) => c !== el && isShown(c))) break;
      box = up;
    }
    return (box.innerText || '').slice(0, 400);
  };
  // A consent box whose own label is only "Yes", under "you agree to the Candidate Privacy Notice" (Neo Financial,
  // 2026-12-10), reads as the text around it.
  const consentText = (q) =>
    /^\W*(yes|i agree|agree|i accept|accept|i acknowledge|acknowledge|i consent|i confirm|confirm|i approve|approve)\W*$/i.test(
      q.label,
    )
      ? blockText(q.el)
      : q.label;
  let fuseLit = false;
  let fuseWhy = '';
  let fuseWhyLine = null;
  /** The fuse burned down: press the form's Submit and log it when the employer confirms. */
  /** Read the code the employer just emailed (via RADAR, from your Gmail), type it, and press Submit again. */
  let codeTried = false;
  async function enterEmailedCode(hud, sentAt) {
    if (codeTried) return false;
    codeTried = true;
    hud.log('SYS', 'the employer emailed a security code: reading it from your Gmail…', 'dim');
    // 60 s at most (this runs inside the send, which holds other fills back), and a failed read never throws.
    let code = null;
    for (let t = 0; t < 12 && !code && !OFF; t++) {
      const res = await ask({ type: 'security-code', since: sentAt }).catch(() => null);
      code = res && res.code;
      if (!code) await sleep(5000);
    }
    const boxes = deepAll(document, '[id^="security-input"]').filter(visible);
    if (!code || !boxes.length) {
      hud.log(
        'YOU',
        'no security code arrived in Gmail within 60 s: type it from your email, then press Submit',
        'you',
      );
      hud.needs([{ label: 'security code (from your email)', el: boxes[0] || null }, ...stillEmpty()]);
      return false;
    }
    try {
      // Greenhouse shows one box per character; some forms one box for the whole code.
      if (boxes.length > 1) boxes.forEach((b, n) => setValue(b, code[n] || ''));
      else setValue(boxes[0], code);
    } catch {
      return false;
    }
    hud.log('OK', 'security code typed from your Gmail', 'ok');
    await sleep(500);
    const again = submitCandidates()[0];
    if (again) again.click();
    return true;
  }

  /**
   * The one way HACK sends: the fuse card burns (or starts held, for REVIEW BEFORE SEND) and only its end sends. Both
   * the watch loop and ▼ SUBMIT come here. Resolves 'sent' once Submit was pressed, else 'aborted'. `review` may be a
   * promise: `burning` is set before it settles, so a ▼ SUBMIT in that gap never opens a second card that also sends.
   */
  let burning = false;
  async function burn(hud, review) {
    burning = true;
    try {
      if ((await hud.fuse(FUSE_SECONDS, await review)) === 'go')
        return (await exclusive(() => sendNow(hud))) === 'step' ? 'step' : 'sent';
    } finally {
      burning = false;
    }
    const after = await ask({ type: 'packet' });
    if (after && !after.done)
      hud.note("Auto-send aborted. Review, then press ▼ SUBMIT or the form's Submit; RADAR logs it.");
    return 'aborted';
  }
  // Chrome compiles a pattern attribute with the /v flag, and reading validity on a page pattern it cannot compile
  // logs an error under the extension (Lever's email box, 2026-12-19). Such a box gets RADAR's own check: required
  // and empty is invalid, anything else passes.
  function validOk(el) {
    const pattern = el.getAttribute && el.getAttribute('pattern');
    if (pattern) {
      try {
        new RegExp('^(?:' + pattern + ')$', 'v');
      } catch {
        return !(el.required && !String(el.value || '').trim());
      }
    }
    try {
      return el.checkValidity();
    } catch {
      return !(el.required && !String(el.value || '').trim());
    }
  }
  async function sendNow(hud) {
    if (captchaNow()) return park(hud, ['a CAPTCHA is on the form: finish it, then press Submit']);
    const button = submitCandidates()[0];
    if (!button) return park(hud, ['no Submit button found: press it yourself']);
    // Never with a required answer missing or one the page rejects (SRM's fuse sent with Mobile empty, 2026-12-19).
    const gaps = questions()
      .filter((q) => q.required && !answered(q))
      .map((q) => q.label.slice(0, 40));
    const bad = visibleFields()
      .filter((el) => el.willValidate && !validOk(el))
      .map((el) => (questionOf(el) || {}).label || el.name || 'a field');
    if (gaps.length || bad.length)
      return park(hud, [
        'not sent: ' + [...new Set([...gaps, ...bad])].slice(0, 4).join(', ') + ' still empty or invalid',
      ]);
    // A step's Next is not a send: nothing is logged, and RADAR stays with the form for its next page. It used to wait
    // 60 s for a confirmation and press again, which on SmartRecruiters is the next page's own button.
    const next = stepNext();
    if (next) {
      hud.log('SYS', "fuse burned down: pressing the form's Next", 'dim');
      next.click();
      return 'step';
    }
    hud.log('SYS', "fuse burned down: pressing the form's Submit", 'dim');
    await ask({ type: 'armed', sent: sentAnswers() });
    const sentAt = Date.now();
    button.click();
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      if (refused())
        return park(hud, [
          'the employer did not accept it: ' + (pageText().match(REFUSED) || [''])[0] + ' (not logged)',
        ]);
      if (confirmed()) {
        const text = (pageText().match(CONFIRM) || [''])[0];
        const res = await ask({ type: 'submitted', confirmation: { url: location.href, text } });
        logged(hud, res);
        return;
      }
      // Greenhouse may email a one-time code before it accepts: RADAR reads it from your Gmail and types it.
      // (Once typed, the boxes linger while the employer checks it: wait for the confirmation then.)
      if (!codeTried && deepAll(document, '[id^="security-input"]').some(visible)) {
        if (await enterEmailedCode(hud, sentAt)) {
          i = 0;
          continue;
        }
        return park(hud, ['the employer emailed you a security code: type it here, then press Submit (RADAR logs it)']);
      }
      // Some forms (Ashby) take the first click to run their invisible check: press once more.
      if (i === 4 && !confirmed() && submitCandidates()[0]) submitCandidates()[0].click();
      if (captchaNow()) return park(hud, ['a CAPTCHA appeared after Submit: finish it in this tab']);
      // Ashby lists what it rejected in an alert ("Your form needs corrections") instead of marking the inputs.
      if (
        deepAll(scope, '[aria-invalid="true"]').some(visible) ||
        /form needs corrections|missing entry for required field/i.test(pageText())
      )
        return park(hud, ['the form showed an error after Submit: check this tab']);
    }
    park(hud, ['no confirmation 60 s after Submit: check this tab']);
  }

  async function autoFinish(packet, hud) {
    // Only the consent classes you pre-approved are ticked; arbitration never is. 'other' covers any box that reads as
    // a consent ("I agree", "I acknowledge"), never a required box that asks something else.
    for (const q of questions()) {
      const cls = radarPreflight.consentClass(consentText(q));
      const pre = AUTO.consents.includes(cls) && (cls !== 'other' || CONSENTISH.test(consentText(q)));
      if (
        q.kind === 'checkbox' &&
        q.required &&
        !answered(q) &&
        pre &&
        !FALSE_FACT.test(q.label + ' ' + blockText(q.el))
      )
        q.el.click();
    }
    await sleep(600);
    const verdict = radarPreflight.preflight(snapshot(packet));
    if (!verdict.submit) return park(hud, verdict.reasons);
    const declared = declarationHold();
    if (declared && !AUTO.dryRun) return park(hud, [declared.replace(/^held: /, '')]);
    if (AUTO.dryRun) {
      ask({ type: 'autopilot', state: 'ready' });
      if (hud) {
        hud.state('DRY RUN ✓', '#00FF41');
        hud.log('OK', 'every check passed: ZERO-DAY would press Submit now (DRY RUN is on)', 'ok');
      }
      return;
    }
    const go = await ask({ type: 'may-submit' });
    if (!go || !go.ok) return park(hud, ['ZERO-DAY was stopped before Submit']);
    // Last word is yours: the tab comes to the front with a 5 s countdown. FREEZE keeps it here for you to review.
    if (hud) {
      await ask({ type: 'front' });
      hud.state('ARMED', '#FF2A6D');
      if ((await hud.countdown(5, document.title)) === 'hold')
        return park(hud, ['you froze it to review: press Submit yourself when it looks right']);
      const again = await ask({ type: 'may-submit' }); // KILL during the countdown wins
      if (!again || !again.ok) return park(hud, ['ZERO-DAY was stopped before Submit']);
    }
    ask({ type: 'autopilot', state: 'submitting' });
    await ask({ type: 'armed', sent: sentAnswers() });
    if (hud) hud.log('SYS', "every check passed: pressing the form's Submit", 'dim');
    submitCandidates()[0].click();
    for (let i = 0; i < 60; i++) {
      await sleep(1000);
      if (confirmed()) {
        const text = (pageText().match(CONFIRM) || [''])[0];
        const res = await ask({ type: 'submitted', confirmation: { url: location.href, text } });
        if (hud) logged(hud, res);
        return;
      }
      if (captchaNow()) return park(hud, ['a CAPTCHA appeared after Submit: finish it in this tab']);
      if (deepAll(scope, '[aria-invalid="true"]').some(visible))
        return park(hud, ['the form showed an error after Submit: check this tab']);
    }
    park(hud, ['no confirmation 60 s after Submit: check this tab']);
  }

  /**
   * Fill the form with what has arrived, ask RADAR about the questions it has not seen, then stay with the form for
   * 30 minutes: answers that arrive later (the AI's) and new steps of a multi-step form are filled as they come.
   */
  async function session(packet, version, hud) {
    textBefore = confirmations();
    fieldsBefore = visibleFields().length;
    let asking = 0;
    const settle = () => {
      if (!hud) return;
      const busy = asking > 0 || packet.partial;
      hud.state(busy ? 'ANSWERING' : 'READY', busy ? '#22D3EE' : '#00FF41');
    };
    const askMore = async () => {
      asking++;
      settle();
      try {
        const n = await askRadar(packet, hud);
        if (n)
          report(hud, []); // the live status line already says how many
        else if (n === 0) report(hud, []); // none answerable from your materials: NEEDS YOU lists them
      } finally {
        asking--;
        settle();
      }
    };

    // Hidden behind other tabs: take a turn in front for the first fill (a hidden page may never draw its form).
    const tookTurn = document.hidden && !AUTO ? await ask({ type: 'turn' }) : null;
    if (tookTurn) await sleep(1500);
    readNoAi(packet, hud);
    const first = await exclusive(() => fillPass(packet));
    if (tookTurn) setTimeout(() => ask({ type: 'turn-done' }), 4000);
    await exclusive(() => fillHistory(packet, hud));
    report(hud, [
      ['OK', `${first.filled} fields filled${first.kept ? ` · ${first.kept} already had your answer` : ''}`, 'ok'],
      ['PDF', ...PDF[first.pdf](packet)],
    ]);
    if (hud && packet.partial) hud.log('AI', 'your written answers are on the way: drafted, then humanized…', 'ai');
    const senior = seniorHold(packet);
    if (hud && senior) hud.log('YOU', senior.slice(6), 'you');
    tickAi(packet, hud);
    // How each salary figure was chosen, to check before it sends ("India job, JD range 10–15 LPA → 15 LPA").
    if (hud) for (const why of packet.pay || []) hud.log('PAY', why, 'dim');
    settle();
    watchForConfirmation(hud);
    void askMore();

    // A step is its questions, not how many boxes it has: SmartRecruiters' step 2 can hold as many fields as step 1.
    // An answer the page wiped (Complif clears the name when its Application tab mounts again) counts as a new step,
    // so it is filled again; a field you cleared yourself stays yours (userTyped).
    const stepNow = () => {
      const qs = questions();
      return { sig: location.pathname + '#' + qs.map((q) => q.label).join('|'), done: qs.filter(answered).length };
    };
    let step = stepNow();
    let fields = visibleFields().length;
    let needsShown = '';
    const startedAt = Date.now();
    for (const until = Date.now() + 30 * 60_000; Date.now() < until;) {
      await sleep(1200);
      putLinksBack(hud);
      const entry = await ask({ type: 'packet' });
      if (!entry) continue; // no reply this tick (a busy or restarting worker): a released tab stops through OFF
      if (entry.done) return;
      const arrived = entry.version !== version && entry.packet;
      captchaNow(); // notes a CAPTCHA while it is still unsolved
      tickAi(packet, hud);
      if (hud) hud.keepClear();
      // Entries still missing are added as soon as the page can take them (after a form you had open closes).
      await exclusive(() => fillHistory(packet, hud));
      const seen = stepNow();
      const newStep = seen.sig !== step.sig || seen.done < step.done;
      step = seen;
      // NEEDS YOU follows the form: a field filled since (by you, a picker, or the page) leaves the list.
      if (hud) {
        const needs = stillEmpty();
        const key = needs.map((n) => n.label).join('|');
        if (key !== needsShown) {
          needsShown = key;
          hud.needs(needs);
        }
      }
      // Written answers still missing after 4 minutes (two tries of 90 s each have run out): say so, and stop waiting.
      if (packet.partial && Date.now() - startedAt > 240_000) {
        packet = { ...packet, partial: false };
        if (hud)
          hud.log('ERR', "the written answers didn't arrive in 4 minutes: those boxes are under NEEDS YOU", 'err');
        settle();
      }
      // Heartbeat for debugging a form that waits: what the loop sees on each tick.
      document.documentElement.dataset.radarTick = JSON.stringify({
        t: Date.now(),
        arrived: !!arrived,
        newStep,
        fields,
        now: visibleFields().length,
        asking,
        partial: !!packet.partial,
        fuseLit,
        done: !!entry.done,
      });
      if (WORKDAY && !arrived && !newStep && asking === 0 && !packet.partial && workdayNext()) {
        if (hud) hud.log('SYS', 'step complete: Save and Continue', 'dim');
        await sleep(2500);
        step = { sig: '', done: 0 }; // the next step gets its own pass, even if it happens to have as many fields
        continue;
      }
      // ZERO-DAY decides once every answer is in (or after 5 minutes without them).
      if (AUTO && !arrived && !newStep && asking === 0 && !packet.partial)
        return exclusive(() => autoFinish(packet, hud));
      if (AUTO && Date.now() - startedAt > 5 * 60_000) {
        // Every question on the page has its answer and only the read-ahead packet is late: pre-flight decides,
        // and it still parks the form if a required field is empty.
        if (!arrived && !newStep && asking === 0) return exclusive(() => autoFinish(packet, hud));
        return park(hud, ['the answers did not arrive in time']);
      }
      // HACK: once every answer is in and pre-flight is clean, light the fuse (once per tab).
      if (!AUTO && hud && !fuseLit && !arrived && !newStep && asking === 0 && !packet.partial) {
        // HACK ticks required consents itself (owner's rule, 2026-12-08); an arbitration agreement stays yours, and so
        // does the privacy declaration on SmartRecruiters' second page (owner, 2026-12-21).
        const yours = /(^|\.)smartrecruiters\.com$/.test(location.hostname) && /\/screening\b/.test(location.pathname);
        for (const q of yours ? [] : questions())
          if (
            q.kind === 'checkbox' &&
            q.required &&
            !answered(q) &&
            CONSENTISH.test(consentText(q)) &&
            !radarPreflight.notConsent(consentText(q)) &&
            radarPreflight.consentClass(consentText(q)) !== 'arbitration' &&
            !FALSE_FACT.test(q.label + ' ' + blockText(q.el))
          ) {
            q.el.click();
            hud.log('OK', 'consent ticked: ' + q.label.slice(0, 70), 'ok');
          } else if (
            // The same acknowledgement asked as a dropdown or Yes/No buttons (CoreView, 2026-12-09): its yes.
            // Only a control with choices, and only a choice it offers. This used to type seven consent words into
            // any required question that held a word like "understand" or "confirm": a text box got "Yes" (Empirical's
            // "Name one resource") and a dropdown about distributed systems kept "I accept" (Cloudflare, 2026-12-21).
            ['select', 'radio', 'buttons', 'listbox', 'combo'].includes(q.kind) &&
            q.required &&
            !answered(q) &&
            CONSENTISH.test(consentText(q)) &&
            !radarPreflight.notConsent(consentText(q)) &&
            radarPreflight.consentClass(consentText(q)) !== 'arbitration' &&
            !FALSE_FACT.test(q.label + ' ' + blockText(q.el))
          ) {
            const offered =
              q.kind === 'listbox'
                ? await listboxOptions(q.el)
                : q.kind === 'combo'
                  ? await comboChoices(q.el)
                  : q.options || [];
            const yes = offered.find((o) =>
              /^\W*(yes|i acknowledge|i agree|acknowledge|agree|i consent|i accept)\W*$/i.test(o),
            );
            if (yes && (await answer(q, [yes]))) hud.log('OK', 'consent answered: ' + q.label.slice(0, 70), 'ok');
          }
        if (entryFormOpen()) {
          const msg = 'fuse waits: an experience or education entry is open in the form';
          if (msg !== fuseWhy) (fuseWhyLine ||= hud.live('YOU', ''))((fuseWhy = msg), 'you');
          continue;
        }
        const blocker = notEligible();
        if (blocker) {
          const msg = 'not eligible, held: ' + blocker.label.slice(0, 90);
          if (msg !== fuseWhy) (fuseWhyLine ||= hud.live('YOU', ''))((fuseWhy = msg), 'you');
          continue;
        }
        let verdict;
        try {
          verdict = radarPreflight.preflight(snapshot(packet));
        } catch (err) {
          // Never die silently: say what broke and keep watching the form.
          const msg = 'fuse check failed: ' + String((err && err.message) || err).slice(0, 120);
          if (msg !== fuseWhy) (fuseWhyLine ||= hud.live('ERR', ''))((fuseWhy = msg), 'err');
          continue;
        }
        if (!verdict.submit) {
          // Say once, in place, why it will not send itself, so nothing waits silently.
          const why = verdict.reasons.join(' · ');
          if (why !== fuseWhy) (fuseWhyLine ||= hud.live('YOU', ''))('fuse waits: ' + (fuseWhy = why), 'you');
        } else {
          if (fuseWhyLine) fuseWhyLine('fuse: every check passes now', 'ok');
          fuseLit = true;
          // Held unless the switch is off: a reply that never came (DistantJob's fuse ran on 2026-12-09) holds it too.
          const review = ask({ type: 'packet' }).then((e) => holdWhy(packet) || (e && e.review) || false);
          const burned = await burn(hud, review);
          if (burned === 'sent') return;
          if (burned === 'step') {
            fuseLit = false; // the next page gets its own fuse
            await sleep(2500);
            step = { sig: '', done: 0 };
            continue;
          }
        }
      }
      if (!arrived && !newStep) continue;
      if (arrived) [packet, version] = [entry.packet, entry.version];
      readNoAi(packet, hud);
      const pass = await exclusive(() => fillPass(packet));
      const lines = [];
      if (arrived) lines.push(['AI', `answers arrived · ${pass.filled} more filled`, 'ai']);
      else if (pass.filled) lines.push(['OK', `${pass.filled} more fields filled on this step`, 'ok']);
      if (pass.pdf === 'attached') lines.push(['PDF', ...PDF.attached(packet)]);
      if (arrived && entry.note) lines.push(['ERR', entry.note, 'err']);
      report(hud, lines);
      settle();
      void askMore();
      fields = visibleFields().length;
      step = stepNow();
    }
  }

  /** A bug must never look like a quiet form: show it in the panel. */
  function crashed(hud, err) {
    console.error('[RADAR]', err);
    if (hud) {
      hud.state('ERROR', '#FF5555');
      hud.log('ERR', 'RADAR hit a bug on this form: ' + String((err && err.message) || err).slice(0, 160), 'err');
    }
  }

  /** The tab opens before the answers exist: wait for RADAR (your facts take about a second), or for why it could not. */
  async function waitForAnswers(entry, hud) {
    if (entry.packet || entry.error) return entry;
    if (hud) {
      hud.state('PREPARING', '#22D3EE');
      hud.log('AI', 'reading the form and your profile…', 'ai');
    }
    for (let i = 0; i < 300 && entry && !entry.packet && !entry.error; i++) {
      await sleep(i < 20 ? 250 : 1000);
      entry = await ask({ type: 'packet' });
      if (i === 25 && hud && entry && !entry.taken && !entry.error)
        hud.log(
          'YOU',
          'RADAR has not picked this page up. Open its tab and sign in: the form fills after that.',
          'you',
        );
    }
    return entry;
  }

  /** A frame (a form embedded from an ATS): fill it quietly; the page's panel shows the result. */
  async function runInFrame() {
    // An answer typed in the panel for a question in this frame (Greenhouse's embed): fill it here.
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.type !== 'teach') return;
      const q = questions().find((x) => x.label === msg.question);
      if (q && !answered(q)) void exclusive(() => answer(q, [msg.value]));
    });
    let entry = await ask({ type: 'packet' });
    if (!entry || entry.done) return;
    AUTO = entry.auto;
    learnFixes(null);
    entry = await waitForAnswers(entry, null);
    if (entry && entry.packet && (await formAppears(entry.packet, () => false, AUTO ? 90 : 600)))
      await session(entry.packet, entry.version, null);
  }

  /** The page: the panel, and the form when it is here. */
  async function runInPage() {
    let hud = null;
    let fromFrame = null; // set when a frame inside this page filled the form
    const showFrame = (report) => {
      hud.hideSubmitJump(); // its Submit is inside the frame
      for (const [tag, text, tone] of report.lines || []) hud.log(tag, text, tone);
      hud.needs((report.labels || []).map((label) => ({ label })));
      hud.state('READY', '#00FF41');
    };
    chrome.runtime.onMessage.addListener((msg) => {
      if (!msg || msg.type !== 'frame-report') return;
      if (msg.done) return hud && hud.done(LOGGED);
      fromFrame = msg;
      if (hud) showFrame(msg);
    });

    let entry = await ask({ type: 'packet' });
    // No reply (a worker that was asleep or restarting while a batch of tabs opened): asked once more. Still none:
    // this copy lets go of the page, so the next injection mounts a panel. It used to keep the page, with no panel,
    // until a reload.
    if (!entry) entry = (await sleep(1500), await ask({ type: 'packet' }));
    if (!entry) return void (window.__radarFill = false);
    hud = mountHud(entry.packet ? entry.packet.job : 'RADAR');
    // ✕ (any time) or CLOSE RADAR ON THIS TAB (after logging): RADAR lets go of this tab and fills nothing more in it.
    hud.on('close', async () => {
      await ask({ type: 'release' });
      shutDown();
    });
    // NEEDS YOU boxes: text fields follow your typing; on Enter (or leaving the box) the answer goes into the form
    // (choices are picked then) and to RADAR, which gives it to every later form that asks.
    const questionFor = (question, el) => (el && questionOf(el)) || questions().find((x) => x.label === question);
    hud.onMirror((el, text) => {
      if (radarPreflight.isPanelText(text)) return; // never RADAR's own words into the form
      const q = el && questionOf(el);
      if (q && (q.kind === 'text' || q.kind === 'textarea')) setValue(q.el, text);
    });
    // The form may live in a frame: then its list is the frame's, minus what you just taught.
    const taughtHere = new Set();
    const refreshNeeds2 = () =>
      fromFrame
        ? hud.needs((fromFrame.labels || []).filter((l) => !taughtHere.has(l)).map((label) => ({ label })))
        : hud.needs(stillEmpty());
    // You answered a question in the form itself: it leaves NEEDS YOU right away, not at the next report.
    let redraw = 0;
    const refreshNeeds = (e) => {
      if (!e.isTrusted) return;
      clearTimeout(redraw);
      redraw = setTimeout(refreshNeeds2, 350);
    };
    document.addEventListener('input', refreshNeeds, true);
    document.addEventListener('change', refreshNeeds, true);
    learnFixes(hud);
    hud.onTeach(async (question, value, el) => {
      const q = questionFor(question, el);
      if (q && (q.kind === 'text' || q.kind === 'textarea')) setValue(q.el, value);
      else if (q && !answered(q)) await exclusive(() => answer(q, [value]));
      else if (!q) await ask({ type: 'teach-frames', question, value }); // it lives in an embedded form
      const saved = await ask({ type: 'learn', question: q ? askedAs(q) : question, answer: value, ...shapeOf(q) });
      const about = `"${question.slice(0, 48)}"`;
      if (!saved || !saved.ok) hud.log('YOU', `${about} is in the form, but RADAR could not save it`, 'you');
      else if (saved.later) hud.log('OK', `${about} is kept: RADAR learns it when you next open RADAR`, 'ok');
      else hud.log('OK', `learned ${about}: RADAR answers it from now on`, 'ok');
      taughtHere.add(question);
      refreshNeeds2();
    });
    // ✓ I SUBMITTED IT takes two presses: on Avathon a click meant for the cookie banner logged a fake application.
    let sentAsked = 0;
    hud.on('sent', async () => {
      if (!confirmed() && Date.now() - sentAsked > 6000) {
        sentAsked = Date.now();
        return hud.log(
          'YOU',
          'no success message on this page: press ✓ I SUBMITTED IT again within 6 s to log it',
          'you',
        );
      }
      learnYours();
      const res = await ask({ type: 'submitted' });
      logged(hud, res);
    });
    // ▼ SUBMIT: a form with every check passing opens the fuse (it burns until you HOLD it, through tab switches; SEND
    // NOW sends at once). It never sends straight away. Otherwise it takes you to the first required question still
    // empty, and says what is left.
    hud.on('submit', async () => {
      if (burning) return void hud.fuseUp(); // already burning, held or opening: that card is the one that sends
      let verdict = { submit: false, reasons: [] };
      try {
        verdict = radarPreflight.preflight(snapshot(entry.packet));
      } catch {}
      const gap = questions().find((q) => q.required && !answered(q));
      // A step's Next sends nothing, so SUBMIT presses it at once (SmartRecruiters' page 1).
      const next = stepNext();
      if (next && !gap) {
        hud.log('SYS', "pressed the form's own Next", 'dim');
        return void next.click();
      }
      if (verdict.submit) {
        fuseLit = true; // the watch loop must not light a second one
        return burn(hud, holdWhy(entry.packet) || false);
      }
      const target = (gap && gap.el) || submitButton();
      if (target) {
        target.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
        if (gap && gap.el.focus) gap.el.focus({ preventScroll: true });
      }
      hud.log('YOU', 'not sent yet: ' + (verdict.reasons.join(' · ') || 'a required question is empty'), 'you');
    });

    AUTO = entry.auto;
    if (AUTO) {
      hud.state('ZERO-DAY', '#22D3EE');
      hud.note(
        AUTO.dryRun
          ? 'ZERO-DAY · DRY RUN: fills and checks everything, never presses Submit.'
          : "ZERO-DAY presses the form's Submit only when every pre-flight check passes; otherwise it leaves it to you.",
      );
    }
    if (entry.done) return hud.done('Already logged in RADAR · C2 · OPS.');
    if (entry.note) hud.note(entry.note);
    // Back after pressing the employer's Submit (a new page load): log it if the employer confirmed it.
    if (entry.armedAt && Date.now() - entry.armedAt < 5 * 60_000 && confirmed()) {
      hud.log('OK', 'employer confirmed the application', 'ok');
      const res = await ask({ type: 'submitted' });
      logged(hud, res);
      return;
    }
    // A frame filled the form before this page finished loading.
    if (!fromFrame && entry.report && entry.report.frameId !== 0) {
      fromFrame = entry.report;
      showFrame(fromFrame);
    }

    entry = await waitForAnswers(entry, hud);
    if (!entry || !entry.packet) {
      hud.state('NO ANSWERS', '#FF5555');
      hud.log('ERR', (entry && entry.error) || 'the answers did not arrive. Press the RADAR icon to try again.', 'err');
      if (AUTO) park(null, [(entry && entry.error) || 'the answers did not arrive']);
      return;
    }
    hud.job(entry.packet.job);
    if (fromFrame) return;
    hud.state('SCANNING');

    // Fill after the page's own app has taken over its inputs, or it may reset them while hydrating.
    for (let i = 0; i < 40 && document.readyState !== 'complete'; i++) await sleep(250);
    await sleep(400);
    // Gone only when a rendered page still says so 3 s later: Weekday's blank app shell was read as gone and its tab
    // closed in 5 s with nothing filled (2026-12-19).
    // A heading on the page itself that says so counts as rendered, however short the page is.
    const rendered = () => (document.body?.innerText || '').trim().length > 150 || postingGone(true);
    const reportGone = () => {
      hud.state('POSTING GONE', '#FF5555');
      hud.log('ERR', 'this posting no longer exists: the employer took it down', 'err');
      hud.log('SYS', 'reported to RADAR: it leaves your lists, and this tab closes', 'dim');
      ask({ type: 'gone' });
    };
    if (postingGone() && rendered() && (await sleep(3000), postingGone() && rendered())) return reportGone();
    if (WORKDAY) await enterWorkday(entry.packet, hud);
    // A sign-in page, however late it draws: the wait below watches for it too.
    let toldWall = false;
    const tellWall = () => {
      if (toldWall) return;
      toldWall = true;
      hud.state('SIGN IN', '#FFB000');
      hud.log(
        'SYS',
        `${location.hostname.split('.')[0]} asks for its own account: sign in or create one on this page. The password stays yours. RADAR fills the form the moment you are in.`,
        'dim',
      );
    };
    if (WORKDAY) for (let i = 0; i < 12 && !accountWall() && !hasForm(entry.packet); i++) await sleep(500);
    if (accountWall()) {
      if (AUTO) return park(hud, ['this site needs you to sign in']);
      tellWall();
      if (!(await formAppears(entry.packet, () => false, 1800))) return;
      hud.state('FILLING');
      return session(entry.packet, entry.version, hud).catch((e) => crashed(hud, e));
    }
    const inFrame = () => !!fromFrame;
    // A form embedded in a frame reports within a few seconds: only then say there is none yet.
    // No form yet: press the page's own Apply / I'm interested button once, and give the form a moment to open.
    if (!hasForm(entry.packet) && !fromFrame && openForm()) {
      hud.log('SYS', "opened the form with the page's own Apply button", 'dim');
      await formAppears(entry.packet, inFrame, 6);
    }
    // The employer's thank-you page after a form RADAR filled (Greenhouse /confirmation, Lever /thanks): that is the
    // send, logged by itself instead of waiting for ✓ I SUBMITTED IT.
    if (entry.report && !fromFrame) {
      for (let i = 0; i < 8 && !hasForm(entry.packet); i++) {
        if (confirmedPath() || confirmations() > 0) {
          const text = pageText().replace(/\s+/g, ' ').slice(0, 300);
          const res = await ask({ type: 'submitted', confirmation: { url: location.href, text } });
          if (res && res.ok) return logged(hud, res);
          break;
        }
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    if (!(await formAppears(entry.packet, inFrame, 3)) && !fromFrame) {
      hud.state('WAITING');
      hud.log(
        'SYS',
        entry.report
          ? 'RADAR filled the form on the previous page. Sent it? Press ✓ I SUBMITTED IT.'
          : 'no form here yet: open it (its Apply button) and RADAR fills it as it appears',
        'dim',
      );
    }
    const watchWall = AUTO ? null : setInterval(() => accountWall() && tellWall(), 1000);
    // An app that draws its "expired" page after loading (SmartRecruiters): seen while waiting for the form.
    let goneLate = false;
    const stop = () => inFrame() || (goneLate = postingGone(true));
    const appeared = await formAppears(entry.packet, stop, AUTO ? 90 : WORKDAY ? 1800 : 600);
    clearInterval(watchWall);
    if (goneLate) return reportGone();
    if (!appeared) {
      if (fromFrame) return;
      if (AUTO) return park(hud, ['the form did not appear']);
      hud.state('NO FORM', '#FF5555');
      return hud.log('ERR', 'no application form appeared on this page', 'err');
    }
    // A required recorded video (Workable's 1-2 minute intro): RADAR cannot make one, so it fills nothing here.
    const video = questions().find(
      (q) =>
        q.required &&
        (q.kind === 'file'
          ? radarPreflight.wantsVideoFile(q.label, besideText(q.el))
          : radarPreflight.asksVideo(q.label)),
    );
    if (video) {
      if (AUTO) return park(hud, ['the form asks for a recorded video']);
      hud.state('VIDEO', '#FFB000');
      hud.log('YOU', `this form wants a recorded video ("${video.label.slice(0, 80)}"), so RADAR left it alone`, 'you');
      return hud.log('SYS', 'record it yourself if you want this job; RADAR fills nothing here', 'dim');
    }
    // ZERO-DAY never works on a form that asks for no AI help; HACK fills its facts and leaves the writing to you.
    if (AUTO) {
      readNoAi(entry.packet, null);
      if (noAi) return park(hud, ['the form says not to use AI tools']);
    }
    hud.state('FILLING');
    await session(entry.packet, entry.version, hud).catch((e) => crashed(hud, e));
  }

  (TOP ? runInPage : runInFrame)();
})();
