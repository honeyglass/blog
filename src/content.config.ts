import { defineCollection } from 'astro:content';
import { glob } from 'astro/loaders';
import { z } from 'astro/zod';

const seoSchema = z.object({
    title: z.string().min(5).max(120).optional(),
    description: z.string().min(15).max(160).optional(),
    image: z
        .object({
            src: z.string(),
            alt: z.string().optional()
        })
        .optional(),
    pageType: z.enum(['website', 'article']).default('website')
});

/*
 * The dates of a post name a calendar day, never a time and never a zone.
 * `z.coerce.date()` would hand that string to `new Date()`, which reads it in
 * the timezone of the machine that runs the build: `2 September 2026` becomes
 * midnight in Berlin on a Mac and midnight in UTC on a CI runner, two instants
 * a day apart. Pagination then serialises the value down to its UTC day, and
 * the same page renders `September 1` locally and `September 2` on CI. The
 * aria baselines are shared by both platforms, so that difference cannot be
 * recorded, it can only be removed: a day string is pinned to UTC midnight
 * here, and FormattedDate.astro formats it in UTC.
 */
const calendarDate = z.preprocess((value) => {
    if (typeof value !== 'string') return value;
    const text = value.trim();
    const parsed = new Date(text);
    if (Number.isNaN(parsed.getTime())) return value;
    // A string that carries a time is an instant and keeps it. `2026-09-02` is
    // already read as UTC midnight. Everything else names a day in local time,
    // so take that day and rebuild it in UTC.
    if (/[T:]/.test(text) || /^\d{4}-\d{2}-\d{2}$/.test(text)) return parsed;
    return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
}, z.date());

/*
 * The blog collection reads `src/content/blog/` always and `src/drafts/` under
 * `astro dev` only, so an article can be written there, seen in place, and
 * published by moving the file. `astro build` never sees `src/drafts/`, so a
 * draft cannot reach dist/, the sitemap, the tests or the deployed site. The
 * ids stay the bare file names, so a move does not change the URL - which also
 * means one file name must not exist in both directories at once.
 * See getPublishedPosts()/isDraft() in src/utils/data-utils.ts.
 */
const blogFiles = '**/[^_]*.{md,mdx}';
const blogSources = import.meta.env.DEV
    ? [`content/blog/${blogFiles}`, `drafts/${blogFiles}`]
    : [`content/blog/${blogFiles}`];

const blog = defineCollection({
    loader: glob({
        pattern: blogSources,
        base: './src',
        generateId: ({ entry }) =>
            entry
                .split('/')
                .pop()!
                .replace(/\.mdx?$/, '')
    }),
    schema: z.object({
        title: z.string(),
        excerpt: z.string().optional(),
        publishDate: calendarDate,
        updatedDate: calendarDate.optional(),
        isFeatured: z.boolean().default(false),
        // Kept out of every listing and route, `astro dev` included - parks a
        // draft in src/drafts/ without deleting it.
        hidden: z.boolean().default(false),
        tags: z.array(z.string()).default([]),
        seo: seoSchema.optional()
    })
});

const pages = defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/pages' }),
    schema: z.object({
        title: z.string(),
        seo: seoSchema.optional()
    })
});

// Schemaless like the auto-generated collection it replaces; add a schema when
// the projects section gets real content.
const projects = defineCollection({
    loader: glob({ pattern: '**/[^_]*.{md,mdx}', base: './src/content/projects' })
});

export const collections = { blog, pages, projects };
