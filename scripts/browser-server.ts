/**
 * Runs a command with the browsers of the official Playwright image:
 *
 *   node scripts/browser-server.ts playwright test --project=visual
 *
 * The screenshot baselines are made by the browser in that image, locally
 * (Docker, through colima on a Mac) and on CI alike, so there is one set of
 * them. The image runs `playwright run-server` and nothing else; the tests, the
 * build and the preview stay on this machine. The command gets the server's
 * endpoint in WS_ENDPOINT, and playwright.config.ts connects every browser to
 * it.
 *
 * The image tag follows @playwright/test in pnpm-lock.yaml. The server is the
 * playwright-core from node_modules, copied into the container, so it is the
 * version the tests run with and nothing is fetched from npm. A copy rather
 * than a bind mount: colima shares only the home directory with its VM.
 *
 * The container has no network (`--network=none`): no interface but loopback,
 * so no way to the internet, to the Docker host or to its gateway. The server
 * listens on the container's loopback, and this script carries each connection
 * to it through `docker exec`. The browsers reach this machine only through
 * that connection, by Playwright's exposeNetwork tunnel (playwright.config.ts).
 *
 * The container lives as long as this script. Its command ends when its stdin
 * closes, and this script holds the other end of that pipe, so the container
 * ends and `--rm` removes it however this script ends, killed included.
 *
 * When no Docker answers, it starts colima, and stops it again once the
 * container ended and no other container runs on it; a colima that was already
 * running stays on. A kill that no process can catch, SIGKILL, leaves colima
 * running.
 */

import { spawn, spawnSync, type ChildProcess, type StdioOptions } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, type AddressInfo, type Server } from 'node:net';
import { dirname } from 'node:path';
import { createInterface } from 'node:readline';
import { SIGNALS } from './lib/signals.ts';

/** The port run-server listens on inside the container. */
const SERVER_PORT = 3000;
const READY_TIMEOUT_MS = 30_000;
const DOCKER_INFO_TIMEOUT_MS = 10_000;

/**
 * The container's command. It prints its id, waits for the go once
 * playwright-core is copied in, then runs the server until its stdin closes or
 * the server ends. A job in the background reads /dev/null instead of stdin,
 * so the pipe is handed to it as fd 3. SIGKILL, because run-server can hang in
 * its graceful shutdown of a browser, and it holds nothing to save.
 */
const CONTAINER_SCRIPT = `
echo "started $(cat /etc/hostname)"
read -r go || exit 0
exec 3<&0
node /playwright-core/cli.js run-server --port=${SERVER_PORT} --host=127.0.0.1 &
server=$!
(cat <&3 >/dev/null; kill -KILL $server) &
wait $server 2>/dev/null
`;

/** One connection to the server, run inside the container by `docker exec`. */
const RELAY_SCRIPT = `
const server = require('net').connect(${SERVER_PORT}, '127.0.0.1');
process.stdin.pipe(server);
server.pipe(process.stdout);
server.on('error', () => process.exit(1));
`;

/** The two processes a signal has to reach. */
type Running = { container?: ChildProcess; command?: ChildProcess };

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error('Usage: node scripts/browser-server.ts <command> [args...]');
  process.exit(2);
}

let startedColima = false;
try {
  startedColima = ensureDocker();
  process.exitCode = await runWithServer(imageFromLockfile(), playwrightCore(), command, args);
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally {
  if (startedColima) stopColima();
}

/** Starts the server, runs the command against it and ends the container again. */
async function runWithServer(
  image: string,
  core: string,
  command: string,
  args: string[],
): Promise<number> {
  const running: Running = {};
  for (const signal of SIGNALS) process.on(signal, () => stop(running, signal));
  const container = startContainer(image);
  running.container = container;
  const output = linesOf(container);
  let relay: Server | undefined;
  try {
    relay = await startRelay(await serve(container, output, core));
    const endpoint = `ws://127.0.0.1:${(relay.address() as AddressInfo).port}/`;
    running.command = spawn(command, args, { stdio: 'inherit', env: commandEnv(endpoint) });
    return await exitCodeOf(running.command);
  } finally {
    relay?.close();
    container.stdin?.end();
    await ended(container);
  }
}

/**
 * A signal reaches the command, and the container ends with it. Before the
 * command runs, closing the pipe ends the start.
 */
function stop(running: Running, signal: NodeJS.Signals): void {
  running.command?.kill(signal);
  running.container?.stdin?.end();
}

/** Starts colima when no Docker daemon answers; true when it did. */
function ensureDocker(): boolean {
  const info = spawnSync('docker', ['info'], { stdio: 'ignore', timeout: DOCKER_INFO_TIMEOUT_MS });
  if (info.status === 0) return false;
  console.log('▸ Docker is not reachable; starting colima');
  tool('colima', ['start'], 'inherit');
  return true;
}

/**
 * Stops the colima this script started, unless another container still runs on
 * it, such as that of a `pnpm run test:watch` started meanwhile, or Docker cannot
 * say. A failure leaves the exit code of the command as it is, since the tests'
 * result stands; the message names the way out.
 */
function stopColima(): void {
  let others: string;
  try {
    others = tool('docker', ['ps', '--quiet']);
  } catch (error) {
    console.error(`${(error as Error).message} colima stays on; stop it with \`colima stop\`.`);
    return;
  }
  if (others !== '') {
    console.log('▸ leaving colima on: another container still runs on it');
    return;
  }
  console.log('▸ stopping colima, which this run started');
  try {
    tool('colima', ['stop'], 'inherit');
  } catch (error) {
    console.error(`${(error as Error).message} Stop it yourself with \`colima stop\`.`);
  }
}

/**
 * The image of the one @playwright/test version the lockfile holds. A version
 * is digits and dots only, so nothing else can reach the image reference.
 */
function imageFromLockfile(): string {
  const lockfile = readFileSync(new URL('../pnpm-lock.yaml', import.meta.url), 'utf8');
  const versions = new Set(
    Array.from(lockfile.matchAll(/^ {2}'@playwright\/test@(\d+\.\d+\.\d+)':$/gm), m => m[1]),
  );
  if (versions.size !== 1) {
    throw new Error(
      `pnpm-lock.yaml must hold exactly one version of @playwright/test, found: ${[...versions].join(', ') || 'none'}.`,
    );
  }
  return `mcr.microsoft.com/playwright:v${[...versions][0]}-resolute`;
}

/** The folder of the playwright-core that @playwright/test uses. */
function playwrightCore(): string {
  const test = createRequire(import.meta.url).resolve('@playwright/test');
  const playwright = createRequire(test).resolve('playwright');
  return dirname(createRequire(playwright).resolve('playwright-core'));
}

/**
 * Runs the container attached, its stdin a pipe from this script, without a
 * network. `--init`, `--ipc=host` and `pwuser` follow Playwright's Docker
 * guide. Docker's own messages, such as the progress of a pull, go to the
 * terminal.
 */
function startContainer(image: string): ChildProcess {
  const container = spawn(
    'docker',
    [
      'run',
      '--rm',
      '--interactive',
      '--init',
      '--ipc=host',
      '--user=pwuser',
      '--workdir=/home/pwuser',
      '--network=none',
      image,
      'sh',
      '-c',
      CONTAINER_SCRIPT,
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  );
  container.on('error', error => console.error(error.message));
  return container;
}

/** Collects what the container prints, to wait for a line and to show it on a failure. */
function linesOf(container: ChildProcess): string[] {
  const lines: string[] = [];
  createInterface({ input: container.stdout! }).on('line', line => lines.push(line));
  return lines;
}

/** Copies playwright-core in, starts the server, and returns the container's id once it listens. */
async function serve(container: ChildProcess, output: string[], core: string): Promise<string> {
  const [, id] = await nextLine(container, output, /^started (\w+)$/);
  tool('docker', ['cp', '--quiet', `${core}/.`, `${id}:/playwright-core`]);
  if (container.stdin!.writableEnded) throw new Error('Stopped before the server started.');
  container.stdin!.write('go\n');
  await nextLine(container, output, /^Listening on /, Date.now() + READY_TIMEOUT_MS);
  return id;
}

/**
 * Listens on a free port of this machine's loopback and carries each
 * connection to the server through a `docker exec` of its own, over its stdin
 * and stdout: the container has no network, so this is the only way in.
 */
function startRelay(id: string): Promise<Server> {
  const relay = createServer(socket => {
    const exec = spawn('docker', ['exec', '--interactive', id, 'node', '--eval', RELAY_SCRIPT], {
      stdio: ['pipe', 'pipe', 'inherit'],
    });
    socket.pipe(exec.stdin!);
    exec.stdout!.pipe(socket);
    socket.on('error', () => exec.kill());
    exec.stdin!.on('error', () => socket.destroy());
    exec.on('error', () => socket.destroy());
  });
  return new Promise((resolve, reject) => {
    relay.once('error', reject);
    relay.listen(0, '127.0.0.1', () => resolve(relay));
  });
}

/** The first line of the container's output that matches, while the container runs. */
async function nextLine(
  container: ChildProcess,
  output: string[],
  pattern: RegExp,
  deadline = Infinity,
): Promise<RegExpMatchArray> {
  for (;;) {
    for (const line of output) {
      const match = line.match(pattern);
      if (match) return match;
    }
    if (hasEnded(container)) {
      throw new Error(
        `The container ended before it printed ${pattern}. Its output:\n${output.join('\n')}`,
      );
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `The container did not print ${pattern} in time. Its output:\n${output.join('\n')}`,
      );
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
}

/**
 * The command's environment: WS_ENDPOINT, and none of Playwright's own connect
 * variables. Playwright would take those over playwright.config.ts and its
 * exposeNetwork allow-list; the config refuses them for the same reason.
 */
function commandEnv(endpoint: string): NodeJS.ProcessEnv {
  const env = Object.entries(process.env).filter(([name]) => !name.startsWith('PW_TEST_CONNECT_'));
  return { ...Object.fromEntries(env), WS_ENDPOINT: endpoint };
}

/** The command's exit code; a command ended by a signal counts as a failure. */
function exitCodeOf(child: ChildProcess): Promise<number> {
  return new Promise((resolve, reject) => {
    child.on('close', code => resolve(code ?? 1));
    child.on('error', reject);
  });
}

function hasEnded(child: ChildProcess): boolean {
  return child.exitCode !== null || child.signalCode !== null || child.pid === undefined;
}

/** Resolves once the docker client has ended, so the container is gone. */
function ended(container: ChildProcess): Promise<void> {
  if (hasEnded(container)) return Promise.resolve();
  return new Promise(resolve => container.once('close', () => resolve()));
}

/**
 * Runs a tool to its end and returns its trimmed output. Its own error message
 * goes straight to the terminal; a failure stops this script.
 */
function tool(name: string, args: string[], output: 'pipe' | 'inherit' = 'pipe'): string {
  const stdio: StdioOptions = ['ignore', output, 'inherit'];
  const result = spawnSync(name, args, { stdio, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    const reason = result.signal ?? `exit code ${result.status}`;
    throw new Error(`${name} ${args[0]} failed with ${reason}.`);
  }
  return result.stdout?.trim() ?? '';
}
