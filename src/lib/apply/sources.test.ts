import { expect, it } from 'vitest';
import type { FilledField } from './answers';
import { foundFacts, isPublic, proseIn, words } from './sources';

it('reads the words of a page, a README and a page drawn by its script', () => {
  const html = '<style>p{}</style><h1>Asha</h1>\n<p>Builds &amp; ships</p>\n![ci](x.svg)\n<script>var a</script>';
  expect(words(html)).toBe('Asha\nBuilds & ships');
  expect(words('eves: meeting notes\niota-address-parser: an ML prototype')).toBe('eves: meeting notes');
  const js =
    'a("absolute inset-0 p-5 md:p-8 font-mono text-xs tracking-widest"),b("I put models into production and keep them running."),c("x=>{return this.foo bar baz qux quux}")';
  expect(proseIn(js)).toBe('I put models into production and keep them running.');
});

it('never reads an address inside the server network', async () => {
  const at = (address: string) => (async () => [{ address, family: 4 }]) as unknown as Parameters<typeof isPublic>[1];
  expect(await isPublic('https://example.com/', at('93.184.216.34'))).toBe(true);
  for (const ip of ['127.0.0.1', '10.0.0.5', '169.254.169.254', '192.168.1.4', '172.20.0.1'])
    expect(await isPublic('https://example.com/', at(ip)), ip).toBe(false);
  expect(await isPublic('http://example.com/', at('93.184.216.34'))).toBe(false);
  // A public A record does not cover an internal AAAA one (fetch may connect over IPv6).
  const both = (v6: string) =>
    (async () => [
      { address: '93.184.216.34', family: 4 },
      { address: v6, family: 6 },
    ]) as unknown as Parameters<typeof isPublic>[1];
  for (const v6 of ['::1', 'fd00::5', 'fe80::1', '::ffff:169.254.169.254', '::ffff:10.0.0.1'])
    expect(await isPublic('https://example.com/', both(v6)), v6).toBe(false);
  expect(await isPublic('https://example.com/', both('2606:2800:220:1::1'))).toBe(true);
  expect(await isPublic('https://169.254.169.254/latest', at('93.184.216.34'))).toBe(false);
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
