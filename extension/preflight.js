// RADAR · Auto-Fill — the pre-flight checks ZERO-DAY runs before it may press a form's Submit.
//
// Pure functions over a snapshot of the form that fill.js takes: they say "submit", or "park" with every reason, and
// touch nothing. Loaded into the page before fill.js; the repo's tests load this same file and run the same checks.

(() => {
  // CAPTCHAs are never solved, bypassed or worked around: a visible one (or a challenge) parks the job for you.
  // An invisible reCAPTCHA (size=invisible) or one already passed is not a challenge, and does not.
  const CHALLENGE =
    /recaptcha\/api2\/bframe|recaptcha\/enterprise\/bframe|hcaptcha\.com\/.*frame=challenge|arkoselabs|funcaptcha|captcha-delivery\.com/i;
  const WIDGET =
    /recaptcha\/(api2|enterprise)\/anchor(?!.*size=invisible)|hcaptcha\.com\/.*frame=checkbox|challenges\.cloudflare\.com/i;

  /** frames: the page's visible iframes ({ src }); solved: a CAPTCHA token is already there. */
  function captchaIn({ frames, solved }) {
    if (solved) return false;
    return frames.some((f) => CHALLENGE.test(f.src) || WIDGET.test(f.src));
  }

  // Consents you can pre-approve, one class at a time; arbitration and anything unknown always stay yours.
  const CONSENT = [
    ['arbitration', /arbitrat/i],
    [
      'talent_pool',
      /talent (pool|community|network)|future (opportunit|roles|openings)|keep (my|your) (data|information|application) on file/i,
    ],
    ['accurate', /accurate|true(,)? (and )?(correct|complete)|certify|attest/i],
    ['privacy', /privacy|data (processing|protection)|personal (data|information)|gdpr|candidate notice/i],
  ];
  function consentClass(label) {
    const hit = CONSENT.find(([, re]) => re.test(label || ''));
    return hit ? hit[0] : 'other';
  }

  /**
   * Not a consent, whatever words it shares with one: a question about pay ("expectations in terms of compensation",
   * PriceLabs) or about a non-compete agreement. Only "I agree …" wording keeps it one.
   */
  const notConsent = (label) =>
    /\b(salary|compensation|ctc|remuneration|pay (range|expectation)|lpa)\b|non[- ]?compet|non[- ]?solicit|restrictive (covenant|agreement)/i.test(
      label || '',
    ) && !/\b(i|you) (hereby )?(agree|consent|acknowledge|confirm|certify|accept)\b/i.test(label);

  const short = (s) => (s.length > 60 ? s.slice(0, 57) + '…' : s);

  // RADAR's own panel words are never an answer. On 8 Dec 2026 browser autofill typed "RADAR" into the panel's boxes,
  // the panel copied it into every field, and the fuse armed: a field holding them counts as empty, and parks the form.
  const PANEL_TEXT = /^\s*(radar|radar remembers|type here: fills the form, radar remembers)\s*$/i;
  const isPanelText = (value) => PANEL_TEXT.test(String(value || ''));

  /**
   * The decision. snapshot: { https, host, hasForm, needs: [label], consents: [label], leaked: [label], fileInput, resume
   * ('attached' | 'kept' | 'none'), captcha, password, submits, coverage (0–1, or null when RADAR could not read the
   * form ahead) }. Returns { submit, reasons }.
   */
  function preflight(s) {
    const reasons = [];
    if (!s.https) reasons.push('not a secure (https) page');
    if (/(^|\.)(linkedin\.com|indeed\.)/i.test(s.host || '')) reasons.push('LinkedIn and Indeed are never automated');
    if (!s.hasForm) reasons.push('no application form found');
    if (s.captcha) reasons.push('a CAPTCHA is on the form: yours to finish');
    if (s.password) reasons.push('the site wants an account or a sign-in');
    for (const label of s.leaked || []) reasons.push(`RADAR's panel text is in "${short(label)}": not an answer`);
    for (const label of s.consents)
      reasons.push(
        consentClass(label) === 'arbitration'
          ? 'an arbitration agreement: yours to decide'
          : `a consent you have not pre-approved: "${short(label)}"`,
      );
    if (s.needs.length)
      reasons.push(`${s.needs.length} required question${s.needs.length > 1 ? 's' : ''} left: "${short(s.needs[0])}"`);
    if (s.fileInput && s.resume === 'none') reasons.push('no resume PDF attached');
    if (s.submits !== 1) reasons.push(s.submits ? 'more than one Submit button' : 'no Submit button found');
    if (s.coverage !== null && s.coverage < 0.9)
      reasons.push(
        `only ${Math.round(s.coverage * 100)}% of RADAR's answers found their field: is this the right form?`,
      );
    return { submit: reasons.length === 0, reasons };
  }

  // ---- Small pure helpers fill.js uses, kept here so the repo's tests run them ----

  /** A phone number without its country code, for a box whose code is picked apart: "+91 97922 63924" → "9792263924". */
  function localPhone(phone) {
    const s = String(phone || '').trim();
    const digits = s.replace(/\D/g, '');
    if (/^\+/.test(s)) {
      // +91 / +1 / +44 …: the code is 1–3 digits; India and most numbers here leave 10 local digits.
      if (digits.length > 10) return digits.slice(digits.length - 10);
      return digits;
    }
    if (/^00/.test(s) && digits.length > 12) return digits.slice(digits.length - 10);
    if (/^91\d{10}$/.test(digits)) return digits.slice(2);
    return digits || s;
  }

  /**
   * Whose date a bare "Start date month" is: 'Education: ' under a School or Degree box, 'Employment: ' under a Company or
   * Title one, '' when the form does not say. `before` = the labels above it, nearest first (Sigmoid, 2026-12-19).
   */
  function dateSection(label, before) {
    const l = String(label || '').toLowerCase();
    if (!/^\W*(start|end|from|to|month|year)\b/.test(l) || l.split(/\s+/).length > 5) return '';
    for (const b of before.slice(0, 10)) {
      if (/\b(school|university|college|institution|degree|discipline|major|field of study)\b/i.test(b))
        return 'Education: ';
      if (/\b(company|employer|organi[sz]ation|job title|title|position|role)\b/i.test(b)) return 'Employment: ';
    }
    return '';
  }

  /** A suggestion that names the city you typed, as a whole word: "Chandigarh" in "Chandigarh, Chandigarh, India". */
  function namesPlace(option, city) {
    const n = (x) =>
      String(x || '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, ' ')
        .trim();
    const c = n(String(city || '').split(',')[0]);
    return !!c && new RegExp('(^| )' + c + '( |$)').test(n(option));
  }

  /**
   * Which checkbox options are true for you: an option whose words name one of your skills or answers ("React" for
   * "React.js", "Node.js / Express" for "Node.js"). Short names match only as whole words, so "Go" never ticks "Google".
   */
  function matchingChoices(options, values) {
    const n = (x) =>
      String(x || '')
        .toLowerCase()
        .replace(/\.js\b/g, '')
        .replace(/[^a-z0-9+#]+/g, ' ')
        .trim();
    const want = values.map(n).filter(Boolean);
    return options.filter((o) => {
      const t = n(o);
      if (!t) return false;
      return want.some((w) => {
        if (w === t) return true;
        const whole = (a, b) => new RegExp('(^| )' + b.replace(/[+#]/g, '\\$&') + '( |$)').test(a);
        return (w.length >= 2 && whole(t, w)) || (t.length >= 3 && whole(w, t));
      });
    });
  }

  /** The file name a form gets: First_Last_Resume.pdf / First_Last_Cover_Letter.pdf, no stray spaces. */
  function fileName(fullName, kind) {
    const who = String(fullName || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w.replace(/[^\p{L}\p{N}-]/gu, ''))
      .filter(Boolean)
      .join('_');
    const what = kind === 'cover' ? 'Cover_Letter' : 'Resume';
    return (who ? who + '_' : '') + what + '.pdf';
  }

  /**
   * The auto-send fuse's clock, by wall-clock time: a hidden tab throttles timers, so time left is always worked out
   * from timestamps. Only hold() and resume() change it; nothing else (tab switches, clicks) does.
   */
  function fuseClock(ms, now = Date.now()) {
    let left = ms;
    let due = now + ms;
    let held = false;
    return {
      left: (t = Date.now()) => (held ? left : Math.max(0, due - t)),
      held: () => held,
      hold(t = Date.now()) {
        if (!held) [left, held] = [Math.max(0, due - t), true];
      },
      resume(t = Date.now()) {
        if (held) [due, held] = [t + left, false];
      },
    };
  }

  /**
   * The most years of experience a job's text asks for ("1+ year of LLMs" beside "10-15 years of experience" is 10), or
   * null. Only a number next to "experience" counts: the company's age, an age limit or a vesting term does not.
   */
  function yearsAsked(text) {
    const t = String(text || '');
    let most = null;
    for (const m of t.matchAll(/\b(\d{1,2})\s*\+?\s*(?:(?:-|–|—|to)\s*(\d{1,2})\s*\+?\s*)?(?:years?|yrs?)\b/gi)) {
      const min = parseInt(m[1], 10);
      if (min > 20 || (m[2] && (+m[2] > 20 || +m[2] < min))) continue;
      const after = t.slice(m.index + m[0].length, m.index + m[0].length + 40).toLowerCase();
      const before = t.slice(Math.max(0, m.index - 30), m.index).toLowerCase();
      if (!/experience|\bexp\b/.test(before + ' ' + after)) continue;
      if (/\b(old|older|of age|ago|vest|contract)/.test(after) || /\b(last|past|next|every)\s*$/.test(before)) continue;
      most = Math.max(most ?? 0, min);
    }
    return most;
  }

  /** A question that wants a recorded video ("Record a 1-2 minute video introducing yourself"), not one about video. */
  const asksVideo = (label) =>
    /\b(record|upload|submit|attach|share|send)\b[^.?]{0,30}\bvideo\b|\bvideo\s+(introduction|intro|interview|response|answer|pitch|resume|cv|cover letter|message)\b|\b\d+\s*(?:-|–|to)?\s*\d*\s*min(?:ute)?s?\b[^.?]{0,20}\bvideo\b/i.test(
      String(label || ''),
    );

  /**
   * An upload that wants a video: its label or the text beside it says video, Loom or recording. Never what the box
   * accepts: Ashby's own Resume box lists video/* (Empirical Security, Mastra, Kin, 2026-12-19). A resume never is one.
   */
  const wantsVideoFile = (label, near = '') => {
    const says = (t) => /\bvideos?\b|\bloom\b|\brecord(ing|ed)?\b/i.test(String(t || ''));
    if (/\b(resume|résumé|cv|curriculum vitae)\b/i.test(String(label || ''))) return /\bvideo\b/i.test(label);
    return says(label) || says(near);
  };

  /**
   * "If yes, please provide details" hangs on the question before it: which answer it waits for ('yes' or 'no'), or ''
   * for a question that stands alone.
   */
  function followUp(label) {
    const t = String(label || '').replace(/["'‘’“”]/g, '');
    const m =
      /^\W*if (?:the answer (?:to .{0,40}?)?(?:is|was) |your answer (?:is|was) |you (?:answered|selected|chose|said|ticked) )?(yes|no|so)\b/i.exec(
        t,
      ) ||
      /^\W*(?:please |kindly )?(?:provide|explain|specify|describe|give|share|list|elaborate|state)\b.{0,60}\bif (?:you (?:answered|selected|chose|said) |your answer (?:is|was) )?(yes|no|so)\b/i.exec(
        t,
      );
    return m ? (/no/i.test(m[1]) ? 'no' : 'yes') : '';
  }

  /**
   * The sentence that asks for no AI help ("Please avoid AI-generated responses", PriceLabs), or ''. One about AI work
   * ("review AI-generated code") does not count. The server has the same rule (noAiRule in answers.ts).
   */
  function noAiRule(text) {
    for (const raw of String(text || '').split(/[.!?\n]+(?=\s|$)/)) {
      const s = raw.replace(/\s+/g, ' ').trim();
      const ai = '(?:ai|a\\.i\\.|chatgpt|llms?|artificial intelligence)\\b';
      const has = (re) => new RegExp(re, 'i').test(s);
      const about =
        has(
          '\\b(answers?|respon\\w*|appl(y|ying|ication\\w*)|writ\\w+|cover letters?|submi\\w+|own words|please)\\b',
        ) && !has('\\bwith or without\\b');
      if (
        has(
          "\\b(do not|don['’]?t|must not|never|may not|should not|cannot) (use|rely on|submit|paste|copy|send) (\\w+[ ,]+){0,3}" +
            ai,
        ) ||
        (about && has('\\b(avoid|refrain from|without) (\\w+ ){0,4}' + ai)) ||
        (about &&
          has(ai + '[- ](generated|written|assisted)') &&
          has("\\b(avoid|no|not|without|reject\\w*|disqualif\\w*|discard\\w*|don['’]?t|spot|detect)\\b"))
      )
        return s.slice(0, 120);
    }
    return '';
  }

  /** The number an answer gives a numbers-only box: "3.84 LPA (…)" → "3.84", "USD 40k" → "40000", "INR 1,25,000" → "125000". */
  function bareNumber(text) {
    const t = String(text || '').replace(/\d{1,3}(?:,\d{2,3})*,\d{3}\b/g, (n) => n.replace(/,/g, ''));
    const m = /(\d+(?:[.,]\d+)?)\s*(k\b)?/i.exec(t);
    return m ? String(Number(m[1].replace(',', '.')) * (m[2] ? 1000 : 1)) : '';
  }

  /** A box asking to let AI or automated tools process your application ("I consent to AI-assisted screening"). */
  const aiConsent = (label) => {
    const t = String(label || '').toLowerCase();
    return (
      /\b(ai|a\.i\.|artificial intelligence|automated|automation|machine learning|algorithm\w*)\b/.test(t) &&
      /\b(application|candidacy|data|information|profile|resume|cv|hiring|recruit\w*|selection|screening|assessment)\b/.test(
        t,
      ) &&
      /\b(consent|agree|opt|permission|allow|acknowledge|accept)/.test(t)
    );
  };

  /** The start date a date picker gets for "Immediately": 1 Jan, or two weeks from today when that comes first. */
  function startDay(now = new Date()) {
    const soon = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 14);
    const jan = new Date(now.getFullYear() + 1, 0, 1);
    return jan < soon ? jan : soon;
  }

  globalThis.radarPreflight = {
    preflight,
    captchaIn,
    consentClass,
    notConsent,
    isPanelText,
    localPhone,
    namesPlace,
    dateSection,
    matchingChoices,
    fileName,
    fuseClock,
    yearsAsked,
    asksVideo,
    wantsVideoFile,
    followUp,
    bareNumber,
    noAiRule,
    aiConsent,
    startDay,
  };
})();
