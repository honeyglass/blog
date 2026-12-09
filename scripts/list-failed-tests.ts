/**
 * Lists the failed tests of a Playwright run on CI for the comment on the pull request:
 *
 *   REPORT_ID=<artifact id of the playwright report> node scripts/list-failed-tests.ts <job>
 *
 * Reads the JSON report playwright.config.ts writes on CI and writes
 * failed-tests/failed-tests-<job>/failed-tests.json,
 * { reportId?, tests: [{ project, file, line, title }] }, which the job `comment` of
 * .github/workflows/ci.yml checks and posts. The job's folder travels inside the artifact,
 * so the comment finds each job's file in a folder of its own, one artifact or many
 * (download-artifact puts a single artifact's files straight into its path). The title holds
 * the describe blocks before the test's own title. A run that ended before Playwright
 * wrote the report, such as one whose container did not start, lists no test.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { JSONReport, JSONReportSuite } from '@playwright/test/reporter';

/** A job's name, in the form the comment accepts for the folder; any other refuses the run. */
const JOB = /^[a-z0-9-]{1,40}$/;
/** The longest title the comment accepts; a longer one is cut and ends in an ellipsis. */
const MAX_TITLE = 300;

type FailedTest = { project: string; file: string; line: number; title: string };

const job = process.argv[2] ?? '';
if (!JOB.test(job)) {
  console.error(`Usage: node scripts/list-failed-tests.ts <job>, a job of [a-z0-9-]{1,40}`);
  process.exit(2);
}
const tests =
  reportOf('test-results/report.json')?.suites.flatMap(file => failedOf(file, [])) ?? [];
const reportId = process.env.REPORT_ID;
const folder = `failed-tests/failed-tests-${job}`;
mkdirSync(folder, { recursive: true });
writeFileSync(
  `${folder}/failed-tests.json`,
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
