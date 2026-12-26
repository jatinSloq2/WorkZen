import { lookup as dnsLookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';
import { fieldError } from './errors';

/** Protection against server-side request forgery: we only ever call public addresses over https. */
const blocked = new BlockList();
for (const [net, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, bits, 'ipv4');
}
// IPv6: only global unicast (2000::/3) is allowed, minus the ranges that tunnel to other addresses.
const global6 = new BlockList();
global6.addSubnet('2000::', 3, 'ipv6');
for (const [net, bits] of [['2001::', 32], ['2001:db8::', 32], ['2002::', 16]] as const) {
  blocked.addSubnet(net, bits, 'ipv6');
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blocked.check(address, 'ipv4');
  if (family === 6) return global6.check(address, 'ipv6') && !blocked.check(address, 'ipv6');
  return false;
}

/** A test replaces this. */
export const resolver = {
  lookup: (host: string) => dnsLookup(host, { all: true, verbatim: true }),
};

/** Every address of the host must be public, or none is used. */
export async function resolvePublic(host: string) {
  const bare = host.replace(/^\[|\]$/g, '');
  const family = isIP(bare);
  const addresses = family ? [{ address: bare, family }] : await resolver.lookup(bare);
  if (addresses.length === 0 || !addresses.every((a) => isPublicAddress(a.address))) {
    throw new Error('The address is not a public internet address');
  }
  return addresses;
}

/** For saving a URL. Sending checks again, because DNS can change. */
export async function assertSafeUrl(value: string): Promise<URL> {
  const refuse = (message: string) => fieldError(422, 'UNSAFE_URL', 'url', message);
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw refuse('Enter a full https address');
  }
  if (url.protocol !== 'https:') throw refuse('Only https addresses are allowed');
  if (url.username || url.password) throw refuse('Do not put a user name or password in the address');
  try {
    await resolvePublic(url.hostname);
  } catch {
    throw refuse('That address cannot be reached from the internet');
  }
  return url;
}
