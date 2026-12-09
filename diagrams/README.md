# Diagrams

The HTML sources of the diagrams in `public/`. Each file renders to the PNG of the same name.
The folder is not part of the site: Astro never reads it, and nothing here is deployed.

A diagram of a draft lives next to the draft until the article is published: its source as
`src/drafts/<name>.html`, rendered to `src/drafts/<name>.png`, both out of the repository
with the draft. Publishing the article moves the source here and the PNG to `public/`, and
adds its height to the list below.

## Render

Headless Chrome, at twice the size for sharp images on high-density screens:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --force-device-scale-factor=2 \
  --window-size=1600,<height> --virtual-time-budget=3000 \
  --screenshot=public/<name>.png "file://$PWD/diagrams/<name>.html"
```

A draft's diagram, from `src/drafts/` to `src/drafts/`:

```sh
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --force-device-scale-factor=2 \
  --window-size=1600,<height> --virtual-time-budget=3000 \
  --screenshot=src/drafts/<name>.png "file://$PWD/src/drafts/<name>.html"
```

The width is always 1600. The height per file:

- `compactor-loop.html`: 900
- `migration-one-api.html`: 760
- `phase1-tests.html`: 698
- `remote-reachable.html`: 580
- `run-timeline.html`: 660
- `show-impact-charge.html`: 900
- `show-impact-checkout.html`: 900

`--virtual-time-budget` gives the IBM Plex fonts from Google Fonts time to load.
Without it the first render can fall back to a system font.

## Style

`theme.css` holds the palette and the fonts as CSS variables. A new diagram links it
with `<link rel="stylesheet" href="theme.css">` (from `src/drafts/`:
`href="../../diagrams/theme.css"`) and uses the variables, never hex values.
The existing diagrams carry the same values inline and are the reference for layout.

- Background `--ground`, boxes `--surface` with a `--line` border.
- Blue `--accent` for what is new or working, orange `--warn` for patches and
  for what waits for a person, green `--add` for a loop that goes on.
- IBM Plex Sans for titles, IBM Plex Mono for the "invented language" lines,
  with keywords in `--hl-keyword` and the reason after `⟶` in `--hl-comment` italics.
- A title block at the top left: a short mono label in `--accent`, then a 36px title.

The examples in the images are neutral. They name no client project and show no real code.
