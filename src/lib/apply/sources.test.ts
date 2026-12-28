import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, it } from 'vitest';
import { NEVER_NAME, type FilledField } from './answers';
import { foundFacts, ownSources, proseIn, words } from './sources';

it('reads the words of a page, a README and a page drawn by its script', () => {
  const html = '<style>p{}</style><h1>Asha</h1>\n<p>Builds &amp; ships</p>\n![ci](x.svg)\n<script>var a</script>';
  expect(words(html)).toBe('Asha\nBuilds & ships');
  expect(words('eves: meeting notes\niota-address-parser: an ML prototype')).toBe('eves: meeting notes');
  const js =
    'a("absolute inset-0 p-5 md:p-8 font-mono text-xs tracking-widest"),b("I put models into production and keep them running."),c("x=>{return this.foo bar baz qux quux}")';
  expect(proseIn(js)).toBe('I put models into production and keep them running.');
});

it('leaves every line of another account’s pages in', () => {
  const name = /\((\w+)/.exec(NEVER_NAME.source)![1];
  expect(words(`${name}-parser: an ML prototype`, false)).toBe(`${name}-parser: an ML prototype`);
  const line = `I kept the ${name} data service running for two years.`;
  expect(proseIn(`a("${line}")`)).toBe('');
  expect(proseIn(`a("${line}")`, false)).toBe(line);
});

it('never opens a portfolio link that leads into the server itself', async () => {
  let calls = 0;
  const inside = createServer((_, res) => (calls++, res.end('<p>secret</p>'))).listen(0, '127.0.0.1');
  await new Promise((ok) => inside.once('listening', ok));
  const { port } = inside.address() as AddressInfo;
  for (const host of ['127.0.0.1', 'localhost', '2130706433'])
    expect(await ownSources({ portfolio: `http://${host}:${port}/`, github: '' }), host).toBe('');
  inside.close();
  expect(calls).toBe(0);
});

it('keeps a found fact only when your sources say it word for word', () => {
  const f = (label: string, value: string, over: Partial<FilledField> = {}): FilledField => ({
    name: label,
    label,
    type: 'text',
    required: true,
    value,
    by: 'ai',
    ...over,
  });
  const sources = 'B.E. Computer Science Engineering (AI/ML), Chandigarh University. Uses FastAPI. Yes. 12 LPA. Acme.';
  const found = (fields: FilledField[], learned = {}) => foundFacts(fields, sources, learned, 'Acme');
  expect(found([f('Field of study', 'Computer Science Engineering (AI/ML)')])).toEqual({
    'field of study': 'Computer Science Engineering (AI/ML)',
  });
  expect(found([f('Field of study', 'Computer Science Engineering (AI/ML)')], { 'field of study': 'CSE' })).toEqual({});
  for (const no of [
    f('Favourite framework', 'Django'), // not in the sources
    f('Do you know FastAPI?', 'Yes'),
    f('Expected salary', '12 LPA'),
    f('Why Acme?', 'Uses FastAPI'),
    f('Framework used at Acme', 'FastAPI'),
    f('Main framework', 'FastAPI', { by: 'profile' }),
    f('City', 'Chandigarh'),
  ])
    expect(found([no]), no.label).toEqual({});
});
