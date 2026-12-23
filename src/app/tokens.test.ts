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
