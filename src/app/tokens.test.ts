// The type scale and the text colours every page is set in. Sizes, letter spacing and text colours come from the
// tokens in globals.css; a component that sets its own small size, wide spacing or faded colour fails here. Each
// look's text colours are read from looks.css and must reach 4.5:1 on every surface that look has.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOOKS } from '@/lib/ui/looks';
import { contrast, mix } from '@/test/contrast';

const globals = readFileSync('src/app/globals.css', 'utf8');
const looksCss = readFileSync('src/app/looks.css', 'utf8');

const walk = (dir: string, ext: RegExp): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name), ext) : ext.test(e.name) ? [join(dir, e.name).replace(/\\/g, '/')] : [],
  );
const vars = (block: string): Record<string, string> =>
  Object.fromEntries([...block.matchAll(/(--[\w-]+):\s*([^;]+);/g)].map((m) => [m[1], m[2].trim()]));
/** Every match of `find` in the files, as `file: match`. */
const hits = (files: string[], find: RegExp, keep: (m: RegExpMatchArray) => boolean = () => true) =>
  files.flatMap((f) =>
    [...readFileSync(f, 'utf8').matchAll(find)].filter(keep).map((m) => `${f.replace('src/', '')}: ${m[0]}`),
  );

const theme = vars(globals.match(/@theme\s*{([^}]+)}/)![1]);
const px = (value: string) => parseFloat(value) * (value.trim().endsWith('rem') ? 16 : 1);
const components = walk('src', /\.tsx$/);
const sheets = walk('src', /\.css$/);

describe('the type scale', () => {
  it('has labels of 12 px, captions of 12 px or more and body text of 14 px on a phone and 15 px on a laptop', () => {
    const [capMin, , capMax] = theme['--text-xs'].replace(/^clamp\(|\)$/g, '').split(',');
    const [bodyMin, , bodyMax] = theme['--text-sm'].replace(/^clamp\(|\)$/g, '').split(',');
    expect(px(theme['--text-label'])).toBeGreaterThanOrEqual(12);
    expect(px(capMin)).toBeGreaterThanOrEqual(12);
    expect(px(capMax)).toBeLessThan(px(bodyMin));
    expect(px(bodyMin)).toBeGreaterThanOrEqual(14);
    expect(px(bodyMax)).toBeGreaterThanOrEqual(15);
    expect(+theme['--text-sm--line-height']).toBeGreaterThanOrEqual(1.5);
    expect(+theme['--text-xs--line-height']).toBeGreaterThanOrEqual(1.5);
  });

  it('spaces small labels like words', () => {
    const label = parseFloat(theme['--tracking-label']);
    expect(label).toBeGreaterThanOrEqual(0.04);
    expect(label).toBeLessThanOrEqual(0.08);
  });

  it('no component sets text under 12 px', () => {
    expect(hits(components, /\btext-\[([\d.]+)(px|rem)\]/g, (m) => px(m[1] + m[2]) < 12)).toEqual([]);
    const size = /\bfont(?:-size)?:[^;{}]*?(?<![\w.-])([\d.]+)(px|rem)(?=[\s/;])/g;
    expect(hits(sheets, size, (m) => px(m[1] + m[2]) < 12)).toEqual([]);
  });

  it('no component sets thin text', () => {
    expect(hits(components, /\bfont-(?:thin|extralight|light)\b/g)).toEqual([]);
  });

  it('font-sans and font-mono are fonts RADAR loads itself', () => {
    // Tailwind's own stacks name the device's fonts. A phone can swap those for a script face, and no laptop shows it.
    const inline = vars(globals.match(/@theme inline\s*{([^}]+)}/)![1]);
    expect(inline['--font-sans']).toBe('var(--look-body, var(--font-inter))');
    expect(inline['--font-mono']).toBe('var(--look-mono, var(--font-jetbrains))');
  });

  it('wide letter spacing is left to two large headings', () => {
    const wide = hits(components, /\btracking-(?:widest|\[([\d.]+)em\])/g, (m) => !m[1] || +m[1] > 0.08);
    expect(wide.sort()).toEqual([
      'app/page.tsx: tracking-[0.15em]',
      'components/site/footer/CockpitLook.tsx: tracking-[0.3em]',
    ]);
  });
});

describe('text colours', () => {
  const names = [
    ...Object.keys(theme).filter((k) => k.startsWith('--color-')),
    '--color-white',
    '--color-black',
    '--color-ink-soft',
  ]
    .map((k) => k.replace('--color-', ''))
    .sort((a, b) => b.length - a.length);

  it('no component fades a text colour', () => {
    const faded = new RegExp(`(?<![\\w-])text-(?:${names.join('|')})/\\d+`, 'g');
    // A switched-off button is the one place: a control that cannot be pressed needs no contrast.
    expect(hits(components, faded)).toEqual(['components/settings/OpenQuestions.tsx: text-phosphor/35']);
  });

  it('no component sets a text colour of its own, so every look can re-ink it', () => {
    // The briefing terminal keeps one syntax palette in every look. looks.css re-inks the two greys listed here.
    const own = hits(
      components.filter((f) => !f.endsWith('/JobTerminal.tsx')),
      /(?<![\w-])text-\[#[0-9a-f]{3,8}\]/gi,
    );
    expect([...new Set(own)].sort()).toEqual([
      'app/page.tsx: text-[#9CA3AF]',
      'components/site/SiteNav.tsx: text-[#8a9a8e]',
    ]);
    for (const grey of ['#9CA3AF', '#8a9a8e'])
      expect(looksCss, grey).toContain(`[data-mode='light']:not([data-look]) [class*='text-[${grey}]']`);
  });

  // Every look as the page sees it: RADAR's own palette, with the look's shades over it.
  const radar: Record<string, string> = { '--color-white': '#ffffff', '--color-black': '#000000', ...theme };
  const blocks = [
    ...looksCss.matchAll(/^(?:\[data-look='(\w+)'\]|\[data-mode='light'\]:not\(\[data-look\]\))\s*{([^}]+)}/gm),
  ]
    .filter((m) => m[2].includes('--color-void'))
    .map((m): [string, Record<string, string>] => [m[1] ?? 'radar-light', { ...radar, ...vars(m[2]) }]);
  const palettes: [string, Record<string, string>][] = [['radar', radar], ...blocks];
  const INKS =
    'phosphor phosphor-soft phosphor-low phosphor-mid ink dim white hud-cyan hud-amber hud-red hud-violet hud-pink hud-rose';

  it('reads every look', () => {
    expect(palettes.map(([name]) => name).sort()).toEqual(
      LOOKS.map((l) => (l.mode ? `${l.id}-${l.mode}` : l.id)).sort(),
    );
  });

  // The strongest tint text is read on: bg-phosphor/15 behind any text, and a status colour or the quiet grey at 15%
  // behind its own text (a chip, a stage of C2 · OPS).
  const TINT = 0.15;

  it.each(palettes)('%s: text reaches 4.5:1 on the page, a panel and a card, plain and tinted', (_, look) => {
    const shade = (name: string) => look['--color-' + name];
    const plain = [shade('void'), mix(shade('black'), 0.65, shade('void')), shade('black')];
    if (look['--look-card-bg']?.startsWith('#')) plain.push(look['--look-card-bg']);
    const grounds = [...plain, ...plain.map((ground) => mix(shade('phosphor'), TINT, ground))];
    const inks = Object.fromEntries(INKS.split(' ').map((n) => [n, shade(n)]));
    // text-ink-soft, as globals.css mixes it.
    inks['ink-soft'] = mix(shade('ink'), 0.82, shade('void'));
    const low: string[] = [];
    const read = (what: string, ink: string, ground: string) => {
      const ratio = contrast(ink, ground);
      if (ratio < 4.5) low.push(`${what} ${ink} on ${ground}: ${ratio.toFixed(2)}`);
    };
    for (const [name, ink] of Object.entries(inks)) {
      // hud-rose is one prompt glyph in the scan log, which stands on the plain panel.
      for (const ground of name === 'hud-rose' ? plain : grounds) read(name, ink, ground);
      if (name.startsWith('hud-') || name === 'dim')
        for (const ground of plain) read(name + ' on its own tint', ink, mix(ink, TINT, ground));
    }
    // A filled button carries its label in the panel colour, over the accent, its hover shade and the look's gradient.
    const fills = [shade('phosphor'), shade('phosphor-hi'), ...(look['--look-solid']?.match(/#[0-9a-f]{6}\b/gi) ?? [])];
    for (const fill of fills) read('label', shade('black'), fill);
    expect(low).toEqual([]);
  });

  // The navigation (section-nav.css) takes every colour from the look. Its shades are the look's accent mixed into
  // its panel colour, and the lit ones run past the tint above: a lit sign is 27% accent, the honeycomb's open cell
  // 36%. Each row is something read there: the rule that inks it, the rules that put a shade behind it (none: its own
  // rule does), and the ratio it needs. An icon needs 3:1, and so do the dim zeros a lit counter is padded with.
  const navCss = readFileSync('src/components/dashboard/section-nav.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const plate = ["[data-deck='patch'] .dk-in"];
  const cell = ["[data-deck='hive'] .dk-lamp::before"];
  const openCell = ["[data-deck='hive'] [aria-current='page'] .dk-lamp::before"];
  const petal = ['& .dk-face::before'];
  const openPetal = ["& [aria-current='page'] .dk-face::before"];
  const sign = ["[data-bar='tags'] .sec-face"];
  const litSign = ["[data-bar='tags'] [aria-current='page'] .sec-face"];
  const NAV: [what: string, ink: string, grounds: string[], need?: number][] = [
    ['patch bay: a name', '.dk-it', plate],
    ['patch bay: an icon and a count', "[data-deck='patch'] :is(.dk-lamp, .dk-ct)", plate],
    ['patch bay: the open section', "[data-deck='patch'] [aria-current='page'] :is(.dk-face, .dk-lamp, .dk-ct)", plate],
    ['patch bay: SIGNAL', "[data-deck='patch'] .dk-src", plate],
    ["honeycomb: a cell's icon", "[data-deck='hive'] .dk-lamp", cell, 3],
    ["honeycomb: a cell's count", "[data-deck='hive'] .dk-ct", [...cell, ...petal]],
    ["honeycomb: the open cell's icon", "[data-deck='hive'] [aria-current='page'] .dk-lamp", openCell, 3],
    ["honeycomb: the open cell's count", "[data-deck='hive'] [aria-current='page'] .dk-ct", openCell],
    ["flower: a cell's name", '.dk-it', petal],
    ["flower: a cell's icon", '& .dk-lamp', petal, 3],
    ["flower: the open cell's name", "& [aria-current='page'] .dk-face", openPetal],
    ["flower: the open cell's icon and count", "& [aria-current='page'] :is(.dk-lamp, .dk-ct)", openPetal],
    ['counters: a wheel', '.dk-cell', []],
    ["counters: a wheel's leading zero", '.dk-zero', ['.dk-cell']],
    ["counters: the open one's wheels", "[data-deck='odo'] [aria-current='page'] .dk-cell", []],
    [
      "counters: the open one's leading zero",
      "[data-deck='odo'] [aria-current='page'] .dk-zero",
      ["[data-deck='odo'] [aria-current='page'] .dk-cell"],
      3,
    ],
    ['counters: an icon', "[data-deck='odo'] .dk-lamp", [], 3],
    [
      "counters: the open one's icon",
      "[data-deck='odo'] [aria-current='page'] .dk-lamp",
      ["[data-deck='odo'] .dk-lamp"],
      3,
    ],
    ["counters: the open one's name", "[data-deck='odo'] [aria-current='page'] :is(.dk-name, .dk-short)", []],
    ["signs: a sign's name", sign[0], []],
    ["signs: the lit sign's name", litSign[0], []],
    ["signs: a sign's icon", "[data-deck='tags'] .dk-lamp", sign, 3],
    ["signs: the lit sign's icon", "[data-deck='tags'] [aria-current='page'] .dk-lamp", litSign, 3],
    // In its own well on a laptop, on the sign itself where the sign is small.
    ["signs: a sign's count", "[data-deck='tags'] .dk-ct", ["[data-deck='tags'] .dk-ct", ...sign]],
    ["signs: the lit sign's count", "[data-deck='tags'] [aria-current='page'] .dk-ct", litSign],
    ["signs on a phone: a sign's count", '.sec-ct', sign],
    ["signs on a phone: the lit sign's count", "[data-bar='tags'] [aria-current='page'] .sec-ct", litSign],
    ["signs on a phone: the lit sign's icon", "[data-bar='tags'] [aria-current='page'] .sec-lamp", litSign, 3],
    ['rail: a count', "[data-deck='rail'] .dk-ct", []],
    ['rail: the open count', "[data-deck='rail'] [aria-current='page'] .dk-ct", ["[data-deck='rail'] .dk-ct"]],
    ['rail: a name', '.dk-it', ["[data-deck='rail'] .deck"]],
    ['rail: the open name', "[data-deck='rail'] [aria-current='page'] .dk-face", ["[data-deck='rail'] .deck"]],
    ["rail: the open scope's icon", "[data-deck='rail'] [aria-current='page'] .dk-lamp", [], 3],
    ["rail: the card's name", '.dk-fly b', ["[data-deck='rail'] .dk-fly"]],
    ["rail: the card's line", '.dk-fly small', ["[data-deck='rail'] .dk-fly"]],
    ["scopes: a scope's icon", "[data-bar='scope'] .sec-lamp", [], 3],
    ["scopes: the open scope's icon", "[data-bar='scope'] [aria-current='page'] .sec-lamp", [], 3],
    ["file tabs: a tab's name", '.sec-item', ["[data-bar='dossier'] .sec-face::before"]],
    [
      "file tabs: the open tab's name",
      ".sec-item[aria-current='page']",
      ["[data-bar='dossier'] [aria-current='page'] .sec-face::before"],
    ],
    ['horizon: a name', "[data-bar='horizon'] .sec-item", ["[data-bar='horizon'] .sec-name"]],
    [
      'horizon: the open name',
      "[data-bar='horizon'] .sec-item[aria-current='page']",
      ["[data-bar='horizon'] .sec-name"],
    ],
    ["horizon: a lamp's icon", "[data-bar='horizon'] .sec-lamp", [], 3],
    ["horizon: the open lamp's icon", "[data-bar='horizon'] [aria-current='page'] .sec-lamp", [], 3],
    ['horizon: a count', "[data-bar='horizon'] .sec-ct", []],
    ['horizon: the open count', "[data-bar='horizon'] [aria-current='page'] .sec-ct", ["[data-bar='horizon'] .sec-ct"]],
  ];
  /** What the rules with exactly this selector set for a property, in this look's colours. */
  const navColours = (look: Record<string, string>, selector: string, property: 'color' | 'background') => {
    const exact = selector.replace(/[$()*+.?[\\\]^{|}]/g, '\\$&');
    const rules = [...navCss.matchAll(new RegExp(`^ *${exact} \\{([^{}]*)\\}`, 'gm'))].map((rule) => rule[1]);
    const set = property === 'color' ? 'color' : 'background(?:-color)?';
    return [...rules.join(';').matchAll(new RegExp(`(?<![\\w-])${set}:([^;]+)`, 'g'))].flatMap((value) =>
      [...value[1].matchAll(/var\(--(color-[\w-]+|nv-soft|nv-(\d+))\)/g)].map((shade) =>
        shade[1] === 'nv-soft'
          ? mix(look['--color-ink'], 0.82, look['--color-void'])
          : shade[2]
            ? mix(look['--color-phosphor'], +shade[2] / 100, look['--color-black'])
            : look['--' + shade[1]],
      ),
    );
  };
  /** A row's inks and the shades behind them. */
  const navPair = (look: Record<string, string>, [, ink, grounds]: (typeof NAV)[number]) => ({
    inks: navColours(look, ink, 'color'),
    shades: (grounds.length ? grounds : [ink]).flatMap((rule) => navColours(look, rule, 'background')),
  });

  it("the navigation's shades are the accent in the panel colour, and its text is only ever one of the look's inks", () => {
    // What navColours takes each name to mean.
    const shades = [...navCss.matchAll(/(--nv-(\d+)): ([^;]+);/g)];
    expect(shades.length).toBeGreaterThan(8);
    for (const [, name, share, value] of shades)
      expect(value, name).toBe(`color-mix(in srgb, var(--color-phosphor) ${share}%, var(--color-black))`);
    expect(navCss).toContain('--nv-soft: color-mix(in srgb, var(--color-ink) 82%, var(--color-void));');
    const inks = [...navCss.matchAll(/(?<![\w-])color:\s*([^;]+);/g)].map((set) => set[1]);
    expect(inks.length).toBeGreaterThan(40);
    expect(inks.filter((ink) => !/^var\(--(color-[\w-]+|nv-soft)\)$/.test(ink))).toEqual([]);
    // Every row finds its ink and a shade behind it: a rule that was renamed fails here, and is not skipped below.
    for (const row of NAV) {
      const { inks: found, shades: behind } = navPair(radar, row);
      expect(found.length, row[0] + ': ink').toBeGreaterThan(0);
      expect(behind.length, row[0] + ': shade').toBeGreaterThan(0);
    }
  });

  it.each(palettes)("%s: the navigation's text reaches 4.5:1 and its icons 3:1 on their shades", (_, look) => {
    const low: string[] = [];
    for (const row of NAV) {
      const { inks, shades } = navPair(look, row);
      for (const ink of inks)
        for (const shade of shades) {
          const ratio = contrast(ink, shade);
          if (ratio < (row[3] ?? 4.5)) low.push(`${row[0]}: ${ink} on ${shade} is ${ratio.toFixed(2)}`);
        }
    }
    expect(low).toEqual([]);
  });

  it("RADAR's quieter ink (.ink-quiet) still reads inside the colours it is used in", () => {
    const quiet = parseFloat(globals.match(/:root\s*{[^}]*--quiet:\s*([\d.]+)%/)![1]) / 100;
    const soft = mix(theme['--color-ink'], 0.82, theme['--color-void']);
    const parents = ['phosphor', 'phosphor-low', 'ink', 'hud-cyan', 'hud-amber', 'hud-red', 'hud-violet', 'hud-pink'];
    for (const ink of [...parents.map((n) => theme['--color-' + n]), soft])
      for (const ground of [theme['--color-void'], '#000000'])
        expect(contrast(mix(ink, quiet, theme['--color-void']), ground), `${ink} at ${quiet}`).toBeGreaterThanOrEqual(
          4.5,
        );
  });
});
