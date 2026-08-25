import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Shared route discovery for the content and visual suites.
 *
 * The routes come from the sitemap that @astrojs/sitemap emits into dist/ on
 * every build, so a new page is picked up by both suites automatically - no
 * test file has to be touched when content is added.
 */

const distDir = fileURLToPath(new URL('../dist', import.meta.url));

export function publicRoutes(): string[] {
    let sitemapFiles: string[];
    try {
        sitemapFiles = readdirSync(distDir).filter((f) => /^sitemap-\d+\.xml$/.test(f));
    } catch {
        throw new Error('dist/ not found - run `pnpm run build` before the tests.');
    }
    const routes = sitemapFiles
        .flatMap((file) => [
            ...readFileSync(`${distDir}/${file}`, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)
        ])
        .map(([, loc]) => new URL(loc).pathname);
    if (routes.length === 0) {
        throw new Error(
            'No routes found in dist/sitemap-*.xml - is the sitemap integration enabled?'
        );
    }
    return [...new Set(routes)].sort();
}

/**
 * Stable file-safe name for a route, used for both the screenshot baselines
 * (`<name>.png`) and the aria baselines (`<name>.aria.yml`).
 */
export function routeName(path: string): string {
    return path === '/' ? 'home' : path.replace(/^\/|\/$/g, '').replaceAll('/', '-');
}

export type BlogPost = {
    /** Route of the article, e.g. `/blog/the-never-type-in-typescript/`. */
    path: string;
    /** Article headline as rendered in the index card, used to click it. */
    title: string;
    /** Full `<title>` of the article page, e.g. `... | honey.glass`. */
    pageTitle: string;
    /** Baseline name, see routeName(). */
    name: string;
};

function html(path: string): string {
    try {
        return readFileSync(`${distDir}${path}index.html`, 'utf8');
    } catch {
        throw new Error(`dist${path}index.html not found - run \`pnpm run build\` first.`);
    }
}

function decodeEntities(text: string): string {
    return text
        .replaceAll('&lt;', '<')
        .replaceAll('&gt;', '>')
        .replaceAll('&quot;', '"')
        .replaceAll('&#39;', "'")
        .replaceAll('&amp;', '&');
}

function pageTitle(path: string): string {
    const match = html(path).match(/<title>([^<]*)<\/title>/);
    if (!match) throw new Error(`No <title> in dist${path}index.html.`);
    return decodeEntities(match[1]).trim();
}

/**
 * The site title as Astro renders it on the home page (`honey.glass`); every
 * other page appends it as ` | <siteTitle>`.
 */
const siteTitle = pageTitle('/');

function blogPost(path: string): BlogPost {
    const full = pageTitle(path);
    const suffix = ` | ${siteTitle}`;
    return {
        path,
        title: full.endsWith(suffix) ? full.slice(0, -suffix.length) : full,
        pageTitle: full,
        name: routeName(path)
    };
}

/**
 * The articles that are actually reachable by clicking on the given index
 * page, in the order they are rendered.
 *
 * Reading the links out of the built HTML instead of listing every article is
 * deliberate: the home page only renders featured posts (index.astro) and the
 * archive is paginated (siteConfig.postsPerPage), so a loop over *all* posts
 * would click on links that are not on the page.
 */
export function postsLinkedFrom(indexRoute: string): BlogPost[] {
    const hrefs = [...html(indexRoute).matchAll(/href="(\/blog\/[^"/][^"]*\/)"/g)].map(
        ([, href]) => href
    );
    const posts = [...new Set(hrefs)].map(blogPost);
    if (posts.length === 0) {
        throw new Error(`No article links found in dist${indexRoute}index.html.`);
    }
    return posts;
}
