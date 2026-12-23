import { BlockList, isIP } from 'node:net';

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

/** Errors whose message is safe to show to the user. */
export class UserError extends Error {}

export function checkFeedUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.replace(/^webcals?:/i, 'https:'));
  } catch {
    throw new UserError('Enter a valid calendar address');
  }
  if (url.protocol !== 'https:') throw new UserError('The calendar address must start with https:// or webcal://');
  if (url.username || url.password) throw new UserError('Addresses with a username or password are not supported');
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (isIP(host) && !isPublicAddress(host)) throw new UserError('That address is not a public host');
  return url;
}
