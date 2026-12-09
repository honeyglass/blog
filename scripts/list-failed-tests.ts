/**
 * Lists the failed tests of a Playwright run on CI for the comment on the pull request:
 *
 *   REPORT_ID=<artifact id of the playwright report> node scripts/list-failed-tests.ts
 *
 * Reads the JSON report playwright.config.ts writes on CI and writes
 * failed-tests/failed-tests.json, { reportId?, tests: [{ project, file, line, title }] },
 * which the job `comment` of .github/workflows/ci.yml checks and posts. The title holds
 * the describe blocks before the test's own title. A run that ended before Playwright
 * wrote the report, such as one whose container did not start, lists no test.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { JSONReport, JSONReportSuite } from '@playwright/test/reporter';

/** The longest title the comment accepts; a longer one is cut and ends in an ellipsis. */
const MAX_TITLE = 300;

type FailedTest = { project: string; file: string; line: number; title: string };

const tests =
  reportOf('test-results/report.json')?.suites.flatMap(file => failedOf(file, [])) ?? [];
const reportId = process.env.REPORT_ID;
mkdirSync('failed-tests', { recursive: true });
writeFileSync(
  'failed-tests/failed-tests.json',
  JSON.stringify({ ...(reportId ? { reportId } : {}), tests }),
);

/** Playwright's JSON report, or undefined when the run wrote none. */
function reportOf(path: string): JSONReport | undefined {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
}

/** The failed tests of a suite and the suites in it, each titled after its describe blocks. */
function failedOf(suite: JSONReportSuite, titles: string[]): FailedTest[] {
  return [
    ...suite.specs.flatMap(spec =>
      spec.tests
        .filter(test => test.status === 'unexpected')
        .map(test => ({
          project: test.projectName,
          file: spec.file,
          line: spec.line,
          title: cut([...titles, spec.title].join(' › ')),
        })),
    ),
    ...(suite.suites ?? []).flatMap(child => failedOf(child, [...titles, child.title])),
  ];
}

function cut(title: string): string {
  const characters = [...title];
  return characters.length > MAX_TITLE ? `${characters.slice(0, MAX_TITLE - 1).join('')}…` : title;
}
