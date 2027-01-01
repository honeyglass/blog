# honey.glass: Referenz

Lies zuerst [README.de.md](README.de.md); diese Datei enthält jedes Detail, das es auslässt.

- [Voraussetzungen](#voraussetzungen)
- [Einen Post schreiben](#einen-post-schreiben)
- [Befehle](#befehle)
- [Veröffentlichen](#veröffentlichen)
- [Testen](#testen)
- [Was die Tests schützen](#was-die-tests-schützen)
- [Continuous Integration](#continuous-integration)
- [Dependabot](#dependabot)
- [Deployment](#deployment)
- [Projektstruktur](#projektstruktur)

## Voraussetzungen

Jedes Werkzeug, das das Repository braucht, und wofür.

| Werkzeug | Version | Wofür |
| :--- | :--- | :--- |
| Node | 24, aus `.nvmrc` | führt Astro und die Skripte aus; jeder CI-Job, der baut oder testet, liest dieselbe Datei |
| pnpm | 12.31.0, mit seinem sha512 in `package.json` gepinnt | `corepack enable` installiert genau dieses und prüft seinen Hash |
| Docker | beliebig | jeder Testlauf nimmt seine Browser aus dem Playwright-Image; auf einem Mac über colima, das die Skripte starten, wenn kein Docker antwortet, und wieder stoppen, wenn sie enden und kein anderer Container läuft, aber nicht installieren |
| GitHub CLI | angemeldet mit `gh auth login` | `pnpm run sync` und `pnpm run ci:watch` lesen damit CI von `main` |
| git | mit `origin` auf GitHub | `pnpm run sync` und `pnpm run ci:watch` lesen das Repository aus `origin` |
| Google Chrome | in `/Applications` | rendert die Diagramme, siehe [`diagrams/README.md`](diagrams/README.md) |

Die Installation führt kein Installationsskript einer Abhängigkeit aus außer denen von `esbuild`
und `sharp`, und Playwright lädt keine Browser herunter. Sie führt aber das eigene `prepare`-Skript
dieses Repositorys aus, das den Git-Hook von husky installiert: vor jedem Commit führt er ESLint
und Prettier auf den vorgemerkten Dateien der Typen `ts`, `mjs`, `js`, `cjs`, `astro`, `html`,
`css`, `scss`, `json`, `yml` und `yaml` aus. Die pnpm-Einstellungen und ihre Ausnahmen stehen in
den gemeinsamen Regeln und der Referenz des Supply-Checks, die [SECURITY.de.md](SECURITY.de.md)
verlinkt.

## Einen Post schreiben

Ein Post ist eine `.md`- oder `.mdx`-Datei in `src/content/blog/`. Ihr Dateiname ohne Endung ist
ihre URL: `the-never-type-in-typescript.mdx` ist `/blog/the-never-type-in-typescript/`. Eine Datei,
deren Name mit `_` beginnt, wird ignoriert.

### Frontmatter

```yaml
title: 'The never type in TypeScript'
excerpt: 'The greatly underestimated never type…'
publishDate: 'February 18 2024'
updatedDate: 'March 31 2024'
tags:
  - typescript
isFeatured: true
seo:
  image:
    src: '/typescript-hierarchy.png'
```

| Feld | Pflicht | Was es tut |
| :--- | :--- | :--- |
| `title` | ja | der Titel des Posts |
| `publishDate` | ja | ein Kalendertag; die Seite zeigt auf jedem Rechner denselben Tag |
| `excerpt` | nein | der Text unter dem Titel in einer Liste |
| `updatedDate` | nein | ein Kalendertag, neben dem Veröffentlichungsdatum gezeigt |
| `tags` | nein | jeder Tag bekommt eine Seite unter `/tags/` |
| `isFeatured` | nein, `false` | `true` setzt den Post auf die Startseite; jeder Post, der nicht `hidden` ist, steht im Archiv |
| `hidden` | nein, `false` | `true` hält den Post aus jeder Liste und Route heraus, auch unter `pnpm run dev` |
| `seo.title` | nein | 5 bis 120 Zeichen, für Suchmaschinen |
| `seo.description` | nein | 15 bis 160 Zeichen, für Suchmaschinen |
| `seo.image` | nein | `src` und `alt` des Bilds, das eine Link-Vorschau zeigt |
| `seo.pageType` | nein, `website` | `website` oder `article` |

Bilder kommen nach `public/`, und ein Post nennt sie als `/<name>`. Jedes Bild im Text eines Posts
öffnet sich beim Klick in einer Lightbox, außer dem, das auch sein `seo.image` ist.

### Entwürfe

Ein unfertiger Post liegt in `src/drafts/`. `pnpm run dev` behandelt ihn wie einen veröffentlichten
Post, und `astro build` liest den Ordner nie.

| Wo | Frontmatter | `pnpm run dev` | Build und Website |
| :--- | :--- | :--- | :--- |
| `src/content/blog/` | nichts nötig | gelistet | veröffentlicht |
| `src/drafts/` | nichts nötig | gelistet, mit magentafarbenem Rahmen | fehlt |
| `src/drafts/` | `hidden: true` | fehlt | fehlt |

Ein gelisteter Entwurf erscheint überall, wo ein veröffentlichter Post erschiene: im Archiv, auf
seinen Tag-Seiten, im RSS, in den „Read Next“-Links, unter seiner endgültigen URL und auf der
Startseite, wenn `isFeatured` `true` ist. Der magentafarbene Rahmen nimmt keinen Platz ein, so
behalten die Seiten das Layout der Website.

- `.gitignore` nennt `src/drafts/`, also wird ein Entwurf nie committet. Ein frischer Klon hat
  keinen solchen Ordner: lege ihn für deinen ersten Entwurf an.
- Veröffentlichen heißt, die Datei nach `src/content/blog/` zu verschieben. Die URL bleibt gleich.
- Ein gezeichnetes Bild eines Entwurfs liegt daneben als `src/drafts/<name>.png`, mit seiner Quelle
  `src/drafts/<name>.html`, und der Entwurf nennt es `./<name>.png`. Veröffentlichen verschiebt das
  PNG nach `public/` und die Quelle nach `diagrams/`, und der Post nennt es `/<name>.png`.
  [`diagrams/README.md`](diagrams/README.md) hat den Befehl zum Rendern.

> [!WARNING]
> Ein Dateiname darf nicht zugleich in `src/drafts/` und `src/content/blog/` stehen: beide bekämen
> dieselbe URL.

Veröffentlichen fügt den Post und seine Tag-Seiten der Sitemap hinzu, und den Tests fehlen dann
Baselines für sie. `pnpm run test:watch` bemerkt das und bietet an, sie zu schreiben, siehe
[Watch-Modus](#watch-modus).

## Befehle

Alle Befehle laufen im Wurzelordner des Repositorys.

### Schreiben

| Befehl | Was er tut |
| :--- | :--- |
| `pnpm run dev` | die Seite mit deinen Entwürfen auf `localhost:4321`; `pnpm start` tut dasselbe |
| `pnpm run build:only` | baut die Seite nach `dist/` |
| `pnpm run build` | baut, dann schreibt es fehlende Accessibility-Baselines im Playwright-Image |
| `pnpm run preview` | liefert `dist/` auf `localhost:4321` aus |
| `pnpm run astro …` | die Astro-CLI, etwa `pnpm run astro check` |

### Tests

| Befehl | Was er tut |
| :--- | :--- |
| `pnpm run test` | jedes Testprojekt gegen `dist/`; nach einem Fehlschlag bietet es an, geänderte Baselines zu übernehmen |
| `pnpm run test --project=<name>` | ein Projekt, wie jeder CI-Job es ausführt |
| `pnpm run test tests/content.spec.ts` | eine Testdatei |
| `pnpm exec playwright show-report` | öffnet den HTML-Report des letzten Laufs |
| `pnpm run test:content`, `pnpm run test:visual` | die Accessibility-Bäume oder die Screenshots, nur vergleichen |
| `pnpm run test:content:update`, `pnpm run test:visual:update` | geänderte Accessibility-Bäume oder Screenshots übernehmen |
| `pnpm run test:watch` | die Content-Tests bei jeder Änderung in `src/` oder `tests/` |

Jeder davon, auch `pnpm run build` und `pnpm run test:watch`, führt seine Browser im
Playwright-Image aus.

### Vor einem Commit

| Befehl | Was er tut |
| :--- | :--- |
| `pnpm run lint` | ESLint über das ganze Repository |
| `pnpm run typecheck` | `astro sync`, dann TypeScript; Node führt die Skripte aus, ohne ihre Typen zu prüfen |
| `pnpm run format`, `pnpm run format:check` | Prettier schreibt oder prüft jede Datei außer `.md`, `.mdx` und `pnpm-lock.yaml` |
| `pnpm run sort` | sortiert `package.json` |
| `pnpm run sync` | bringt deinen Checkout auf den Stand von GitHub, siehe [Veröffentlichen](#veröffentlichen) |
| `pnpm run ci:watch` | verfolgt CI des Commits, den du gepusht hast, siehe [Veröffentlichen](#veröffentlichen) |

## Veröffentlichen

Ein Post oder eine Änderung erreicht die Website, wenn du sie auf `main` pushst, und CI deployt ein
grünes `main`. Nur ein Admin der Organisation honeyglass darf auf `main` pushen.

In Claude Code führt `/sync` die vier Schritte unten der Reihe nach aus und zeigt jede Zeile von
`pnpm run sync` und `pnpm run ci:watch`, die mit `▸` beginnt, sobald sie kommt. Es hört beim ersten
Schritt auf, der fehlschlägt, und zeigt das Ende seiner Ausgabe. Wo `commit_auto` aus lean-code fehlt,
committet es jede geänderte Datei mit `git add --all`, ohne dessen Secret-Prüfung: sieh dir vorher
`git status` an ([SECURITY.de.md](SECURITY.de.md#was-du-selbst-prüfst)). Von Hand:

1. Committe auf `main`.
2. `pnpm run sync`.
3. `git push origin main`.
4. `pnpm run ci:watch`, um den Deploy zu sehen.

`pnpm run sync` bringt deinen Checkout vor dem Push auf den Stand von GitHub:

- Es stoppt, bevor es etwas ändert, wenn du nicht auf `main` bist oder `origin` kein
  GitHub-Repository nennt.
- Es liest CI des neuesten Commits von `main` auf GitHub. Ist ein Job, den der Deploy braucht,
  fehlgeschlagen, gibt es die Jobs und den Link zum Lauf aus und stoppt. Ein Job, der noch läuft,
  stoppt es nicht. Ein roter Job, den der Deploy nicht braucht, etwa `local-tooling`, ist eine
  Warnung.
- Es setzt deine eigenen Commits oben auf diesen Commit. Eine geänderte verfolgte Datei oder ein
  Konflikt stoppt es mit der Meldung von git; `git rebase --abort` macht einen halb fertigen
  Rebase rückgängig.
- Es führt `pnpm install --frozen-lockfile` aus, wenn sich die Lockfile geändert hat.
- Ohne eigene Commits endet es mit `in sync with <commit>; CI green` (oder `running`).
- Mit eigenen Commits baut und testet es sie in einer temporären Kopie des Repositorys: die
  Content- und die visuellen Tests. Nicht verfolgte Dateien und eine `.env` deines Checkouts
  erreichen diese Kopie nicht. Eine fehlgeschlagene Baseline nennt den Befehl, der sie übernimmt:
  führe ihn in deinem Checkout aus und committe.
  Die letzte Zeile zählt die Tests jedes Projekts, etwa
  `1 commit of your own on 86be8c8: content 12 passed, visual 46 passed; CI green`.

Es stoppt beim ersten Schritt, der fehlschlägt, und korrigiert nichts. Es pusht, mergt und
kommentiert nie und startet keinen Workflow. Es baut nur in seiner temporären Kopie: dein eigenes `dist/` bleibt, wie es war.
Jeder Schritt beginnt mit einer Zeile, die mit `▸` anfängt, ebenso die Zeile, die nennt, wie viele
Commits es von `origin/main` geholt hat. Beide Skripte schreiben diese Zeilen auch nach `.sync.log`
im Wurzelverzeichnis des Repositorys, das git ignoriert und das jeder Lauf neu beginnt; `/sync`
verfolgt diese Datei.

`pnpm run ci:watch` verfolgt CI des neuesten Commits von `origin/main`, den du gerade gepusht hast.
Es gibt eine Zeile aus, wenn es den Lauf findet, und eine, sobald ein Job endet, dann eine dieser:

| Letzte Zeile | Exit-Code |
| :--- | :--- |
| `CI green and deployed: <run>` | 0 |
| `CI red: <failed jobs>: <run>` | 1 |
| `CI still running after 20 minutes: <run>` | 1 |

Es fragt GitHub alle 15 Sekunden und liest nur: es holt nichts, pusht nichts und startet keinen
Workflow.

> [!WARNING]
> Der Job `deploy` besteht auch, wenn ein neuerer Push auf `main` zuerst kam: dann deployt dieser
> Push, und `ci:watch` sagt trotzdem `deployed`.

## Testen

Die Tests lesen die Seiten aus der Sitemap in `dist/`, also wird eine neue Seite getestet, ohne
dass sich eine Testdatei ändert. Ein Build muss existieren und aktuell sein: führe zuerst
`pnpm run build:only` aus.

Jeder Lauf startet seine eigene Vorschau von `dist/` auf einem freien Port und stoppt sie, wenn der
Lauf endet. Ein Lauf nutzt nie einen Server, der schon läuft.

| Projekt | Was es prüft | Baselines |
| :--- | :--- | :--- |
| `content` | den Accessibility-Baum jeder Seite | `tests/expect-contents/` |
| `visual` | einen Screenshot jeder Seite, hell und dunkel, in Chromium | `tests/visual.spec.ts-snapshots/` |
| `chromium`, `firefox`, `webkit` | die Navigation durch die Seite und die Lightbox jedes Posts | `tests/expect-contents/` |
| `baselines` | jede Seite hat ihre Screenshots; keine Baseline bleibt von einer Seite, die weg ist | keine |
| `drafts-build` | nichts aus `src/drafts/` erreicht `dist/` | keine |
| `drafts-dev` | `pnpm run dev` listet Entwürfe, und `hidden` wirkt | keine |
| `tooling` | die Skripte: die Seitenliste des Watchers, die Server eines Laufs, `pnpm run sync`, `pnpm run ci:watch` | keine |
| `watcher` | `pnpm run test:watch` vom Veröffentlichen bis zu neuen Baselines, in einer Kopie des Repositorys; das langsamste | keine |

`drafts-dev` schreibt während seines Laufs zwei Fixture-Entwürfe in dein `src/drafts/` und löscht
sie am Ende. Ein laufendes `pnpm run dev` zeigt sie solange; nach einem abgebrochenen Lauf löschst
du sie selbst.

### Baselines

Eine Baseline ist der gespeicherte Accessibility-Baum oder Screenshot einer Seite. Ein Test
schlägt fehl, wenn die Seite davon abweicht.

- Der Accessibility-Baum muss genau passen. Daten, Lesezeiten und Zählungen werden über ein Muster
  verglichen, also veralten sie nicht.
- Ein Screenshot schlägt fehl, wenn mehr als 2 % seiner Pixel abweichen.
- Eine Seite ohne Baseline schlägt ebenfalls fehl. Lokal schreibt der Lauf die fehlende Baseline
  und schlägt mit Absicht fehl, damit du sie siehst, bevor du sie committest. CI schreibt nie eine
  Baseline.
- Screenshots kommen vom Browser im Playwright-Image, lokal wie in CI, also gibt es einen Satz:
  `*-linux.png`. Das Image folgt der Version von `@playwright/test` in der Lockfile, und sein
  erster Lauf nach einem Update lädt einige GB herunter.

Nach einem fehlgeschlagenen `pnpm run test` in einem Terminal bietet eine Frage an, alle
geänderten Baselines zu übernehmen:

```text
▸ 18 screenshot baselines did not match.
▸ 3 aria baselines did not match.

  Review the diffs above - only accept them if the change is intended.
  Accept with: pnpm run test:visual:update && pnpm run test:content:update

  Do you want to run all 2 updates now? [y/N]
```

Ohne Terminal, etwa in CI, entfällt die Frage, und die Zeile `Accept with:` bleibt. Ein fehlgeschlagener
Navigationstest oder eine fehlgeschlagene Prüfung von `baselines` wird nie angeboten.

Eine Änderung von Hand übernehmen:

```sh
pnpm run build:only
pnpm run test:visual:update      # oder test:content:update
git diff --stat tests/           # prüfe, was sich geändert hat, dann committe es mit der Änderung
```

> [!WARNING]
> Ein Lauf, der mit `pnpm exec playwright test` startet, nutzt die Browser deines Rechners, die
> dieses Repository nicht installiert. Führe jeden Test über ein `pnpm run`-Skript aus, oder setze
> `node scripts/browser-server.ts` vor den Befehl.

Eine Variable `PW_TEST_CONNECT_*` in deiner Umgebung stoppt jeden Lauf: `playwright.config.ts`
lädt dann nicht. Entferne sie.

Wenn sich mehr Seiten geändert haben, als du angefasst hast, hat sich etwas für alle geändert,
etwa eine Schrift, eine gemeinsame Komponente oder ein neuer Browser. Prüfe das, bevor du
committest.

### Watch-Modus

`pnpm run test:watch` läuft in einem eigenen Terminal. Eine Änderung in `src/` baut die Seite und
führt dann die Content-Tests aus; eine Änderung in `tests/` führt die Tests aus. Die langsameren
Screenshot-Tests laufen nur, wenn der Watcher nach einem Build neue Seiten findet, etwa einen
veröffentlichten Post:

```text
▸ 6 new routes in the sitemap:
    /blog/code-is-cheap-engineering-is-not/
    /tags/ai/
    …

  Update content and visual baselines for them now? [y/N]
```

Bei `y` schreibt er die fehlenden Baselines der neuen Seiten und überschreibt jede Baseline, die
sich geändert hat, etwa die des Archivs und von `/tags/`, jeweils gegen einen Build, nie gegen den
Dev-Server. Ohne Terminal gibt er `Accept with: …` aus, statt zu fragen.

## Was die Tests schützen

Alles unten wurde für diese Seite gebaut, nicht aus dem Theme übernommen. Jede Zeile nennt den
Test, der fehlschlägt, wenn ein Update oder eine Änderung es kaputt macht.

| Verhalten | Test |
| :--- | :--- |
| `src/drafts/` gehört nur unter `pnpm run dev` zum Blog, und nichts davon erreicht den Build | `drafts.dev.spec.ts`, `drafts.build.spec.ts` |
| Ein Entwurf hat den magentafarbenen Rahmen, der kein Layout ändert; `hidden: true` entfernt ihn überall | `drafts.dev.spec.ts` |
| Ein Post behält seine URL, wenn er aus `src/drafts/` umzieht | `drafts.dev.spec.ts` |
| Jede Seite in der Sitemap hat beide Baselines, und keine Baseline bleibt von einer Seite, die weg ist | `content.spec.ts`, `visual.spec.ts`, `baseline-parity.spec.ts` |
| Footer, Hero und Kontaktseite verlinken nur Twitter und GitHub; das Impressum nennt die Quelle und GPL-3.0 | `content.spec.ts`, `visual.spec.ts` |
| Jedes Bild in einem Post außer seinem `seo.image` öffnet sich in der Lightbox | `lightbox.spec.ts` |
| `pnpm run test:watch` findet neue Seiten, fragt und schreibt bei `y` beide Baselines | `tooling.spec.ts`, `watcher.spec.ts` |
| `pnpm run sync` stoppt außerhalb von `main`, bei rotem CI oder einem Konflikt, testet deine Commits und pusht nie | `sync.spec.ts` |
| `pnpm run ci:watch` endet nur mit 0, wenn jeder Job, den der Deploy braucht, und der Deploy bestanden haben | `sync.spec.ts` |
| Die Browser der Screenshot-Tests erreichen nur die Vorschau und kein Netzwerk | `visual.spec.ts`, `tooling.spec.ts` |

## Continuous Integration

`.github/workflows/ci.yml` läuft bei jedem Pull Request und jedem Push auf `main`.

| Job | Was er tut |
| :--- | :--- |
| `format`, `lint`, `typecheck` | die Prüfungen aus [Vor einem Commit](#vor-einem-commit) |
| `build` | baut `dist/` einmal; die Jobs darunter nehmen diesen Build |
| `test` | ein Job pro Testprojekt der Seite, etwa `test (visual)` |
| `local-tooling` | die Projekte `tooling` und `watcher`, die die Skripte schützen, nicht die Seite |
| `deploy-dry-run` | die Installation des Deploys und wrangler, ohne Secret |
| `comment` | bei einem Pull Request dieses Repositorys mit fehlgeschlagenen Tests ein Kommentar, der sie auflistet |
| `deploy` | bei einem Push auf `main`, nach `format`, `lint`, `typecheck`, `build` und `test` |

- Ein Pull Request wird nur gemergt, wenn `format`, `lint`, `typecheck`, `build`,
  `deploy-dry-run`, `local-tooling` und jeder `test`-Job bestanden haben, außer ein
  Organisations-Admin umgeht die Regel.
- Jeder Job, der installiert, führt vor und nach der Installation den Supply-Check von
  honeyglass/actions aus; er verweigert unter anderem pnpm-Einstellungen außerhalb der gemeinsamen
  Vorlage.
- Ein fehlgeschlagener Test-Job lädt `playwright-report-<job>` mit den abweichenden Bildern hoch.
- CI schreibt nie eine Baseline: übernimm eine Änderung lokal und committe sie.

## Dependabot

Dependabot ist GitHubs Bot, der Updates als Pull Requests vorschlägt: sonntags einen für die
npm-Pakete der Seite und einen für `deploy/`, und einmal im Monat einen für GitHub Actions. Welche
automatisch gemergt werden, wie lange jeder wartet und dass ein Merge deployt, steht in
[SECURITY.de.md](SECURITY.de.md) und in
[dependabot-auto-merge](https://github.com/honeyglass/actions/blob/main/dependabot-auto-merge/README.de.md).

## Deployment

Der Job `deploy` lädt den Build mit wrangler aus `deploy/`, einem Ordner mit eigener Lockfile, auf
Cloudflare Pages hoch, Projekt `honey-glass`:

```sh
pnpm exec wrangler pages deploy ../dist --project-name=honey-glass --branch=main   # in deploy/
```

Es läuft immer nur ein Deploy, und nur der neueste Commit von `main` deployt. Nur GitHub Actions
deployt: die eigene Git-Integration von Cloudflare ist abgeschaltet.

### Einmalige Einrichtung

**Cloudflare**: dash.cloudflare.com > Workers & Pages > honey-glass > View details > Build >
Settings:

- `Branch control`: schalte `Enable automatic production branch deployments` ab. Der Hinweis, den
  Cloudflare danach zeigt, ist erwartet.
- `Preview branch`: wähle `None (Disable automatic branch deployments)`.
- `Build configurations`: lass `Build command` und `Output directory` leer; CI baut die Seite.
- `Git repository`: setze die GitHub-App von Cloudflare Pages unter
  [github.com/settings/installations](https://github.com/settings/installations) aus.

**API-Token**: dash.cloudflare.com/profile/api-tokens > Create token > Create custom token, mit
den Rechten `Account | Cloudflare Pages | Edit` und `User | User Details | Read`, und unter Account
Resources das eine Konto, das honey-glass enthält, nicht alle Konten.

**Account ID**: dash.cloudflare.com > honey.glass, unten unter `Account ID`.

**GitHub**: Repository Settings > Secrets and variables > Actions > New repository secret:

| Secret | Wert |
| :--- | :--- |
| `CLOUDFLARE_API_TOKEN` | der oben erstellte Token |
| `CLOUDFLARE_ACCOUNT_ID` | die oben kopierte Account ID |

## Projektstruktur

```text
├── .github/
│   ├── dependabot.yml                 # die Updates von Dependabot
│   ├── scripts/                       # comment-failed-tests.cjs, für den Job comment
│   └── workflows/                     # ci.yml und die drei Dependabot-Workflows
├── .husky/pre-commit                  # ESLint und Prettier auf den vorgemerkten Dateien
├── deploy/                            # wrangler, mit eigener Lockfile
├── diagrams/                          # die HTML-Quellen der gezeichneten Bilder in public/
├── public/                            # Bilder und Dateien, unverändert nach dist/ kopiert
├── scripts/
│   ├── browser-server.ts              # führt einen Befehl mit den Browsern des Playwright-Images aus
│   ├── list-failed-tests.ts           # CI: die fehlgeschlagenen Tests eines Jobs, für den Kommentar
│   ├── sync.ts                        # pnpm run sync
│   ├── test.ts                        # pnpm run test, mit der Frage nach einem Fehlschlag
│   ├── watch-ci.ts                    # pnpm run ci:watch
│   ├── watch-tests.ts                 # pnpm run test:watch
│   └── lib/                           # Helfer der Skripte
├── src/
│   ├── components/, icons/, layouts/, styles/
│   ├── content/                       # blog/, pages/ (etwa das Impressum), projects/
│   ├── content.config.ts              # die Frontmatter jeder Sammlung
│   ├── data/site-config.ts            # Titel, Menüs, Social Links und der Hero
│   ├── drafts/                        # deine Entwürfe, nicht im Repository
│   ├── pages/                         # die Routen: Startseite, blog/, projects/, tags/, rss.xml
│   ├── plugins/                       # die Lesezeit eines Posts
│   └── utils/                         # getPublishedPosts() und andere Helfer
├── tests/
│   ├── expect-contents/               # die Accessibility-Baselines, <route>.aria.yml
│   ├── visual.spec.ts-snapshots/      # die Screenshot-Baselines
│   └── *.spec.ts                      # die Tests der Projekte oben
├── astro.config.mjs, playwright.config.ts, eslint.config.js, tsconfig.json
└── package.json, pnpm-workspace.yaml, .nvmrc
```

Eine Liste von Posts liest sie über `getPublishedPosts()` in `src/utils/data-utils.ts`, das
`hidden`-Posts und, außerhalb von `pnpm run dev`, Entwürfe auslässt.
