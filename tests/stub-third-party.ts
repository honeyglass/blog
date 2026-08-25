import type { Page } from '@playwright/test';

/**
 * giscus injects its comment <iframe> from https://giscus.app
 * (src/components/BlogComments.astro), so the accessibility tree of an article
 * page contains an `- iframe` node only while that third party is reachable
 * and fast enough. Block it, so the aria baselines describe our own markup.
 *
 * Same reasoning as visual.spec.ts masking the widget and the Google Fonts HAR
 * fixture: a test must not go red because someone else's CDN had a bad day.
 */
export async function blockThirdParty(page: Page): Promise<void> {
    await page.route(/giscus\.app/, (route) => route.abort());
}
