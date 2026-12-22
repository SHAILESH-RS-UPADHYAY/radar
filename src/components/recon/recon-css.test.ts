// The shades of Recon's looks: text needs 4.5:1 on what it stands on, the border of a field and a focus ring 3:1.
import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const css = readFileSync('src/components/recon/recon.css', 'utf8');

/** The colours set in the rule that starts with `rule`, by their names without the prefix. */
function shades(rule: string): Record<string, string> {
  const [, after] = css.split(rule);
  const own = after.split(/[{}]/)[0];
  return Object.fromEntries([...own.matchAll(/--(?:color|rc)-([\w-]+): (#[0-9a-f]{6});/g)].map((m) => [m[1], m[2]]));
}
const light = (hex: string) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const v = parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
    return sum + weight * (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  }, 0);
const contrast = (a: string, b: string) => {
  const [dark, bright] = [light(a), light(b)].sort((x, y) => x - y);
  return (bright + 0.05) / (dark + 0.05);
};

const night = shades(".rc[data-recon='night'] {");
const desk = shades(".rc[data-recon='dossier'] {");
const paper = shades('.rc-left, .rc-counts > div) {');
const FILE = '#f3ead7';
const TAB = '#d9cbaa';

it.each([
  ['Night Ops', night, [night.void, night.black, '#0f1e17'], 'white ink dim label phosphor hud-amber hud-cyan hud-red'],
  // The second one is the desk where the lamp shines brightest.
  ['the desk', desk, [desk.void, '#423624'], 'white ink dim label link'],
  ['a folder tab', paper, [TAB], 'ink dim hud-amber hud-red'],
  ['the file', paper, [FILE], 'ink dim hud-amber hud-red link have'],
])('%s: all text can be read', (_, look, grounds, names) => {
  for (const ground of grounds)
    for (const name of names.split(' '))
      expect(contrast(look[name], ground), `${name} on ${ground}`).toBeGreaterThanOrEqual(4.5);
});

it('fields and focus rings can be seen, and the chosen look can be read', () => {
  expect(contrast(night.field, night.black)).toBeGreaterThanOrEqual(3);
  expect(contrast(paper.field, FILE)).toBeGreaterThanOrEqual(3);
  expect(contrast(desk.focus, desk.void)).toBeGreaterThanOrEqual(3);
  expect(contrast(paper.focus, TAB)).toBeGreaterThanOrEqual(3);
  for (const look of [night, desk]) expect(contrast(look.white, look.chosen)).toBeGreaterThanOrEqual(4.5);
});
