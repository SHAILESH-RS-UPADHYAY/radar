// The wall between an address someone else wrote and the server's own network: the database listens on 127.0.0.1, and a
// cloud host answers on 169.254.169.254 with its secrets. Only a name whose every address the internet routes gets
// through. A request asks DNS once and connects to the addresses it just checked, so a name cannot point somewhere else
// between the check and the call (DNS rebinding).
//   publicRequest  your own AI server: https, no redirects
//   publicPage     a job's page, a company's site, a portfolio: http too, and redirects, each one checked the same way
import { lookup as systemLookup, Resolver, type LookupAddress } from 'node:dns';
import * as http from 'node:http';
import * as https from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { pipeline } from 'node:stream';
import { createGunzip } from 'node:zlib';

// IANA's special-purpose ranges: none of them is a server on the internet.
const special = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local: cloud metadata
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  ['224.0.0.0', 3], // multicast, reserved, broadcast
] as const)
  special.addSubnet(net, bits, 'ipv4');
// IPv6 is routed inside 2000::/3 only, which leaves out ::1, fc00::/7, fe80::/10, ::ffff:127.0.0.1 and 64:ff9b::/96. The
// ranges below sit inside it but wrap an IPv4 address (Teredo, 6to4) or are for documents.
const routed = new BlockList();
routed.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
] as const)
  special.addSubnet(net, bits, 'ipv6');

/** Whether the internet routes this IP address. False for anything private, local or unreadable. */
export function publicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !special.check(ip, 'ipv4');
  return family === 6 && routed.check(ip, 'ipv6') && !special.check(ip, 'ipv6');
}

/** What keeps a host or port out, if anything. */
function refused({ hostname, port }: URL): string | undefined {
  // URL has already turned every spelling of an IPv4 address (2130706433, 0x7f.1, 127.1) into dots.
  const host = hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host) || !host.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/i.test(host))
    return 'Use a public name such as llm.example.com, not an IP address or a name inside your network.';
  if (port && Number(port) < 1024) return 'Use the normal https port, or one above 1023.';
}

/** A typed server address as it is stored ("https://llm.example.com/v1"), or what is wrong with it. */
export function publicUrl(typed: string): { url: string; error?: undefined } | { url?: undefined; error: string } {
  let u: URL;
  try {
    u = new URL(typed.trim());
  } catch {
    return { error: 'That is not a full address. It looks like https://llm.example.com/v1.' };
  }
  if (u.protocol !== 'https:') return { error: 'The address must start with https://.' };
  if (u.username || u.password || u.search || u.hash)
    return { error: 'The address cannot have a password, a ? or a # in it.' };
  const error = refused(u);
  return error ? { error } : { url: u.origin + u.pathname.replace(/\/+$/, '') };
}

/** The name leads into a private network. The one failure that is told apart: the person who typed it can fix it. */
export class PrivateAddressError extends Error {}

type Resolve = (
  host: string,
  options: { all: true },
  done: (err: NodeJS.ErrnoException | null, found: LookupAddress[]) => void,
) => void;

// Not the system's lookup, which waits in two of Node's few threads: two names whose servers never answer would hold up
// every other connection this server opens.
const addresses: Resolve = (host, all, done) => {
  // A new one each time: it reads the machine's name servers once, when it is made.
  const dns = new Resolver({ timeout: 3_000, tries: 2 });
  dns.resolve4(host, (none, v4) => {
    // Node found no name server to ask (it happens on Windows). Whoever owns the name cannot cause this.
    if (none?.code === 'ECONNREFUSED')
      return systemLookup(host, { all: true, family: 4 }, (err, found) =>
        err ? systemLookup(host, all, done) : done(null, found),
      );
    if (!none && v4.length)
      return done(
        null,
        v4.map((address) => ({ address, family: 4 })),
      );
    dns.resolve6(host, (err, v6) => done(err, err ? [] : v6.map((address) => ({ address, family: 6 }))));
  });
};

/** DNS for one connection: hands over the name's addresses only when every one of them is public. */
export const guardedLookup =
  (resolve: Resolve = addresses): LookupFunction =>
  (host, options, done) =>
    resolve(host, { ...options, all: true }, (err, found) => {
      if (err) return done(err, '');
      if (!found.length || !found.every((a) => publicAddress(a.address)))
        return done(new PrivateAddressError('That address is inside a private network. Use a public one.'), '');
      if (options.all) done(null, found);
      else done(null, found[0].address, found[0].family);
    });

interface Init {
  method: 'GET' | 'POST';
  headers: Record<string, string>;
  body?: string;
  /** Bounds the whole exchange, the answer included. */
  signal: AbortSignal;
}
interface Limits {
  /** An answer above this is cut off. It counts unpacked: a small gzip can hold gigabytes. */
  maxBytes?: number;
  /** DNS, replaced in tests. */
  lookup?: LookupFunction;
}

const exchange = (url: URL, init: Init, { maxBytes = 2_000_000, lookup = guardedLookup() }: Limits) =>
  new Promise<{ status: number; text: string; location?: string }>((ok, fail) => {
    let answered = false;
    const req = (url.protocol === 'http:' ? http : https).request(
      url,
      {
        method: init.method,
        headers: { ...init.headers, 'accept-encoding': 'gzip' },
        signal: init.signal,
        lookup,
        agent: false, // never a socket some other code opened
      },
      (res) => {
        answered = true;
        const packed = res.headers['content-encoding']?.toLowerCase() || 'identity';
        const body = packed === 'gzip' ? pipeline(res, createGunzip(), () => {}) : res;
        const parts: Buffer[] = [];
        let size = 0;
        const stop = (why: string) => {
          fail(new Error(why));
          req.destroy();
        };
        body.on('error', fail);
        body.on('data', (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) stop('The answer is too large.');
          else parts.push(part);
        });
        body.on('end', () =>
          ok({
            status: res.statusCode ?? 0,
            text: new TextDecoder().decode(Buffer.concat(parts)),
            location: res.headers.location,
          }),
        );
        if (packed !== 'gzip' && packed !== 'identity') stop('The answer is packed in a way nobody asked for.');
      },
    );
    req.on('error', fail);
    // A server that answers "101 Switching Protocols" gets hung up on, and Node says nothing more about it.
    req.on('close', () => answered || fail(new Error('No answer.')));
    req.end(init.body);
  });

/** One https request to a server someone named. No redirects are followed. */
export async function publicRequest(url: string, init: Init, limits: Limits = {}) {
  // Here too, not only when it was saved: Node skips DNS, and with it the check, for an address that is already an IP.
  const { error } = publicUrl(url);
  if (error) throw new PrivateAddressError(error);
  const { status, text } = await exchange(new URL(url), init, limits);
  return { status, text };
}

const MAX_HOPS = 10;

/**
 * A page at an address found in a job, on a website or in a profile. Redirects are followed one by one, so that each
 * address on the way meets the wall, and `headers` is asked for each: what is meant for one site is sent to no other.
 */
export async function publicPage(
  address: string,
  init: { headers: (url: URL) => Record<string, string>; signal: AbortSignal },
  limits: Limits = {},
): Promise<{ status: number; url: string; text: string }> {
  let url = new URL(address);
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    const plain = /^https?:$/.test(url.protocol) && !url.username && !url.password;
    const error = plain ? refused(url) : 'Only a web address without a password can be opened.';
    if (error) throw new PrivateAddressError(error);
    const page = await exchange(url, { method: 'GET', headers: init.headers(url), signal: init.signal }, limits);
    if (!page.location || page.status < 300 || page.status > 399)
      return { status: page.status, url: url.href, text: page.text };
    url = new URL(page.location, url);
  }
  throw new Error('Too many redirects.');
}

/** publicPage where a fetch is expected: a job feed on a host that a company's page linked to. */
export async function publicFetch(url: string, { headers, signal }: RequestInit): Promise<Response> {
  const page = await publicPage(
    url,
    { headers: () => headers as Record<string, string>, signal: signal ?? AbortSignal.timeout(20_000) },
    { maxBytes: 10_000_000 },
  );
  return new Response(page.text, { status: page.status });
}
