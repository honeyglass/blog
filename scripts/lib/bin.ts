import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/**
 * The file a package's command runs, as its package.json names it under `bin`,
 * found the way Node finds the package from this repository. Run it with
 * `process.execPath`: that needs no node_modules/.bin on PATH, and a signal
 * sent to the child reaches the command itself.
 */
export function binOf(packageName: string, command: string): string {
  const manifest = require.resolve(`${packageName}/package.json`);
  const { bin } = require(manifest) as { bin: Record<string, string> };
  return join(dirname(manifest), bin[command]);
}
