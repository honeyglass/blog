import { test, expect } from '@playwright/test';
import { publicRoutes } from './routes';
import { blockThirdParty } from './stub-third-party';

/**
 * Image lightbox on every article.
 *
 * The articles come from the sitemap in dist/, like every other generated
 * suite, so a new post is covered without touching this file. An article
 * without images passes with nothing to click. Every image that is not a
 * trigger (the hero) must stay a plain image.
 */

const articles = publicRoutes().filter((path) => /^\/blog\/[^/]+\/$/.test(path));

// Without transitions every click is stable at once. On webkit/linux each fade and hover
// zoom made a click wait seconds, and an article with six images ran past the timeout.
test.use({ reducedMotion: 'reduce' });

for (const path of articles) {
    test(`Lightbox: ${path}`, async ({ page }) => {
        await blockThirdParty(page);
        await page.goto(path);

        const dialog = page.locator('[data-lightbox-dialog]');
        // The script marks the dialog once the triggers are wired up.
        await expect(page.locator('[data-lightbox-dialog][data-ready]')).toBeAttached();
        const enlarged = dialog.locator('[data-lightbox-image]');
        const triggers = page.locator('.prose img[data-lightbox]');

        // Per image only what can differ per image: click opens that image, Esc closes and
        // gives the focus back. Each click after Esc is stable at once on webkit/linux.
        for (const trigger of await triggers.all()) {
            const src = await trigger.getAttribute('src');

            await trigger.click();
            await expect(dialog).toBeVisible();
            await expect(enlarged).toHaveAttribute(
                'src',
                new RegExp(`${escapeRegExp(src ?? '')}$`)
            );
            await page.keyboard.press('Escape');
            await expect(dialog).toBeHidden();
            await expect(trigger).toBeFocused();
        }

        // Keyboard, backdrop and close button are one component for every image, so they run
        // once. A click after a backdrop or button close takes seconds on webkit/linux; once
        // per image, an article with seven images ran past the timeout.
        const first = triggers.first();
        if ((await triggers.count()) > 0) {
            await first.press('Enter');
            await expect(dialog).toBeVisible();
            await page.mouse.click(5, 5);
            await expect(dialog).toBeHidden();

            await first.click();
            await dialog.getByRole('button', { name: 'Close image' }).click();
            await expect(dialog).toBeHidden();
        }

        // Images that are not triggers, the hero first of all, open nothing.
        for (const plain of await page.locator('.prose img:not([data-lightbox])').all()) {
            await plain.click();
            await expect(dialog).toBeHidden();
        }
    });
}

function escapeRegExp(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}
