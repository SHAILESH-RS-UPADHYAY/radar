import { createServer as createWebServer, type RequestListener, type Server } from 'node:http';
import { createServer, type AddressInfo, type LookupFunction } from 'node:net';
import type { LookupAddress } from 'node:dns';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { guardedLookup, PrivateAddressError, publicAddress, publicPage, publicRequest, publicUrl } from './public';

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
      await expect(
        publicRequest(url, init(), { lookup: guardedLookup(names(...ips)) }),
        String(ips),
      ).rejects.toBeInstanceOf(PrivateAddressError);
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

describe('a page found in a job, on a website or in a profile', () => {
  let server: Server | undefined;
  afterEach(() => server?.close());
  /** A website of the test's own. Every name leads to it, except the ones that lead inside. */
  const serve = async (answer: RequestListener) => {
    server = createWebServer(answer).listen(0, '127.0.0.1');
    await new Promise((ok) => server!.once('listening', ok));
    return `:${(server.address() as AddressInfo).port}`;
  };
  const lookup: LookupFunction = (host, options, done) =>
    host.startsWith('inside.')
      ? guardedLookup(names('127.0.0.1'))(host, options, done)
      : options.all
        ? done(null, [{ address: '127.0.0.1', family: 4 }])
        : done(null, '127.0.0.1', 4);
  const open = (url: string, maxBytes?: number, headers: (u: URL) => Record<string, string> = () => ({})) =>
    publicPage(url, { headers, signal: AbortSignal.timeout(5_000) }, { lookup, maxBytes });

  it('follows redirects, says where it ended, and sends each site its own headers only', async () => {
    const seen: string[] = [];
    const port = await serve((req, res) => {
      seen.push(`${req.headers.host} ${req.url} ${req.headers['x-key'] ?? '-'}`);
      if (req.url === '/job?id=1') res.writeHead(302, { location: 'http://b.example.com' + port + '/moved' }).end();
      else if (req.url === '/moved') res.writeHead(301, { location: '/here?x=2#top' }).end();
      else res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('\ufeffकाम मिला'));
    });
    const page = await open(`http://a.example.com${port}/job?id=1`, undefined, (u): Record<string, string> =>
      u.hostname === 'a.example.com' ? { 'x-key': 'secret' } : {},
    );
    expect(page).toEqual({ status: 200, url: `http://b.example.com${port}/here?x=2#top`, text: 'काम मिला' });
    expect(seen).toEqual([
      `a.example.com${port} /job?id=1 secret`,
      `b.example.com${port} /moved -`,
      `b.example.com${port} /here?x=2 -`,
    ]);
  });

  it.each([
    'http://127.0.0.1:5432/',
    'http://169.254.169.254/latest/meta-data/',
    'http://[::1]/',
    'http://localhost:8000/',
    'http://supabase-db:5432/',
    'http://inside.example.com:8000/',
    'https://inside.example.com/',
    'http://user:pass@b.example.com/',
    'http://b.example.com:22/',
    'file:///etc/passwd',
  ])('never goes to %s, asked for or sent there', async (location) => {
    let calls = 0;
    const port = await serve((_, res) => (calls++, res.writeHead(302, { location }).end()));
    await expect(open(location)).rejects.toBeInstanceOf(PrivateAddressError);
    expect(calls).toBe(0);
    await expect(open(`http://a.example.com${port}/`)).rejects.toBeInstanceOf(PrivateAddressError);
    expect(calls).toBe(1);
  });

  it('gives up on a circle, on an answer that is too large, also once unpacked, and on one it cannot read', async () => {
    const port = await serve((req, res) => {
      if (req.url === '/circle') res.writeHead(302, { location: '/circle' }).end();
      else if (req.url === '/zip') res.writeHead(200, { 'content-encoding': 'gzip' }).end(gzipSync('a'.repeat(1e6)));
      else if (req.url === '/broken') res.writeHead(200, { 'content-encoding': 'gzip' }).end('no gzip');
      else if (req.url === '/br') res.writeHead(200, { 'content-encoding': 'br' }).end('?');
      else res.end('a'.repeat(1e6));
    });
    const at = (path: string) => open(`http://a.example.com${port}${path}`, 100_000);
    await expect(at('/circle')).rejects.toThrow('redirects');
    await expect(at('/plain')).rejects.toThrow('too large');
    await expect(at('/zip')).rejects.toThrow('too large');
    await expect(at('/broken')).rejects.toThrow();
    await expect(at('/br')).rejects.toThrow('packed');
  });

  it('does not wait for a server that switches protocols or hangs up', async () => {
    let answer = 'HTTP/1.1 101 Switching Protocols\r\nUpgrade: x\r\nConnection: Upgrade\r\n\r\n';
    const raw = createServer((s) => {
      s.on('error', () => {});
      s.once('data', () => (answer ? s.write(answer) : s.end()));
    }).listen(0, '127.0.0.1');
    await new Promise((ok) => raw.once('listening', ok));
    const url = `http://a.example.com:${(raw.address() as AddressInfo).port}/`;
    const started = Date.now();
    await expect(open(url)).rejects.toThrow('No answer');
    answer = '';
    await expect(open(url)).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(2_000);
    raw.close();
  });
});
