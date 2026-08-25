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
        publishDate: z.coerce.date(),
        updatedDate: z.coerce.date().optional(),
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
