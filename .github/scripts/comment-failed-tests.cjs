// Posts one comment on the pull request that names the Playwright tests that failed.
//
// The job `comment` in .github/workflows/ci.yml runs it through actions/github-script, which
// provides the authenticated `github` client and the run `context`. That job holds
// pull-requests: write, so it runs this file from the pull request's base commit and no npm
// code. The failed tests come from the Playwright jobs, which ran the pull request's code: each
// uploads an artifact named failed-tests-<job> that holds failed-tests-<job>/failed-tests.json,
// and the job `comment` merges them into one folder. That file is text from outside, so its
// shape is checked before a value reaches the comment:
// - an unknown key, a value of the wrong type, a file over MAX_BYTES or over MAX_TESTS tests
//   refuses the file, and with it the comment;
// - a test whose value has the right type but lies outside its form is posted as a fixed text
//   that names the field, such as "a test whose title the check refused", beside the others.
// Every value that passes reaches the comment inside a code span, where GitHub renders it
// literally, and the body stays within GitHub's maximum.
const { readdirSync, readFileSync, statSync } = process.getBuiltinModule('node:fs');
const { join } = process.getBuiltinModule('node:path');

// Where download-artifact merged the artifacts, one folder each, and the file in each.
const FOLDER = 'failed-tests';
const FILE = 'failed-tests.json';
// A Playwright job's artifact; the part after the prefix names its job in the comment.
const ARTIFACT = /^failed-tests-([a-z0-9-]{1,40})$/;
// A larger file is refused before it is read.
const MAX_BYTES = 64 * 1024;
const MAX_TESTS = 200;
// GitHub's maximum for the body of a comment, in characters.
const MAX_BODY = 65_536;
// The fields a failed test has, with the type and the form of each. A key not listed here is
// refused.
const FIELDS = {
  project: { type: 'string', isForm: value => /^[a-z0-9-]{1,40}$/.test(value) },
  file: { type: 'string', isForm: value => /^[\w./-]{1,200}$/.test(value) },
  line: { type: 'number', isForm: value => Number.isInteger(value) && value >= 1 && value <= 1e6 },
  // One line of letters, marks, numbers, punctuation, symbols and spaces, as a test title is.
  title: {
    type: 'string',
    isForm: value => /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]{1,300}$/u.test(value),
  },
};
// The artifact id of the job's playwright-report, digits only, as the link is built from it.
const REPORT_ID = /^[0-9]{1,20}$/;
const ACCEPT =
  'If the change is intended, accept it on this branch with `pnpm run test:visual:update` (screenshots) or `pnpm run test:content:update` (aria trees), review the changed baselines and push them.';
const REPORTS =
  'If a page looks different now, the diff images (expected / actual / diff) are in the playwright-report artifact of its job: ';

module.exports = async ({ github, context }) => {
  const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`;
  const jobs = artifactsOf(FOLDER).map(name => ({ name, ...failedTestsOf(name) }));
  if (jobs.length === 0) return;

  const tests = jobs.flatMap(({ tests }) => tests);
  const lines =
    tests.length > 0 ? tests.map(lineOf) : ['A run failed before any test did; its log says why.'];
  const links = jobs
    .filter(({ reportId }) => reportId !== undefined)
    .map(({ name, reportId }) => `[${name}](${runUrl}/artifacts/${reportId})`);
  const moreTests = count => `- and ${count} more, listed in the run`;
  const moreReports = count => `and ${count} more`;

  const bodyOf = (list, reports) =>
    [
      '⚠️ **Playwright tests failed**',
      '',
      list,
      '',
      ...(reports === undefined ? [] : [`${REPORTS}${reports}.`, '']),
      ACCEPT,
      '',
      `Full run: ${runUrl}`,
    ].join('\n');
  // The tests come first; the line of report links keeps room for at least "and N more".
  const base = bodyOf('', links.length > 0 ? '' : undefined).length;
  const reportsRoom = links.length > 0 ? moreReports(links.length).length : 0;
  const list = fitting(lines, '\n', MAX_BODY - base - reportsRoom, moreTests);
  const reports =
    links.length > 0 ? fitting(links, ', ', MAX_BODY - base - list.length, moreReports) : undefined;

  await github.rest.issues.createComment({
    owner: context.repo.owner,
    repo: context.repo.repo,
    issue_number: context.issue.number,
    body: bodyOf(list, reports),
  });
};

// One test as a line of the list: its values in code spans, or the fixed text of a refused one.
const lineOf = test =>
  'refused' in test
    ? `- a test whose ${test.refused} the check refused`
    : `- ${codeSpan(test.project)} ${codeSpan(`${test.file}:${test.line}`)} ${codeSpan(test.title)}`;

// The items joined by the separator, as many as fit into `room` characters together with the
// text `more` makes of the count left out. Room for that text is kept for the largest count, so
// the result never exceeds `room` while `room` holds that text alone.
const fitting = (items, separator, room, more) => {
  const all = items.join(separator);
  if (all.length <= room) return all;
  const reserve = separator.length + more(items.length).length;
  let text = '';
  let count = 0;
  for (const item of items) {
    const next = count === 0 ? item : `${text}${separator}${item}`;
    if (next.length + reserve > room) break;
    text = next;
    count += 1;
  }
  return count === 0 ? more(items.length) : `${text}${separator}${more(items.length - count)}`;
};

// The job names of the downloaded artifacts; any other entry in the folder is refused.
const artifactsOf = folder => {
  let entries;
  try {
    entries = readdirSync(folder);
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  return entries.map(entry => {
    const match = ARTIFACT.exec(entry);
    if (match === null) throw new Error(`${folder}/${entry} is not a failed-tests artifact`);
    return match[1];
  });
};

// The report's artifact id and the failed tests of one artifact, after its shape is checked.
const failedTestsOf = name => {
  const path = join(FOLDER, `failed-tests-${name}`, FILE);
  if (statSync(path).size > MAX_BYTES) throw new Error(`${path} is larger than ${MAX_BYTES} bytes`);
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!isPlainObject(data)) throw new Error(`${path} holds no object`);
  refuseUnknownKeys(path, data, ['reportId', 'tests']);
  if (
    data.reportId !== undefined &&
    !(typeof data.reportId === 'string' && REPORT_ID.test(data.reportId))
  )
    throw new Error(`${path}: reportId is no artifact id`);
  if (!Array.isArray(data.tests) || data.tests.length > MAX_TESTS)
    throw new Error(`${path}: tests is no list of at most ${MAX_TESTS}`);
  const tests = data.tests.map((test, index) => {
    const where = `${path}: tests[${index}]`;
    if (!isPlainObject(test)) throw new Error(`${where} is no object`);
    refuseUnknownKeys(where, test, Object.keys(FIELDS));
    const fields = Object.entries(FIELDS);
    for (const [field, { type }] of fields)
      if (typeof test[field] !== type) throw new Error(`${where}.${field} is no ${type}`);
    const refused = fields.find(([field, { isForm }]) => !isForm(test[field]));
    return refused === undefined ? test : { refused: refused[0] };
  });
  return { reportId: data.reportId, tests };
};

const isPlainObject = value => typeof value === 'object' && value !== null && !Array.isArray(value);

const refuseUnknownKeys = (where, object, keys) => {
  const unknown = Object.keys(object).find(key => !keys.includes(key));
  if (unknown !== undefined)
    throw new Error(`${where}: the key ${JSON.stringify(unknown)} is not allowed`);
};

// A code span that holds the value literally, as CommonMark defines it: delimited by one backtick
// more than the longest run of backticks in the value, and padded by one space on each side, which
// the renderer removes again. Inside it, GitHub renders no Markdown, HTML, link or mention.
const codeSpan = value => {
  const longest = Math.max(0, ...(value.match(/`+/g) ?? []).map(run => run.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence} ${value} ${fence}`;
};
