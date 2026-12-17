# Sicherheit

blog folgt den gemeinsamen Regeln der Organisation honeyglass gegen Angriffe auf die
Lieferkette; sie stehen in
[der SECURITY.md von honeyglass/actions](https://github.com/honeyglass/actions/blob/main/SECURITY.de.md).
Diese Datei nennt nur, was blog ergänzt oder anders macht, und was dir überlassen bleibt.

## Eine Schwachstelle melden

Öffne für eine Schwachstelle kein Issue. Melde sie vertraulich, über
[das Formular dieses Repositorys](https://github.com/honeyglass/blog/security/advisories/new).
Nur du und die Leute, die das Repository pflegen, sehen die Meldung, bis die Korrektur
veröffentlicht ist.

## Regeln von blog

blog ist die Website honey.glass. CI baut und testet sie, und der Job `deploy` von `ci.yml`
veröffentlicht sie auf Cloudflare Pages. Anders als die gemeinsame Regel bekommt dieser Job
Secrets: den Cloudflare-Token und die ID des Cloudflare-Kontos.

### Der Deploy

| Regel | Schützt vor | Festgelegt in |
| :--- | :--- | :--- |
| Nur ein Push auf `main` deployt, nachdem die Jobs format, lint, typecheck, build und test bestanden haben | einem Pull Request oder einem Commit mit fehlgeschlagenen Prüfungen der Website, der die Website erreicht | `ci.yml`, Job `deploy` |
| Nur der neueste Commit von `main` deployt, immer nur ein Deploy auf einmal | einem älteren Lauf, der eine ältere Version zurück auf die Website bringt | `ci.yml`, Job `deploy` |
| Der Cloudflare-Token erreicht nur den Step, der wrangler ausführt, in einem Job, der `deploy/` und den Supply Check installiert, kein Paket der Website, und kein Installationsskript ausführt | einem Paket der Website, das den Token liest | `ci.yml`, `deploy/` |
| Dependabot schlägt ein Versionsupdate für `deploy/` vor, wenn es 14 Tage alt ist, nicht drei | keinem Angriff: die Pakete von wrangler sind oft ein, zwei Tage alt, und der Check von dependabot-auto-merge hält ein neues Paket 14 Tage fest, so wird das Update von selbst gemergt | `.github/dependabot.yml` |

### CI und dein Rechner

| Regel | Schützt vor | Festgelegt in |
| :--- | :--- | :--- |
| Jeder Job, der npm-Code ausführt, kann nur lesen; der Job `comment`, der einen Kommentar im Pull Request schreiben darf, führt keinen npm-Code aus, nimmt sein Skript aus dem Basis-Commit des Pull Requests und prüft die Form jedes Werts, den er postet | Code eines Pull Requests aus einem Fork oder von Dependabot, der mit dem Token schreibt, und einem Testbericht, der zu einem Link oder einer Erwähnung wird | `ci.yml`, `.github/scripts/comment-failed-tests.cjs` |
| Kein Job stellt einen Cache wieder her | einem Paketspeicher oder Image, das ein anderer Lauf gespeichert hat | `ci.yml` |
| Die Tests und der Deploy holen den Build über seine ID, nicht über seinen Namen | einem Build, den ein späterer Job ersetzt hat | `ci.yml` |
| `pnpm run sync` macht nur weiter, wenn jeder Job, den der Deploy braucht, auf `main` bestanden hat oder noch läuft, testet deine eigenen Commits in einem frischen Checkout und pusht nie | einem Push auf ein rotes `main` und einem Test, der nur mit einer Datei deines Checkouts besteht | `scripts/sync.ts`, `scripts/lib/ci.ts` |
| `pnpm run ci:watch` liest nur: es holt nichts, pusht nichts und fragt GitHub nur mit GET | einer Beobachtung nach dem Push, die das Repository oder GitHub ändert, da `/sync` sie ohne Rückfrage ausführt | `scripts/watch-ci.ts`, `scripts/lib/ci.ts` |
| Nur du startest `/sync`, das ohne Rückfrage committet, `pnpm run sync` ausführt, `main` pusht und `pnpm run ci:watch` ausführt und ihre Ausgabe mit dem Monitor-Tool verfolgt; `tail` ist nur auf `.sync.log` erlaubt, der Fortschrittsdatei von `/sync`, so liest die Session keine andere Datei ohne Rückfrage | einer Session, die eine README oder eine Webseite dazu brachte, in deinem Namen zu pushen; das Ruleset von `main` erkennt nicht, wer einen Push mit deinen Zugangsdaten gestartet hat | `.claude/skills/sync/SKILL.md` |

### Screenshot-Tests

Die Screenshot-Tests vergleichen die Seiten mit gespeicherten Bildern und Seitenbäumen, den Baselines.

| Regel | Schützt vor | Festgelegt in |
| :--- | :--- | :--- |
| Eine Baseline entsteht nur auf deinem Rechner; CI vergleicht nur | einem Workflow, der eine Baseline ändert | `playwright.config.ts` |
| Ein Testlauf über ein `pnpm run`-Skript führt die Browser im Playwright-Image aus, ohne Netzwerk, Umgebungsvariablen oder Mounts; sie erreichen nur den einen Port deines Rechners, den ihr Test braucht | einem Skript der Website, das das Internet, ein Secret oder ein anderes Programm auf deinem Rechner erreicht | `scripts/browser-server.ts`, `tests/connect-options.ts` |
| In `tests/visual.spec.ts` geht jede Anfrage, die die Route der Seite sieht, nur an die Vorschau der Website; ein WebSocket und die späteren Schritte einer Weiterleitung finden kein Netzwerk | einer Anfrage an jede andere Adresse | `tests/visual.spec.ts` |
| In `tests/visual.spec.ts` macht nur ein Browser, der auf Linux läuft, einen Screenshot | einer Screenshot-Baseline aus dem Browser deines Macs | `tests/visual.spec.ts` |

Welche Installationsskripte blog ausführen darf und welches Paket es hochzieht, steht in der
[Referenz des Supply Checks](https://github.com/honeyglass/actions/blob/main/supply-check/REFERENCE.md).

## Ein Beispiel

Das Beispiel zeigt, wie der Cloudflare-Token von den Paketen der Website fernbleibt.

1. Ein Push auf `main` startet `ci.yml`. Der Job `deploy` wartet auf die Jobs format, lint,
   typecheck, build und test.
2. Er installiert `deploy/`, dessen Lockfile wrangler und seine Pakete enthält, ohne
   Installationsskripte. Kein Paket der Website ist in diesem Job.
3. Ein Step ohne Secrets fragt GitHub nach dem neuesten Commit von `main`. Ein älterer Commit
   endet hier.
4. Nur der Step `Deploy` bekommt den Token, und er führt `wrangler pages deploy` aus.

Der Gegenfall ist ein Pull Request, auch einer von Dependabot. Der Job `deploy-dry-run`, der
auch bei jedem Push läuft, macht dieselbe Installation und führt wrangler ohne jedes Secret aus,
und nichts wird deployt. Sobald die Merge-App einen Pull Request von Dependabot mergt, ist dieser
Merge ein Push auf `main`, und er deployt ohne dich.

## Was du selbst prüfst

| Was du tust | Warum |
| :--- | :--- |
| Sieh dir ohne lean-code vor `/sync` `git status` an | `/sync` committet dann jede geänderte Datei, die `.gitignore` nicht ausschließt, ohne die Secret-Prüfung von `commit_auto` aus lean-code; GitHub verweigert nur einen Push mit einem Secret eines bekannten Musters, etwa einem Token oder einem privaten Schlüssel |
| Installiere mit `pnpm install --frozen-lockfile`, wie CI es tut | anders als die gemeinsame Regel nennt `package.json` Versionsbereiche wie `"astro": "^7.4.14"`, keine exakten Versionen; nur die Lockfile legt jede Version fest |
| Gib Schreibrechte auf blog nur Leuten, denen du vertraust | ein Pull Request von einem Branch von blog führt seinen eigenen Job `comment` aus, mit dem Recht, Kommentare im Pull Request zu schreiben, bevor du ihn mergst |
| Führe die Tests über die `pnpm run`-Skripte von blog aus, etwa `test:visual:update`, nie mit `pnpm exec playwright test` | nur diese Skripte starten das Playwright-Image; ohne es laufen die Browser auf deinem Rechner, mit seinem Netzwerk, und ein Linux-Browser außerhalb des Images besteht die Linux-Prüfung ebenfalls |
| Führe die Tests auf einem Rechner aus, dessen Programmen du vertraust | während die Tests laufen, fragt ihr Server auf `127.0.0.1` nach keinem Passwort, also kann ein Programm auf deinem Rechner seine Browser steuern; der Server endet mit den Tests |
| Gib einem neuen Cloudflare-Token denselben Umfang: ein Konto, die Rechte Cloudflare Pages Edit (account) und User Details Read (user) | der Umfang wird im Dashboard von Cloudflare festgelegt, und keine Prüfung hält ihn |

Zwei Grenzen brauchen nichts von dir. Das Playwright-Image ist über seinen Tag benannt, nicht über
seinen Digest, also kann Microsoft den Tag auf ein anderes Image zeigen lassen, und ein Minor- oder
Patch-Update von `@playwright/test` wird von selbst gemergt und bringt das Image seiner Version.
Der Container teilt den IPC-Namespace, den gemeinsamen Speicher, seines Hosts (`--ipc=host`), weil
Chromium ihn braucht; ohne Netzwerk laden die Browser kein Skript von außen.

Was du für die gemeinsamen Regeln selbst prüfst, steht in
[honeyglass/actions](https://github.com/honeyglass/actions/blob/main/SECURITY.de.md#was-du-selbst-prüfst).

## Wenn du etwas hinzufügst

1. **Ein Job, der npm-Code ausführt**: gib ihm nur `contents: read`. Ein Job, der schreibt, führt
   keinen npm-Code aus, wie `comment`.
2. **Ein Secret**: jedes ist eine Ausnahme von der gemeinsamen Regel, die du entscheidest. Gib es
   dem einen Step, der es braucht, in einem Job, der nichts von der Website installiert, wie
   `deploy`.
3. **Ein Screenshot-Test**: schreibe ihn in `tests/visual.spec.ts`, oder gib seiner Datei die Route
   und die Linux-Prüfung dieser Datei.
4. **Ein Paket oder ein Workflow**: folge den gemeinsamen Regeln in
   [honeyglass/actions](https://github.com/honeyglass/actions/blob/main/SECURITY.de.md#wenn-du-einen-workflow-schreibst).
