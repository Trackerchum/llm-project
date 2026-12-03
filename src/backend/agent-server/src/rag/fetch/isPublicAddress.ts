import net from "node:net";

/** Addresses that are not on the public internet: loopback, private networks, link-local, reserved, multicast. */
const blocked = new net.BlockList();
[
	["0.0.0.0", 8],
	["10.0.0.0", 8],
	["100.64.0.0", 10],
	["127.0.0.0", 8],
	["169.254.0.0", 16],
	["172.16.0.0", 12],
	["192.0.0.0", 24],
	["192.0.2.0", 24],
	["192.88.99.0", 24],
	["192.168.0.0", 16],
	["198.18.0.0", 15],
	["198.51.100.0", 24],
	["203.0.113.0", 24],
	["224.0.0.0", 4],
	["240.0.0.0", 4],
].forEach(([address, prefix]) => blocked.addSubnet(address as string, prefix as number, "ipv4"));
[
	["::", 128],
	["::1", 128],
	["64:ff9b:1::", 48],
	["100::", 64],
	["2001::", 23],
	["2001:db8::", 32],
	["fc00::", 7],
	["fe80::", 10],
	["fec0::", 10],
	["ff00::", 8],
].forEach(([address, prefix]) => blocked.addSubnet(address as string, prefix as number, "ipv6"));

/** The IPv4 address embedded in an IPv4-mapped (::ffff:a.b.c.d) or NAT64 (64:ff9b::a.b.c.d) IPv6 address. */
const embeddedIpv4 = (address: string): string | null => {
	const match = /^(?:::ffff:|64:ff9b::)(?:(\d+\.\d+\.\d+\.\d+)|([0-9a-f]{1,4}):([0-9a-f]{1,4}))$/i.exec(address);
	if (!match) {
		return null;
	}
	if (match[1]) {
		return match[1];
	}
	const high = parseInt(match[2], 16);
	const low = parseInt(match[3], 16);
	return [high >> 8, high & 0xff, low >> 8, low & 0xff].join(".");
};

/** Is `address` (an IP literal) a public internet address that it is safe to let the agent connect to? */
const isPublicAddress = (address: string): boolean => {
	const unbracketed = address.replace(/^\[|\]$/g, "");
	const family = net.isIP(unbracketed);
	if (family === 4) {
		return !blocked.check(unbracketed, "ipv4");
	}
	if (family === 6) {
		const ipv4 = embeddedIpv4(unbracketed);
		return ipv4 ? isPublicAddress(ipv4) : !blocked.check(unbracketed, "ipv6");
	}
	return false;
};

export { isPublicAddress };
