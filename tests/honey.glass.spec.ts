import { test, expect } from '@playwright/test';
import { postsLinkedFrom } from './routes';
import { blockThirdParty } from './stub-third-party';

/**
 * Navigation flows: title, URL and rendered content after each click.
 *
 * The article tests are generated from the links in the built index pages, so
 * a new post is covered without touching this file. Reading them per index
 * page matters: the home page only shows featured posts and the archive is
 * paginated, so the two lists are not the same.
 *
 * The aria expectations are the same generated baselines that content.spec.ts
 * uses (tests/expect-contents/<route>.aria.yml), so a content change only ever
 * has to be reviewed in one place. Regenerate with: pnpm run test:content:update
 */

const startpagePosts = postsLinkedFrom('/');
const archivePosts = postsLinkedFrom('/blog/');

test.beforeEach('Open start URL', async ({ page }) => {
    await blockThirdParty(page);
    await page.goto('/');
});

test('Startpage', async ({ page }) => {
    await expect(page).toHaveTitle('honey.glass');
    await expect(page.locator('body')).toMatchAriaSnapshot({ name: 'home.aria.yml' });
});

test('Tags', async ({ page }) => {
    await page.getByText('Tags').click();
    await expect(page).toHaveTitle('Tags | honey.glass');
    await expect(page).toHaveURL(/\/tags/);
    await expect(page.locator('body')).toMatchAriaSnapshot({ name: 'tags.aria.yml' });
});

/* Both entry points into the archive have to end up on the same page. */
for (const linkText of ['View All Posts', 'Blog']) {
    test(`Blog Archive over \`${linkText}\` link`, async ({ page }) => {
        await page.getByText(linkText, { exact: true }).click();
        await expect(page).toHaveTitle('Blog | honey.glass');
        await expect(page).toHaveURL(/\/blog/);
        await expect(page.locator('body')).toMatchAriaSnapshot({ name: 'blog.aria.yml' });
    });
}

/* Every article that the home page links to, opened from the home page. */
for (const post of startpagePosts) {
    test(`Article from startpage: ${post.title}`, async ({ page }) => {
        await page.getByRole('heading', { name: post.title, exact: true }).click();
        await expect(page).toHaveTitle(post.pageTitle);
        await expect(page).toHaveURL(post.path);
        await expect(page.locator('body')).toMatchAriaSnapshot({ name: `${post.name}.aria.yml` });
    });
}

/* Every article on the first archive page, opened via the archive. */
for (const post of archivePosts) {
    test(`Article from blog archive: ${post.title}`, async ({ page }) => {
        await page.getByText('View All Posts', { exact: true }).click();
        await expect(page).toHaveURL(/\/blog/);

        await page.getByRole('heading', { name: post.title, exact: true }).click();
        await expect(page).toHaveTitle(post.pageTitle);
        await expect(page).toHaveURL(post.path);
        await expect(page.locator('body')).toMatchAriaSnapshot({ name: `${post.name}.aria.yml` });
    });
}
