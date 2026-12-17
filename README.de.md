# honey.glass

Der persönliche Blog und die Projektseite unter <https://honey.glass>, gebaut mit
[Astro](https://astro.build) 7, MDX und Tailwind CSS 4. Ein Push auf `main` veröffentlicht sie,
nachdem CI jede öffentliche Seite mit ihrem gespeicherten Accessibility-Baum und Screenshot
verglichen hat.

Diese Seite bringt dich von einem frischen Klon zu einem veröffentlichten Post. Jedes Detail steht
in [REFERENCE.de.md](REFERENCE.de.md).

**Veröffentliche mit `/sync`.** In einer Claude-Code-Session in diesem Repository committet `/sync`
deine Änderungen, führt `pnpm run sync` aus, pusht `main` und verfolgt CI, bis es deployt. Nur du
startest es, nie Claude von sich aus. Ohne Claude Code machst du dieselben vier Schritte von Hand
([Veröffentlichen](REFERENCE.de.md#veröffentlichen)).

## Ein Beispiel: einen Post veröffentlichen

1. `mkdir -p src/drafts` und schreibe `src/drafts/my-post.mdx` mit `title` und `publishDate`.
2. `pnpm run dev` zeigt ihn unter <http://localhost:4321/blog/my-post/>, und seine Karte im Archiv
   unter <http://localhost:4321/blog/> hat einen magentafarbenen Rahmen.
3. Starte `pnpm run test:watch` in einem zweiten Terminal.
4. `mv src/drafts/my-post.mdx src/content/blog/` veröffentlicht ihn, unter derselben URL. Der
   Watcher baut, findet die neuen Seiten und fragt, ob er ihre Baselines schreiben soll; antworte `y`.
5. Führe `/sync` aus. CI testet erneut und deployt.

Der Gegenfall ist ein Entwurf: alles in `src/drafts/` erscheint nur unter `pnpm run dev`, und der
Build, die Baselines und die Website sehen es nie. `.gitignore` hält den Ordner aus dem Repository.

## Wie eine Änderung auf die Website kommt

```text
 1 schreiben         2 testen             3 sync              4 pushen          5 deployen

 ein Post oder  ──▶  pnpm run test  ──▶   pnpm run sync  ──▶  git push    ──▶   CI testet und
 Code in src/        gegen dist/          CI von main,        origin main       deployt main
                                          Rebase
```

1. **Schreiben**: ein Post oder eine Änderung in `src/`. Ein Post liegt in `src/drafts/`, solange er
   nicht fertig ist.
2. **Testen** gegen einen Build in `dist/`: die Tests lesen die Seiten aus seiner Sitemap und
   vergleichen jede mit ihren Baselines: dem gespeicherten Accessibility-Baum und zwei
   Screenshots, hell und dunkel.
3. **Sync** mit `pnpm run sync`: es prüft, dass CI von `main` nicht rot ist, setzt deine Commits
   oben auf `main` und führt die Content- und visuellen Tests auf ihnen in einer frischen Kopie
   aus. Es pusht nie.
4. **Pushen**: `main` pushen. Nur ein Admin der Organisation honeyglass darf auf `main` pushen.
5. **Deployen**: CI führt jede Prüfung erneut aus; sobald format, lint, typecheck, build und test
   bestanden haben, geht der neueste Commit von `main` auf Cloudflare Pages.

`/sync` führt die Schritte 3 und 4 für dich aus, nachdem es deine Änderungen committet hat, und
verfolgt Schritt 5 mit `pnpm run ci:watch`.

Dependabot schlägt jeden Sonntag npm-Updates und einmal im Monat Action-Updates vor. Ein Patch- oder
Minor-Update von npm, das jede Prüfung besteht, wird automatisch gemergt und deployt; der Rest wartet
auf dich, siehe [Dependabot](REFERENCE.de.md#dependabot).

## Einrichtung

1. Node 24, wie `.nvmrc` es nennt: `nvm use`.
2. pnpm, wie `package.json` es mit seinem Hash pinnt: `corepack enable`.
3. Docker, weil jeder Testlauf seine Browser aus dem Playwright-Image nimmt. Auf einem Mac
   installiere [colima](https://github.com/abiosoft/colima) und die Docker-CLI
   (`brew install colima docker`); die Skripte starten colima, wenn kein Docker antwortet, und
   stoppen es wieder, wenn sie enden und kein anderer Container läuft.
4. Die GitHub CLI, angemeldet, für `pnpm run sync` und `pnpm run ci:watch`: `gh auth login`.
5. `pnpm install --frozen-lockfile`, dann liefert `pnpm run dev` die Seite unter
   <http://localhost:4321> aus.

Mehr zu jedem Punkt: [Voraussetzungen](REFERENCE.de.md#voraussetzungen).

## Befehle

| Befehl | Was er tut |
| :--- | :--- |
| `pnpm run dev` | die Seite mit deinen Entwürfen, auf `localhost:4321` |
| `pnpm run build:only` | baut die Seite nach `dist/`, das die Tests brauchen |
| `pnpm run test:watch` | führt die Content-Tests bei jeder Änderung aus und bietet Baselines für neue Seiten an |
| `pnpm run test` | jeder Test gegen `dist/`, und bietet an, geänderte Baselines zu übernehmen |
| `pnpm run sync` | prüft CI von `main`, setzt deine Commits oben auf und führt die Content- und visuellen Tests auf ihnen aus |
| `pnpm run ci:watch` | verfolgt CI des Commits, den du gepusht hast, bis er deployt oder rot ist |
| `/sync` in Claude Code | committet, führt `pnpm run sync` aus, pusht `main` und führt `pnpm run ci:watch` aus |

Jeder Befehl, auch die Update-Skripte: [Befehle](REFERENCE.de.md#befehle).

## Wenn etwas fehlschlägt

| Du siehst | Tu das |
| :--- | :--- |
| `dist/ not found - run pnpm run build before the tests.` | führe zuerst `pnpm run build:only` aus |
| Ein Screenshot oder Accessibility-Baum weicht ab, und es ist deine Änderung | antworte `y` auf die Frage nach dem Lauf, oder führe `pnpm run test:visual:update` und `pnpm run test:content:update` aus, dann committe die neuen Baselines |
| Eine Abweichung, die du nicht gemacht hast | eine Regression: korrigiere den Code, nicht die Baseline |
| `pnpm run sync` listet fehlgeschlagene Jobs und einen Link zum Lauf | `main` ist rot: korrigiere es, bevor du pushst |
| `this browser runs on MacIntel` | führe die Tests über ein `pnpm run`-Skript aus, das das Playwright-Image startet |
| `colima start` schlägt fehl | starte Docker selbst, dann führe den Befehl erneut aus |

## Sicherheit

Die Regeln, denen dieses Repository gegen Angriffe auf die Lieferkette folgt, und wie du eine
Schwachstelle meldest: [SECURITY.de.md](SECURITY.de.md).

## Lizenz

[GPL-3.0](LICENSE). Die Seite begann als Fork des
[dante-astro-theme](https://github.com/JustGoodUI/dante-astro-theme) von JustGoodUI, das ebenfalls
unter GPL-3.0 steht.
