// The wall between an address someone typed and the server's own network: the database listens on 127.0.0.1, and a cloud
// host answers on 169.254.169.254 with its secrets. Only https to a name whose every address the internet routes gets
// through. publicRequest asks DNS once and connects to the addresses it just checked, so a name cannot point somewhere
// else between the check and the call (DNS rebinding).
import { lookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';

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
  // URL has already turned every spelling of an IPv4 address (2130706433, 0x7f.1, 127.1) into dots.
  const host = u.hostname.replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (isIP(host) || !host.includes('.') || /(^|\.)(localhost|local|internal|intranet|lan|home\.arpa)$/i.test(host))
    return { error: 'Use a public name such as llm.example.com, not an IP address or a name inside your network.' };
  if (u.port && Number(u.port) < 1024) return { error: 'Use the normal https port, or one above 1023.' };
  return { url: u.origin + u.pathname.replace(/\/+$/, '') };
}

/** The name leads into a private network. The one failure that is told apart: the person who typed it can fix it. */
export class PrivateAddressError extends Error {}

type Resolve = (
  host: string,
  options: { all: true },
  done: (err: NodeJS.ErrnoException | null, found: LookupAddress[]) => void,
) => void;

/** DNS for one connection: hands over the name's addresses only when every one of them is public. */
export const guardedLookup =
  (resolve: Resolve = lookup): LookupFunction =>
  (host, options, done) =>
    resolve(host, { ...options, all: true }, (err, found) => {
      if (err) return done(err, '');
      if (!found.length || !found.every((a) => publicAddress(a.address)))
        return done(new PrivateAddressError('That address is inside a private network. Use a public one.'), '');
      if (options.all) done(null, found);
      else done(null, found[0].address, found[0].family);
    });

/**
 * One https request to a server someone else named. No redirects are followed, the answer is cut off above `maxBytes`,
 * and `signal` bounds the whole exchange, the answer included.
 */
export async function publicRequest(
  url: string,
  init: { method: 'GET' | 'POST'; headers: Record<string, string>; body?: string; signal: AbortSignal },
  { maxBytes = 2_000_000, resolve = lookup as Resolve } = {},
): Promise<{ status: number; text: string }> {
  // Here too, not only when it was saved: Node skips DNS, and with it the check, for an address that is already an IP.
  const { error } = publicUrl(url);
  if (error) throw new PrivateAddressError(error);
  return new Promise((ok, fail) => {
    const req = request(
      url,
      {
        method: init.method,
        headers: { ...init.headers, 'accept-encoding': 'identity' },
        signal: init.signal,
        lookup: guardedLookup(resolve),
        agent: false, // never a socket some other code opened
      },
      (res) => {
        const parts: Buffer[] = [];
        let size = 0;
        res.on('data', (part: Buffer) => {
          size += part.length;
          if (size > maxBytes) req.destroy(new Error('The answer is too large.'));
          else parts.push(part);
        });
        res.on('error', fail);
        res.on('end', () => ok({ status: res.statusCode ?? 0, text: Buffer.concat(parts).toString('utf8') }));
      },
    );
    req.on('error', fail);
    req.end(init.body);
  });
}
