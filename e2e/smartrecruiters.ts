// SmartRecruiters' one-click form, rebuilt from the live page's DOM (CERN, 2026-12-21): web components with their
// inputs, lists and buttons inside open shadow roots, an option's words slotted into an empty role="option" node, the
// dial code slotted into its picker's button. The live site answers a test browser with 403, so the tests run on this.
// It runs inside the page (page.evaluate), so it uses nothing from outside itself.

export interface SrWindow {
  sr: {
    codeOpens: number;
    trashed: number;
    saved: { kind: string; values: Record<string, string> }[];
    error: string;
    add(kind: 'experience' | 'education', values: Record<string, string>): void;
  };
}

export function buildSmartRecruiters(opts: { history?: boolean; parsed?: boolean } = {}) {
  const state: SrWindow['sr'] = { codeOpens: 0, trashed: 0, saved: [], error: '', add: () => {} };
  (window as unknown as SrWindow).sr = state;
  let ids = 0;
  const el = (tag: string, attrs: Record<string, string> = {}, html = '') => {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    node.innerHTML = html;
    return node;
  };
  const shadow = (host: Element, html = '') => {
    const root = host.attachShadow({ mode: 'open' });
    root.innerHTML = html;
    return root;
  };

  /** <spl-input label="…">: the label and the real input live in its shadow root. */
  const input = (label: string, attrs: Record<string, string> = {}, required = false) => {
    const id = 'spl-form-element_' + ++ids;
    const host = el('spl-input', { label, id, ...(required ? { required: '' } : {}) });
    shadow(host, `<label for="${id}">${label}${required ? '<span aria-hidden="true">*</span>' : ''}</label>`);
    const inner = el('input', { id, type: 'text', 'aria-required': String(required), ...attrs }) as HTMLInputElement;
    host.shadowRoot!.append(inner);
    return { host, inner };
  };
  /** An option as the live page builds it: role="option" two shadow roots deep, holding only slots. */
  const option = (text: string, value: string, extra = '') => {
    const host = el('spl-select-option', { value }, `${text}${extra}`);
    const item = el('spl-dropdown-item', {}, `<spl-truncate>${text}</spl-truncate>`);
    shadow(host).append(item);
    shadow(item, '<div role="option" aria-selected="false" style="display:block;padding:4px"><slot></slot></div>');
    return { host, inner: item.shadowRoot!.querySelector('div')! };
  };
  /** <spl-button>: the host ignores a click, its inner <button> takes it. */
  const button = (text: string, label: string, onClick: () => void) => {
    const host = el('spl-button', { 'aria-label': label, type: 'secondary' }, text);
    shadow(host, '<button type="button"><slot></slot></button>');
    host.shadowRoot!.querySelector('button')!.addEventListener('click', onClick);
    return host;
  };
  /** A search-and-pick box. `keep`: typed text stays without a pick (Title, Company); a place is dropped. */
  const autocomplete = (label: string, names: string[], required: boolean, keep: boolean) => {
    const host = el('spl-autocomplete', { label, ...(required ? { required: '' } : {}) });
    const root = shadow(host, '<div><spl-dropdown></spl-dropdown></div>');
    const dropdown = root.querySelector('spl-dropdown')!;
    shadow(dropdown, '<slot name="trigger"></slot><div><slot name="menu"></slot></div>');
    const menuId = 'menu-spl-form-element_' + (ids + 1);
    const field = input(label, { role: 'combobox', 'aria-controls': menuId, 'aria-autocomplete': 'list' }, required);
    const trigger = el('div', { slot: 'trigger' });
    trigger.append(field.host);
    const menu = el('div', { slot: 'menu', id: menuId, role: 'listbox' });
    dropdown.append(trigger, menu);
    let picked = '';
    let timer = 0;
    field.inner.addEventListener('input', () => {
      clearTimeout(timer);
      const typed = field.inner.value.toLowerCase();
      // The live list comes from the network, a moment after the typing.
      timer = window.setTimeout(() => {
        menu.innerHTML = '';
        if (typed.length < 3) return;
        for (const name of names.filter((n) => n.toLowerCase().startsWith(typed))) {
          const o = option(name, name);
          o.inner.addEventListener('click', () => {
            picked = field.inner.value = name;
            menu.innerHTML = '';
          });
          menu.append(o.host);
        }
      }, 300);
    });
    if (!keep)
      field.inner.addEventListener('blur', () =>
        setTimeout(() => {
          if (field.inner.value !== picked) field.inner.value = picked = '';
        }, 150),
      );
    return { host, input: field.inner, picked: () => (keep ? field.inner.value : picked) };
  };

  const PLACES = [
    'Chandigarh, India',
    'Chandigarh, Tripura, India',
    'Mohali, Punjab, India',
    'Gurugram, Haryana, India',
    'Geneva, Switzerland',
  ];
  const main = document.body.appendChild(el('main', { style: 'display:block;max-width:640px;margin:0 auto' }));
  const names = ['First name', 'Last name', 'Email'].map((l) => input(l, {}, true));
  const city = autocomplete('City', PLACES, true, false);

  // Phone: a dial-code picker (button + list in shadow roots, the code slotted into the button) and a tel input.
  const phone = el('spl-phone-field', { label: 'Phone number', value: '{"country":"CH"}' });
  const phoneRoot = shadow(phone, '<label>Phone number</label><div role="group"></div>');
  const select = el('spl-select', { value: 'CH', splarialabel: 'Country code' });
  const selectRoot = shadow(select, '<spl-dropdown></spl-dropdown>');
  const drop = selectRoot.querySelector('spl-dropdown')!;
  shadow(
    drop,
    '<slot name="trigger"></slot><div id="pop" hidden><slot name="search"></slot><slot name="menu"></slot></div>',
  );
  const code = el(
    'button',
    { slot: 'trigger', type: 'button', role: 'combobox', 'aria-haspopup': 'listbox', 'aria-label': 'Country code' },
    '<slot name="triggerPrefix"></slot>',
  );
  code.setAttribute('aria-expanded', 'false');
  drop.append(
    code,
    el('div', { slot: 'menu', role: 'listbox' }, '<slot></slot>'),
    el('slot', { name: 'search', slot: 'search' }),
  );
  const pop = drop.shadowRoot!.querySelector<HTMLElement>('#pop')!;
  const shown = el('div', { slot: 'triggerPrefix' }, '<span dir="ltr">+41</span>');
  const search = el('spl-dropdown-search', { slot: 'search' });
  shadow(search, '<input type="text" aria-label="Search by country/region or code" role="combobox">');
  const open = (on: boolean) => {
    if (on && pop.hidden) state.codeOpens++;
    pop.hidden = !on;
    code.setAttribute('aria-expanded', String(on));
  };
  code.addEventListener('click', () => open(pop.hidden));
  code.addEventListener('keydown', (e) => e.key === 'Escape' && open(false));
  select.append(search, shown);
  for (const [iso, name, dial] of [
    ['CH', 'Switzerland', '+41'],
    ['IN', 'India', '+91'],
    ['US', 'United States', '+1'],
  ]) {
    const o = option(name, iso, `<span dir="ltr">${dial}</span>`);
    o.host.setAttribute('label', name);
    o.inner.addEventListener('click', () => {
      select.setAttribute('value', iso);
      shown.innerHTML = `<span dir="ltr">${dial}</span>`;
      open(false);
    });
    select.append(o.host);
  }
  const tel = input('', { type: 'tel', 'aria-label': 'Phone number' });
  tel.host.removeAttribute('label');
  tel.host.shadowRoot!.querySelector('label')!.remove();
  phoneRoot.querySelector('div')!.append(select, tel.host);

  // Experience and Education: Add opens the page's own entry form, Save turns it into a card with a trash button.
  const section = (kind: 'experience' | 'education', fields: [string, 'pick' | 'place' | 'text' | 'area'][]) => {
    const box = el(`oc-${kind}`, {}, `<h3>${kind}<span>*</span></h3>`);
    const cards = el('div', { 'data-test': `${kind}-entries` });
    const card = (values: Record<string, string>) => {
      const entry = el(`oc-${kind}-entry`, {}, `<p>${Object.values(values).filter(Boolean).join(' · ')}</p>`);
      entry.append(
        button('', `Delete ${kind} entry`, () => {
          state.trashed++;
          entry.remove();
        }),
      );
      cards.append(entry);
      state.saved.push({ kind, values });
    };
    if (kind === 'experience') state.add = (k, values) => k === kind && card(values);
    const openForm = () => {
      const form = el(`oc-${kind}-edit-form`, {}, `<div data-test="${kind}-edit-form"></div>`);
      const body = form.firstElementChild!;
      const read: Record<string, () => string> = {};
      for (const [label, type] of fields) {
        if (type === 'pick' || type === 'place') {
          const list = type === 'place' ? PLACES : ['AI Engineer', 'NLP Engineer', 'IOTA', 'Chandigarh University'];
          const a = autocomplete(label, list, label === 'Title' || label === 'Institution', type === 'pick');
          body.append(a.host);
          read[label] = a.picked;
        } else if (type === 'area') {
          const host = el('spl-textarea', { label });
          const area = shadow(host, `<label>${label}</label>`).appendChild(el('textarea')) as HTMLTextAreaElement;
          body.append(host);
          read[label] = () => area.value;
        } else {
          const f = input(label);
          body.append(f.host);
          read[label] = () => f.inner.value;
        }
      }
      // The month picker: a read-only box, and a dialog with year arrows and a grid of months.
      const dates: Record<string, HTMLInputElement> = {};
      for (const label of ['From', 'To']) {
        const field = el('spl-date-field', { type: 'month-year', label });
        const picker = shadow(field, `<label>${label}*</label>`).appendChild(el('spl-date-picker'));
        const root = shadow(
          picker,
          `<div><input placeholder="Pick a date" aria-label="${label}" type="text" readonly></div>
           <div aria-label="${label}" role="dialog" hidden>
             <spl-tooltip><input type="number" aria-label="Year"></spl-tooltip>
             <spl-tooltip><span aria-label="Previous year" role="button">‹</span></spl-tooltip>
             <spl-tooltip><span aria-label="Next year" role="button">›</span></spl-tooltip>
             <div role="grid"></div></div>`,
        );
        const box = root.querySelector('input')!;
        const dialog = root.querySelector<HTMLElement>('[role="dialog"]')!;
        const grid = root.querySelector('[role="grid"]')!;
        let year = 2026;
        const draw = () => {
          root.querySelector<HTMLInputElement>('[aria-label="Year"]')!.value = String(year);
          grid.innerHTML = '';
          'January February March April May June July August September October November December'
            .split(' ')
            .forEach((month) => {
              const cell = el('span', { role: 'gridcell', 'aria-label': `${month} 1, ${year}` }, month.slice(0, 3));
              cell.addEventListener('click', () => {
                box.value = `${month.slice(0, 3)} ${year}`;
                dialog.hidden = true;
              });
              grid.append(cell);
            });
        };
        draw();
        box.addEventListener('click', () => (dialog.hidden = false));
        root.querySelector('[aria-label="Previous year"]')!.addEventListener('click', () => (year--, draw()));
        root.querySelector('[aria-label="Next year"]')!.addEventListener('click', () => (year++, draw()));
        body.append(field);
        dates[label] = box;
      }
      const check = el('spl-checkbox', {}, '<div slot="label-content"><span>I currently work here</span></div>');
      const current = shadow(check, '<slot name="label-content"></slot>').appendChild(
        el('input', { type: 'checkbox' }),
      ) as HTMLInputElement;
      body.append(
        check,
        button('Cancel', `Cancel adding ${kind} entry`, () => form.remove()),
        button('Save', `Save ${kind} entry`, () => {
          const values = Object.fromEntries(Object.entries(read).map(([k, get]) => [k, get()]));
          Object.assign(values, { From: dates.From.value, To: current.checked ? 'Present' : dates.To.value });
          if (!values[fields[0][0]] || !values.From || !values.To) return void (state.error = `${kind}: incomplete`);
          form.remove();
          card(values);
          toast.textContent = `${kind[0].toUpperCase()}${kind.slice(1)} entry saved`;
        }),
      );
      box.append(form);
    };
    box.append(button('Add', `Add ${kind} entry`, openForm), cards);
    return box;
  };
  const toast = el('spl-toaster');
  const footer = el('oc-nav-first-page', {}, '<footer style="display:flex;justify-content:flex-end"></footer>');
  const errors = el('ul', { 'data-test': 'validation-summary' });
  footer.firstElementChild!.append(
    button('Next', '', () => {
      const digits = tel.inner.value;
      const bad = !city.picked()
        ? 'Please provide your place of residence'
        : select.getAttribute('value') !== 'IN' || !/^\d{10}$/.test(digits)
          ? 'Please provide a valid phone number'
          : opts.history && state.saved.filter((s) => s.kind === 'experience').length < 1
            ? 'Please add your experience'
            : '';
      errors.textContent = state.error = bad;
      if (bad) return;
      // Page 2: the address changes without a page load, and only the privacy declaration is asked.
      history.pushState({}, '', location.pathname + '/screening');
      main.innerHTML = '';
      const box = el('spl-checkbox', {}, '<div slot="label-content">I have read the privacy notice*</div>');
      shadow(
        box,
        '<input type="checkbox" aria-required="true" aria-label="I have read the privacy notice"><slot name="label-content"></slot>',
      );
      main.append(
        box,
        button('Submit', '', () => (state.error = 'submitted')),
      );
    }),
  );
  main.append(
    ...names.map((n) => n.host),
    city.host,
    phone,
    ...(opts.history
      ? [
          section('experience', [
            ['Title', 'pick'],
            ['Company', 'pick'],
            ['Office location', 'place'],
            ['Description', 'area'],
          ]),
          section('education', [
            ['Institution', 'pick'],
            ['Major', 'text'],
            ['Degree', 'text'],
            ['School location', 'place'],
            ['Description', 'area'],
          ]),
        ]
      : []),
    el('input', { type: 'file', id: 'resume' }),
    errors,
    footer,
    toast,
  );
  // An entry the site's own resume reader made before RADAR got to the form.
  if (opts.parsed)
    state.add('experience', { Title: 'NLP Engineer', Company: 'IOTA', From: 'Feb 2024', To: 'Apr 2024' });
}
