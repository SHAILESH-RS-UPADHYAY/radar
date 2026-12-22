import { createServer, type AddressInfo } from 'node:net';
import type { LookupAddress } from 'node:dns';
import { describe, expect, it, vi } from 'vitest';
import { guardedLookup, PrivateAddressError, publicAddress, publicRequest, publicUrl } from './public';

const names =
  (...ips: string[]) =>
  (_: string, __: { all: true }, done: (e: null, found: LookupAddress[]) => void) =>
    done(
      null,
      ips.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })),
    );

describe('which addresses are public', () => {
  // Both ends of every range, and the public address next to it.
  it.each([
    ['this host', ['0.0.0.0', '0.255.255.255'], '1.0.0.0'],
    ['10/8', ['10.0.0.0', '10.255.255.255'], '11.0.0.0'],
    ['100.64/10', ['100.64.0.0', '100.127.255.255'], '100.128.0.0'],
    ['loopback', ['127.0.0.0', '127.0.0.1', '127.255.255.255'], '128.0.0.1'],
    ['link-local and cloud metadata', ['169.254.0.0', '169.254.169.254', '169.254.255.255'], '169.255.0.1'],
    ['172.16/12', ['172.16.0.0', '172.31.255.255'], '172.32.0.0'],
    ['192.168/16', ['192.168.0.0', '192.168.255.255'], '192.169.0.0'],
    ['documents and tests', ['192.0.0.1', '192.0.2.1', '198.18.0.1', '198.19.255.255', '203.0.113.9'], '198.20.0.0'],
    ['multicast and reserved', ['224.0.0.1', '239.255.255.255', '240.0.0.1', '255.255.255.255'], '223.255.255.255'],
    ['IPv6 loopback and unspecified', ['::1', '::'], '2606:4700:4700::1111'],
    ['fc00::/7', ['fc00::', 'fd00::1', 'fdff:ffff::1'], '2a00:1450:4009::200e'],
    ['fe80::/10', ['fe80::1', 'febf::1', 'fe80::1%eth0'], '2400:cb00::1'],
    ['IPv4 inside IPv6', ['::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '64:ff9b::7f00:1'], '2620:fe::fe'],
    ['6to4, Teredo, documents', ['2002:7f00:1::', '2001:0:7f00:1::', '2001:db8::1', '3fff::1'], '2003::1'],
    ['not an address', ['', 'localhost', '127.0.0.1.nip.io', '1.2.3'], '8.8.8.8'],
  ])('%s', (_, inside, outside) => {
    for (const ip of inside) expect(publicAddress(ip), ip).toBe(false);
    expect(publicAddress(outside), outside).toBe(true);
  });
});

describe('a typed server address', () => {
  it('is stored without a trailing slash', () => {
    expect(publicUrl(' https://LLM.example.com/v1/ ').url).toBe('https://llm.example.com/v1');
    expect(publicUrl('https://llm.example.com:8443/v1').url).toBe('https://llm.example.com:8443/v1');
    expect(publicUrl('https://llm.example.com').url).toBe('https://llm.example.com');
  });

  it.each([
    'http://llm.example.com/v1',
    'ftp://llm.example.com',
    'file:///etc/passwd',
    'llm.example.com/v1',
    '',
    'https://localhost/v1',
    'https://localhost./v1',
    'https://db.localhost/v1',
    'https://supabase-db/v1',
    'https://metadata.google.internal/v1',
    'https://printer.local/v1',
    'https://127.0.0.1/v1',
    'https://127.1/v1',
    'https://2130706433/v1',
    'https://0x7f000001/v1',
    'https://017700000001/v1',
    'https://169.254.169.254/latest/meta-data',
    'https://8.8.8.8/v1',
    'https://[::1]/v1',
    'https://[::ffff:127.0.0.1]/v1',
    'https://user:pass@llm.example.com/v1',
    'https://llm.example.com/v1?key=x',
    'https://llm.example.com/v1#x',
    'https://llm.example.com:22/v1',
    'https://llm.example.com:636/v1',
  ])('refuses %s', (typed) => {
    expect(publicUrl(typed).url).toBeUndefined();
    expect(publicUrl(typed).error).toBeTruthy();
  });
});

describe('a request to a typed address', () => {
  const init = () => ({ method: 'POST' as const, headers: {}, body: '{}', signal: AbortSignal.timeout(5_000) });

  it('never connects when the name leads inside, whatever else it also leads to', async () => {
    let calls = 0;
    const server = createServer((s) => (calls++, s.destroy())).listen(0, '127.0.0.1');
    await new Promise((ok) => server.once('listening', ok));
    const url = `https://llm.example.com:${(server.address() as AddressInfo).port}/v1`;
    for (const ips of [
      ['127.0.0.1'],
      ['10.1.2.3'],
      ['169.254.169.254'],
      ['::1'],
      ['::ffff:127.0.0.1'],
      ['93.184.216.34', '127.0.0.1'],
      ['2606:4700::1111', 'fd00::5'],
      [],
    ])
      await expect(publicRequest(url, init(), { resolve: names(...ips) }), String(ips)).rejects.toBeInstanceOf(
        PrivateAddressError,
      );
    await expect(publicRequest(url.replace('llm.example.com', '127.0.0.1'), init())).rejects.toBeInstanceOf(
      PrivateAddressError,
    );
    server.close();
    expect(calls).toBe(0);
  });

  it('asks DNS for every request and connects to the addresses it checked, in both forms Node asks for', async () => {
    // The name is public when the key is saved and points inside a moment later (DNS rebinding).
    const answers = [['93.184.216.34'], ['127.0.0.1']];
    const resolve = vi.fn((host: string, o: { all: true }, done: (e: null, f: LookupAddress[]) => void) =>
      names(...answers.shift()!)(host, o, done),
    );
    const look = guardedLookup(resolve);
    const ask = (options: object) =>
      new Promise((ok) => look('llm.example.com', options, (err, address, family) => ok(err ?? [address, family])));
    expect(await ask({})).toEqual(['93.184.216.34', 4]);
    expect(await ask({})).toBeInstanceOf(PrivateAddressError);
    answers.push(['93.184.216.34', '2606:4700::1111']);
    expect(await ask({ all: true })).toEqual([
      [
        { address: '93.184.216.34', family: 4 },
        { address: '2606:4700::1111', family: 6 },
      ],
      undefined,
    ]);
    expect(resolve).toHaveBeenCalledTimes(3);
  });
});
