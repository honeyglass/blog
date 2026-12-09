import { cpSync, mkdirSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

/** Generated output and the real drafts - neither belongs in a copy. */
const SKIPPED =
  /[\\/](test-results|playwright-report|\.DS_Store)$|[\\/]src[\\/]drafts[\\/][^\\/]+$/;

/**
 * A copy of the project's `entries`, with an empty src/drafts/, for a spec that builds or
 * serves a state the real tree must not hold. The caller removes it.
 *
 * The copy lives inside the repository, under the gitignored test-results/, so
 * `node_modules` is found by walking up the tree, and Vite's watcher ignores test-results/,
 * so a dev server of the real tree sees nothing of it. A symlinked node_modules in a temp
 * directory does not work: Vite resolves through the link to the real path while Astro's
 * compiler keys its cache by the path under the copy, and the build fails on the first
 * virtual module.
 */
export function projectCopy(name: string, entries: string[]): string {
  mkdirSync(join(repoRoot, 'test-results'), { recursive: true });
  const copy = mkdtempSync(join(repoRoot, 'test-results', `${name}-copy-`));
  for (const entry of entries) {
    cpSync(join(repoRoot, entry), join(copy, entry), {
      recursive: true,
      filter: src => !SKIPPED.test(src),
    });
  }
  mkdirSync(join(copy, 'src/drafts'), { recursive: true });
  return copy;
}
