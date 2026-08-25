import { type CollectionEntry, getCollection } from 'astro:content';
import { slugify } from './common-utils';

/**
 * A post is a draft when it lives in src/drafts/, which the blog collection
 * only reads under `astro dev` (see src/content.config.ts).
 */
export function isDraft(post: CollectionEntry<'blog'>) {
    return post.filePath?.startsWith('src/drafts/') === true;
}

/**
 * Posts that belong on the site, newest first.
 *
 * Every listing and route - home, archive, tags, RSS, the article pages -
 * reads from here. Under `astro dev` this includes drafts so they can be seen
 * in place (PostPreview outlines them); `astro build` drops them, so a draft
 * never reaches dist/, the sitemap, the test suites or the deployed site.
 * `hidden: true` keeps a post out everywhere, `astro dev` included.
 * `import.meta.env.DEV` is true only for `astro dev`.
 */
export async function getPublishedPosts() {
    return (
        await getCollection(
            'blog',
            (post) => !post.data.hidden && (import.meta.env.DEV || !isDraft(post))
        )
    ).sort(sortItemsByDateDesc);
}

export function sortItemsByDateDesc(
    itemA: CollectionEntry<'blog' | 'projects'>,
    itemB: CollectionEntry<'blog' | 'projects'>
) {
    return new Date(itemB.data.publishDate).getTime() - new Date(itemA.data.publishDate).getTime();
}

export function getAllTags(posts: CollectionEntry<'blog'>[]) {
    const tags: string[] = [
        ...new Set(posts.flatMap((post) => post.data.tags || []).filter(Boolean))
    ];
    return tags
        .map((tag) => {
            return {
                name: tag,
                slug: slugify(tag)
            };
        })
        .filter((obj, pos, arr) => {
            return arr.map((mapObj) => mapObj.slug).indexOf(obj.slug) === pos;
        });
}

export function getPostsByTag(posts: CollectionEntry<'blog'>[], tagSlug: string) {
    const filteredPosts: CollectionEntry<'blog'>[] = posts.filter((post) =>
        (post.data.tags || []).map((tag) => slugify(tag)).includes(tagSlug)
    );
    return filteredPosts;
}
