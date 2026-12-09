/**
 * What a browser in the Playwright image may reach on this machine, for every project:
 * playwright.config.ts gives the preview's port, tests/drafts.dev.spec.ts the port of its
 * own dev server.
 *
 * scripts/browser-server.ts runs the browsers in the Playwright image and passes the
 * server's endpoint in WS_ENDPOINT; without it they run on this machine. The container has
 * no network, so `exposeNetwork` is the one way out: it decides which host:port of this
 * machine's loopback a browser reaches through the server's tunnel, the one server its
 * project tests: `localhost` and that server's port. Any other connection fails
 * (SECURITY.md).
 */

/**
 * A port as digits from 1 to 65535, or an error naming where it came from. The port goes
 * into exposeNetwork and into URLs, so nothing else, such as `@` or `*`, reaches a host or a
 * pattern.
 */
export function portOf(source: string, port: string): string {
  if (!/^[1-9][0-9]{0,4}$/.test(port) || Number(port) > 65_535) {
    throw new Error(`${source}=${port} is not a port: digits only, 1 to 65535.`);
  }
  return port;
}

/** The connect options of a project whose server listens on `port` of `localhost`. */
export function connectOptions(port: string) {
  const wsEndpoint = process.env.WS_ENDPOINT;
  if (!wsEndpoint) return undefined;
  /* exposeNetwork reads a host without a port as every port: an exact port only. */
  return { wsEndpoint, exposeNetwork: `localhost:${portOf('port', port)}` };
}
