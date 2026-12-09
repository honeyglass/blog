import { execFileSync, spawn } from 'node:child_process';
import { lookup } from 'node:dns/promises';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { test, expect } from '@playwright/test';
import { newRoutes, routesFromSitemap } from '../scripts/lib/routes.ts';
import { connectOptions } from './connect-options.ts';

/**
 * Guards our own test tooling, not the site. No browser.
 *
 * 1. scripts/lib/routes.ts - how `pnpm run test:watch` notices that a draft
 *    was published: it diffs the sitemap routes across a build and offers to
 *    write the missing baselines. If the diff went blind, publishing would
 *    silently leave both suites without a baseline for the new pages.
 *
 * 2. playwright.config.ts and tests/connect-options.ts - the preview each run
 *    starts on a port of its own, which ends with the run, and what the
 *    browsers in the Playwright image may reach on this machine
 *    (`exposeNetwork`): the tested server's port, nothing else.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

function sitemap(...locs: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8"?><urlset>${locs
    .map(loc => `<url><loc>${loc}</loc></url>`)
    .join('')}</urlset>`;
}

test.describe('scripts/lib/routes.ts', () => {
  let dist: string;

  test.beforeEach(() => {
    dist = mkdtempSync(join(tmpdir(), 'honey-glass-dist-'));
  });

  test.afterEach(() => {
    rmSync(dist, { recursive: true, force: true });
  });

  test('reads the pathnames out of every sitemap-N.xml', () => {
    writeFileSync(
      join(dist, 'sitemap-0.xml'),
      sitemap('https://honey.glass/', 'https://honey.glass/blog/'),
    );
    writeFileSync(join(dist, 'sitemap-1.xml'), sitemap('https://honey.glass/tags/never/'));
    // Neither the index nor stray XML counts as a sitemap page list.
    writeFileSync(join(dist, 'sitemap-index.xml'), sitemap('https://honey.glass/sitemap-0.xml'));
    writeFileSync(join(dist, 'other.xml'), sitemap('https://honey.glass/nope/'));

    expect([...routesFromSitemap(dist)].sort()).toEqual(['/', '/blog/', '/tags/never/']);
  });

  test('returns an empty set when dist/ does not exist', () => {
    expect(routesFromSitemap(join(dist, 'missing'))).toEqual(new Set());
  });

  test('returns an empty set when there is no sitemap', () => {
    mkdirSync(join(dist, 'blog'));
    expect(routesFromSitemap(dist)).toEqual(new Set());
  });

  test('newRoutes reports what a published draft adds, and only that', () => {
    const before = new Set(['/', '/blog/', '/tags/never/']);
    const after = new Set([
      '/',
      '/blog/',
      '/tags/never/',
      '/blog/code-is-cheap-engineering-is-not/',
      '/tags/ai/',
    ]);
    expect(newRoutes(before, after)).toEqual([
      '/blog/code-is-cheap-engineering-is-not/',
      '/tags/ai/',
    ]);
    // A removed route is not "new", and an unchanged sitemap yields nothing.
    expect(newRoutes(after, before)).toEqual([]);
    expect(newRoutes(after, after)).toEqual([]);
  });
});

test.describe('playwright.config.ts', () => {
  /**
   * The config is evaluated in a fresh Node process: this worker has already
   * loaded it once, and ESM modules are not re-evaluated. Node 24 strips the
   * TypeScript types itself.
   */
  type Connect = { wsEndpoint: string; exposeNetwork: string };

  /** Runs `read` with WS_ENDPOINT set to `endpoint` (or unset), as the browser server sets it. */
  function withEndpoint<T>(endpoint: string | undefined, read: () => T): T {
    const before = process.env.WS_ENDPOINT;
    if (endpoint === undefined) delete process.env.WS_ENDPOINT;
    else process.env.WS_ENDPOINT = endpoint;
    try {
      return read();
    } finally {
      if (before === undefined) delete process.env.WS_ENDPOINT;
      else process.env.WS_ENDPOINT = before;
    }
  }
  type Config = {
    baseURL?: string;
    command: string;
    wait: string;
    connect?: Connect;
    devUse: Record<string, unknown>;
  };
  function configWith(env: NodeJS.ProcessEnv): Config {
    const script =
      "import config from './playwright.config.ts';" +
      "const dev = config.projects?.find(p => p.name === 'drafts-dev');" +
      'const { command, wait, ...rest } = config.webServer;' +
      'console.log(JSON.stringify({ baseURL: config.use?.baseURL, command,' +
      ' wait: wait.stdout.source, rest, connect: config.use?.connectOptions, devUse: dev?.use }));';
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: repoRoot,
      env: {
        ...process.env,
        PREVIEW_PORT: undefined,
        WS_ENDPOINT: undefined,
        ...env,
      },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const config = JSON.parse(stdout.trim().split('\n').pop()!);
    // The preview is found by its own output alone: no URL to check, nothing to reuse.
    expect(config.rest).toEqual({ timeout: 15_000 });
    return config;
  }

  test('the tests point at the preview the run started, once it is up', () => {
    expect(configWith({}).baseURL).toBeUndefined();
    expect(configWith({ PREVIEW_PORT: '50123' }).baseURL).toBe('http://localhost:50123/');
  });

  test("reads the preview's port from the server's own Local line only", () => {
    const wait = new RegExp(configWith({}).wait);
    const portIn = (output: string) => output.match(wait)?.groups?.preview_port;
    // As Astro prints it on a terminal, and as JSON where it detects an agent.
    expect(portIn(' astro  v7.3.8 ready in 22 ms\n┃ Local    http://localhost:50067/\n')).toBe(
      '50067',
    );
    expect(
      portIn('{"message":" astro  v7.3.8 ready in 20 ms\\n┃ Local    http://localhost:50065/\\n"}'),
    ).toBe('50065');
    // Another server Astro mentions is not this run's preview.
    expect(
      portIn(
        'Starting a new preview server alongside the one already running at http://localhost:4321 (pid 7).',
      ),
    ).toBeUndefined();
  });

  // tests/drafts.dev.spec.ts sets both from the dev server it starts on a port of its own.
  test('drafts-dev takes no URL and no connect options from the config', () => {
    const { devUse } = configWith({ WS_ENDPOINT: 'ws://127.0.0.1:32768/', PREVIEW_PORT: '50123' });
    expect(devUse).not.toHaveProperty('baseURL');
    expect(devUse).not.toHaveProperty('connectOptions');
  });

  /**
   * Whether a server takes a connection on the port at any address `localhost` names. Vite
   * listens on the first one, `::1` on a Linux runner; a plain connect to `localhost` asks
   * only for the address families the machine has an outside address in, which leaves
   * 127.0.0.1 there. So each address is tried.
   */
  async function listens(port: number): Promise<boolean> {
    const addresses = await lookup('localhost', { all: true });
    const answers = await Promise.all(
      addresses.map(
        ({ address }) =>
          new Promise<boolean>(resolve => {
            const socket = connect({ host: address, port });
            socket.once('connect', () => {
              socket.destroy();
              resolve(true);
            });
            socket.once('error', () => resolve(false));
          }),
      ),
    );
    return answers.includes(true);
  }

  test('the preview ends when the run that holds its stdin ends', async () => {
    const { command, wait } = configWith({});
    // In a process group of its own, so a failed test can still stop all of it.
    const preview = spawn('sh', ['-c', command], {
      cwd: repoRoot,
      detached: true,
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    const ended = new Promise(resolve => preview.on('close', resolve));
    try {
      // Read as Playwright reads it: Astro colours the URL where FORCE_COLOR is set, as on CI.
      const port = await new Promise<number>((resolve, reject) => {
        createInterface({ input: preview.stdout! }).on('line', line => {
          const found = stripVTControlCharacters(line).match(new RegExp(wait))?.groups;
          if (found) resolve(Number(found.preview_port));
        });
        preview.on('close', code => reject(new Error(`the preview ended with ${code}`)));
      });
      expect(await listens(port)).toBe(true);

      preview.stdin!.end();
      await ended;
      expect(await listens(port)).toBe(false);
    } finally {
      if (preview.exitCode === null) process.kill(-preview.pid!, 'SIGKILL');
    }
  });

  test('the browsers in the image reach the tested servers by their exact port', () => {
    const wsEndpoint = 'ws://127.0.0.1:32768/';
    const { connect } = configWith({ WS_ENDPOINT: wsEndpoint, PREVIEW_PORT: '50123' });
    expect(connect).toEqual({ wsEndpoint, exposeNetwork: 'localhost:50123' });
    // In the runner, before the preview is up, there is nothing to reach.
    expect(configWith({ WS_ENDPOINT: wsEndpoint }).connect).toBeUndefined();
    // The dev server's port, as tests/drafts.dev.spec.ts passes it.
    expect(withEndpoint(wsEndpoint, () => connectOptions('50124'))).toEqual({
      wsEndpoint,
      exposeNetwork: 'localhost:50124',
    });
    // Without WS_ENDPOINT the browsers run on this machine: no connect options.
    expect(withEndpoint(undefined, () => connectOptions('50124'))).toBeUndefined();
  });

  // `@` makes the rest the host of a URL, `*` and `,` are patterns to exposeNetwork.
  test('refuses a port that is anything but a port', () => {
    const wsEndpoint = 'ws://127.0.0.1:32768/';
    for (const value of ['@*:1', '4321@evil.example', '1,*', '0', '65536']) {
      expect(
        () => configWith({ WS_ENDPOINT: wsEndpoint, PREVIEW_PORT: value }),
        `PREVIEW_PORT=${value}`,
      ).toThrow(/is not a port/);
      expect(() => withEndpoint(wsEndpoint, () => connectOptions(value)), value).toThrow(
        /is not a port/,
      );
    }
    const highest = configWith({ WS_ENDPOINT: wsEndpoint, PREVIEW_PORT: '65535' });
    expect(highest.connect?.exposeNetwork).toBe('localhost:65535');
    expect(withEndpoint(wsEndpoint, () => connectOptions('65535'))?.exposeNetwork).toBe(
      'localhost:65535',
    );
  });

  // Playwright takes these over the config, and with them its exposeNetwork allow-list.
  test("refuses Playwright's own connect variables", () => {
    const variables = {
      PW_TEST_CONNECT_WS_ENDPOINT: 'ws://127.0.0.1:32768/',
      PW_TEST_CONNECT_EXPOSE_NETWORK: '*',
    };
    for (const [name, value] of Object.entries(variables)) {
      expect(() => configWith({ [name]: value }), name).toThrow(
        /would replace the connect options/,
      );
    }
  });
});
