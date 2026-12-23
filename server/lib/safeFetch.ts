import { lookup } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { HttpError } from './http.ts';

const MAX_BYTES = 2 * 1024 * 1024;

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) blocked.addSubnet(net, prefix, 'ipv4');

// For IPv6 only global unicast (2000::/3) is allowed, minus ranges that tunnel to IPv4.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
const tunnel6 = new BlockList();
tunnel6.addSubnet('2001::', 32, 'ipv6');
tunnel6.addSubnet('2002::', 16, 'ipv6');

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return global6.check(address, 'ipv6') && !tunnel6.check(address, 'ipv6');
  return false;
}

// Runs at connect time, so the address that is checked is the address that is used.
const publicLookup: LookupFunction = (hostname, options, callback) => {
  lookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err, '', 0);
    if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address))) {
      return callback(new Error('That address is not a public host'), '', 0);
    }
    if (options.all) callback(null, addresses);
    else callback(null, addresses[0]!.address, addresses[0]!.family);
  });
};

export function checkFeedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.replace(/^webcals?:/i, 'https:'));
  } catch {
    throw new HttpError(422, 'Enter a valid calendar address');
  }
  if (url.protocol !== 'https:') throw new HttpError(422, 'The calendar address must start with https:// or webcal://');
  if (url.username || url.password) throw new HttpError(422, 'Addresses with a username or password are not supported');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw new HttpError(422, 'That address is not a public host');
  return url;
}

/** GET a user-supplied https URL: public hosts only, size and time limited. */
export function safeFetchText(raw: string, redirects = 3): Promise<string> {
  const url = checkFeedUrl(raw);
  return new Promise((resolve, reject) => {
    const fail = (message: string) => reject(new HttpError(502, message));
    const req = request(url, { lookup: publicLookup, signal: AbortSignal.timeout(10_000), headers: { accept: 'text/calendar' } }, (res) => {
      const status = res.statusCode ?? 0;
      if (status >= 300 && status < 400 && res.headers.location) {
        res.resume();
        if (!redirects) return fail('The calendar address redirects too many times');
        try {
          resolve(safeFetchText(new URL(res.headers.location, url).href, redirects - 1));
        } catch (err) {
          reject(err);
        }
        return;
      }
      if (status !== 200) {
        res.resume();
        return fail(`The calendar server answered with status ${status}`);
      }
      const chunks: Buffer[] = [];
      let size = 0;
      res.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > MAX_BYTES) {
          fail('The calendar is larger than 2 MB');
          req.destroy();
        } else chunks.push(chunk);
      });
      res.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
      res.on('error', () => fail('The download was interrupted'));
    });
    req.on('error', (err) => fail(err.message === 'That address is not a public host' ? err.message : 'Could not reach the calendar address'));
    req.end();
  });
}
