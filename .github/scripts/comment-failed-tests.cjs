// Posts a comment on the pull request when the Playwright tests failed.
// Invoked by actions/github-script in .github/workflows/ci.yml, which
// provides the authenticated `github` client and the run `context`.
module.exports = async ({ github, context }) => {
    const runUrl = `${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId}`;
    const reportUrl = process.env.REPORT_URL || runUrl;

    await github.rest.issues.createComment({
        owner: context.repo.owner,
        repo: context.repo.repo,
        issue_number: context.issue.number,
        body: [
            '⚠️ **Playwright tests failed** (content or visual regression)',
            '',
            `If a page looks different now, the diff images (expected / actual / diff) are in the [playwright-report artifact](${reportUrl}).`,
            '',
            'If the visual change is intended, refresh the baselines with the **Update visual baselines** workflow and merge the pull request it opens.',
            '',
            `Full run: ${runUrl}`
        ].join('\n')
    });
};
