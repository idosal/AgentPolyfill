// Which addresses a download may connect to (A1): those the IANA special-purpose registries don't mark
// as "not globally reachable" (RFC 6890; iana-ipv4-special-registry and iana-ipv6-special-registry).
// The check is on the address the socket connects to, after the name is resolved.

import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { LocalError } from '../../../tasks/core/src/untrusted.ts';

const list = (type: 'ipv4' | 'ipv6', nets: string[]): BlockList => {
    const b = new BlockList();
    for (const n of nets) {
        const [net, bits] = n.split('/') as [string, string];
        b.addSubnet(net, Number(bits), type);
    }
    return b;
};

// Multicast isn't in the registries. No file is fetched from it either.
const V4_SPECIAL = list('ipv4', ['0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24', '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15', '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4']);
const V4_GLOBAL = list('ipv4', ['192.0.0.9/32', '192.0.0.10/32']);
/** Everything global in IPv6 is in here, apart from the NAT64 prefix. */
const V6_UNICAST = list('ipv6', ['2000::/3']);
const V6_SPECIAL = list('ipv6', ['2001::/23', '2001:db8::/32', '2002::/16', '3fff::/20']);
const V6_GLOBAL = list('ipv6', ['2001:1::1/128', '2001:1::2/128', '2001:1::3/128', '2001:3::/32', '2001:4:112::/48', '2001:20::/28', '2001:30::/28']);
/** Holds an IPv4 address in its last 32 bits, and is as global as that address is. */
const NAT64 = list('ipv6', ['64:ff9b::/96']);

function lastFourBytes(v6: string): string | undefined {
    const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(v6);
    if (dotted) return dotted[1];
    // The URL parser writes the shortest form, and groups after `::` may be missing.
    const groups = v6.split('::').at(-1)!.split(':').filter(Boolean).slice(-2).map((g) => parseInt(g, 16));
    while (groups.length < 2) groups.unshift(0);
    return groups.flatMap((g) => [g >> 8, g & 255]).join('.');
}

export function isPublicAddress(address: string): boolean {
    const ip = address.split('%')[0]!;
    if (isIP(ip) === 4) return !V4_SPECIAL.check(ip, 'ipv4') || V4_GLOBAL.check(ip, 'ipv4');
    if (isIP(ip) !== 6) return false;
    if (NAT64.check(ip, 'ipv6')) return isPublicAddress(lastFourBytes(ip) ?? '');
    return V6_UNICAST.check(ip, 'ipv6') && (!V6_SPECIAL.check(ip, 'ipv6') || V6_GLOBAL.check(ip, 'ipv6'));
}

const LOOPBACK = list('ipv4', ['127.0.0.0/8']);
const isLoopbackAddress = (address: string) => (isIP(address) === 4 ? LOOPBACK.check(address, 'ipv4') : address === '::1');

const KINDS = {
    public: { holds: isPublicAddress, why: 'its address leads to a private or local network' },
    loopback: { holds: isLoopbackAddress, why: 'its address is plain http, and not on this computer' }
};
export type Kind = keyof typeof KINDS;

/** Refuses a literal address that isn't of the kind. A name is checked when it is resolved, by `lookupOnly`. */
export function refuseLiteral(url: URL, kind: Kind): void {
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (isIP(host) && !KINDS[kind].holds(host)) throw new LocalError(KINDS[kind].why);
}

type Resolve = (hostname: string, options: { all: true; family?: number | string; hints?: number }, done: (e: NodeJS.ErrnoException | null, addresses: LookupAddress[]) => void) => void;

/** A resolver that hands the socket addresses of one kind only, and fails when a name has none. */
export function lookupOnly(kind: Kind, resolve: Resolve = dnsLookup as unknown as Resolve): LookupFunction {
    return (hostname, options, done) => {
        resolve(hostname, { family: options.family, hints: options.hints, all: true }, (e, found) => {
            if (e) return done(e, '', 0);
            const open = found.filter((a) => KINDS[kind].holds(a.address));
            if (!open.length) return done(new LocalError(KINDS[kind].why) as NodeJS.ErrnoException, '', 0);
            if (options.all) return (done as unknown as (e: null, a: LookupAddress[]) => void)(null, open);
            done(null, open[0]!.address, open[0]!.family);
        });
    };
}
