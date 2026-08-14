import { defineConfig } from 'astro/config';
import mdx from '@astrojs/mdx';
import { unified } from '@astrojs/markdown-remark';
import sitemap from '@astrojs/sitemap';
import tailwindcss from '@tailwindcss/vite';
import { remarkReadingTime } from './src/plugins/remark-reading-time.mjs';
import partytown from '@astrojs/partytown';

// https://astro.build/config
export default defineConfig({
    site: 'https://honey.glass',
    // Keep pre-v7 whitespace handling; the v7 'jsx' default strips spaces
    // between inline elements and breaks text like "a, b and c".
    compressHTML: true,
    integrations: [
        mdx(),
        sitemap(),
        partytown({
            config: {
                forward: ['dataLayer.push']
            }
        })
    ],
    vite: {
        plugins: [tailwindcss()]
    },
    markdown: {
        processor: unified({
            remarkPlugins: [remarkReadingTime]
        }),
        shikiConfig: {
            // Choose from Shiki's built-in themes (or add your own)
            // https://github.com/shikijs/shiki/blob/main/docs/themes.md
            theme: 'material-theme-palenight',
            // Add custom languages
            // Note: Shiki has countless langs built-in, including .astro!
            // https://github.com/shikijs/shiki/blob/main/docs/languages.md
            langs: [],
            // Enable word wrap to prevent horizontal scrolling
            // wrap: true,
            // Add custom transformers: https://shikiji.netlify.app/guide/transformers
            // Find common transformers: https://shikiji.netlify.app/packages/transformers
            transformers: []
        }
    }
});
