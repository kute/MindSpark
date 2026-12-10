# i18n phase 1 progress: the state this branch was left in

Branch `feature/i18n-framework`, based on `fork/main` at `3980df4`.
Dated 2026-12-10. Written to survive a handover: what is done, what is
half-done, what the next step is, and which decisions should not be reopened.

Short version: the message layer and the static-shell markup are in and the
suite is green, but nothing calls `applyStaticTranslations()` yet and the
`zh-CN` catalogue is empty, so the UI is still entirely English.

## 1. What this branch actually contains

### 1.1 `public/i18n.js` (new, 170 lines)

A plain same-origin script, loaded synchronously in `<head>`. No dependency,
no fetch, no build step, no ES module.

| Group | Functions | Behaviour |
|---|---|---|
| locale | `normalizeLocaleTag` `resolveLocale` `browserLocalePreference` `browserLanguages` `detectLocale` `getLocale` `setLocale` | `auto` / `en` / `zh-CN`; `zh`, `zh-CN`, `zh-SG`, `zh-Hans*` map to `zh-CN`; `zh-TW`, `zh-HK`, `zh-MO`, `zh-Hant*` fall back to `en` rather than showing Simplified; an invalid stored value falls back to `en` |
| messages | `messagePlaceholders` `samePlaceholders` `selectPluralMessage` `interpolateMessage` `t` | `t(key, english, vars)`; a missing key returns the English and warns once per key; a placeholder-set mismatch also returns the English |
| static DOM | `originalStaticText` `translateStaticElement` `applyStaticTranslations` | `[data-i18n]` writes `textContent`; `[data-i18n-attr]` writes `title`, `aria-label`, `placeholder`, `data-placeholder`; original English kept in a `WeakMap` |
| formatting | `formatNumber` `formatDate` `formatRelativeTime` | `Intl.NumberFormat`, `Intl.DateTimeFormat`, `Intl.RelativeTimeFormat` with the app locale passed explicitly |
| load time | `syncHtmlLang()` | sets `<html lang>` before any deferred script runs |

### 1.2 `public/index.html`

- `i18n.js` loads after `boot.js`: `boot.js`, `i18n.js`, then deferred
  `templates.js`, `app.js`, `sw-register.js`.
- 83 markers over 73 unique keys: 27 `data-i18n` markers (25 keys) and 56
  `data-i18n-attr` markers (49 keys).
- Covered: the whole top bar including the search and replace row, the tab
  strip, the sidebar tabs and footer links, the empty state card, the status
  bar (shortcut hint, save pill, token total, user menu, zoom row, overview),
  the sign-in card heading and the repository `<details>`.
- Rich blocks are marked leaf by leaf. `mindspark-maps` and the repository
  summary keep their `<code>` and links, and there is no `data-i18n-html`.

The 73 keys, for whoever fills in the catalogue next:

```text
account.signOut common.close common.dragResize common.moreActions donate.support
edit.redo edit.undo empty.body empty.create empty.title export.open focus.hint
footer.noLimits footer.openSource github.reportBug github.reportIssue github.starsLabel
github.viewSource gpt.hint layout.tidy login.chooseForge login.configureRepo
login.repoIntroAfter login.repoIntroBefore login.repository login.signIn
map.accessibleName map.new map.newMind map.untitledMap maps.tab maps.yours
markdown.mode memoryStudio.hint memoryStudio.label node.addChild node.addTopic
node.collapseAll outline.hint overview.collapse overview.hint prefs.hint qotd.new
save.saved search.all search.allMaps search.find search.open search.replace
search.replaceAll search.replaceNext search.replaceWith search.toggleReplace
shortcut.all shortcut.child shortcut.edit shortcut.link shortcut.navigate
shortcut.remove shortcut.sibling sidebar.open sidebar.toggle tabs.hint
templates.start templates.tab theme.open tokens.totalHint vars.hint zoom.custom
zoom.fit zoom.in zoom.level zoom.out
```

### 1.3 Two markup assertions relaxed

Both pinned the old literal markup. The behaviour they check is unchanged.

| File | Before | After |
|---|---|---|
| `test/a11y-and-docs.test.mjs` | `/<div id="viewport" role="tree" aria-label="Mind map">/` | allows the added attributes via `[^>]*>` |
| `test/repo-target-ui.test.mjs` | `/<summary>Configure repository <code class="repo-current">/` | allows one wrapping `span` inside the summary |

## 2. Where the work stops

1. **Nothing calls the static pass.** `i18n.js` ends with `syncHtmlLang()`
   only. `applyStaticTranslations(document)` is never invoked, so the 73 keys
   currently do nothing. This is the interruption point, not a defect.
2. **The catalogue is an empty table.** `I18N_MESSAGES = { 'zh-CN': {} }`.
   That is deliberate for phase 1, but if the static pass is wired up before
   the catalogue is filled, a `zh-CN` browser will see English plus one
   `console.warn` per key (once each, so 73 lines, not a flood).
3. **`app.js` is untouched.** `grep i18n public/app.js` finds nothing: the
   dynamic strings, the `PREFS` language key and the language control are all
   still ahead.

## 3. Remaining work

| # | Item | State | Where |
|---|---|---|---|
| 1 | call `applyStaticTranslations()` at boot | not started | `public/app.js`, before dynamic UI is built |
| 2 | add `./i18n.js` to `SHELL` and bump `CACHE` in `sw.js` | not started; cache is still `mindspark-shell-v4` without the script, so an offline load misses it | `public/sw.js`, near lines 35 and 43 |
| 3 | add `i18n.js` to `CLIENT_FILES` in the test helper | not started; currently `templates.js`, `app.js` only | `test/helpers/load-app-fns.mjs`, keep it before `templates.js` |
| 4 | a real `test/i18n.test.mjs` | not started, zero i18n tests | `test/` |
| 5 | migrate `app.js` dynamic strings to `t(key, english, vars)` | not started, zero call sites | `public/app.js`, 19682 lines, this is the bulk |
| 6 | register `mindspark:lang` in `PREFS` and add the control to the Appearance section | not started | `public/app.js` |
| 7 | mark the rest of `index.html` | not started, about 77 lines of visible English left (sign-in steps, AI panel, more menu, preferences) | `public/index.html` |
| 8 | record the message table, script order and translation rules in `AGENTS.md` | not started | `AGENTS.md` |
| 9 | standalone viewer strings and root `lang` | not started | `public/app.js` export path |
| 10 | asset smoke and offline shell check | not started | `test/` |

Phase 2 (`feature/zh-cn`) has not begun: the catalogue itself, the language
picker, the bilingual test pairs and the browser checks are all open.

## 4. Decisions that should not be reopened

1. English stays at the call site; the Chinese table is separate. There is no
   second full English catalogue.
2. A missing key returns the English, never a bare key. A placeholder-set
   mismatch returns the English too, so interpolation cannot drift.
3. `translateStaticElement()` writes `textContent` only for elements with no
   children. Anything holding `<b>`, `<code>` or `<a>` gets marked leaf by
   leaf.
4. `I18N_ORIGINALS` is a `WeakMap` over the original English, so translating
   twice cannot treat a translation as the source.
5. `zh-Hant` falls back to `en`, not to Simplified.
6. `i18n.js` declares top-level `const`s that share the global lexical scope
   with `app.js`, so `app.js` must not redeclare `I18N_MESSAGES` or the other
   names.
7. Registries (`PREFS`, `LOOKS`, `BP_TASKS`) must not call `t()` while they
   initialise. Resolve the text when rendering.
8. Numbers, dates and relative times are formatted with the app locale
   explicitly. SVG coordinates, CSS values, JSON and serialised timestamps are
   never locale-formatted.
9. No `data-i18n-html`. The table holds plain text only, and the existing
   `escapeHtml()` paths stay as they are.
10. A language change reloads in phase 1. Partial re-rendering would leave
    dialogs and async callbacks holding the old strings.
11. `MindSpark` the brand and `manifest.webmanifest` stay English for now.
12. No U+2014 em dash anywhere (AGENTS.md rule 2, checked by CI).

## 5. Verification done at handover

| Check | Command | Result |
|---|---|---|
| full suite | `npm test` | 2157 pass, 0 fail (2153 pass and 2 fail before the two assertions were relaxed) |
| syntax | `node --check public/i18n.js` | passes |
| static asset | `PORT=3187 node server.js`, then curl | `GET /i18n.js` 200 `text/javascript`; `GET /` 200 |
| em dash | `perl` scan for U+2014 | none in the touched files |

Not done: any browser pass. First-paint flash, layout overflow, screen
reader output, offline reload and cache upgrade are all still unverified.

## 6. Suggested order to pick this up

1. Call `applyStaticTranslations()` in `app.js` before the dynamic UI is
   built, and add `i18n.js` to `CLIENT_FILES`. The English UI must not change,
   which the existing suite already guards.
2. Add the shell entry and bump `CACHE`, so an offline load cannot miss the
   new script.
3. Write `test/i18n.test.mjs`: locale resolution, missing-key fallback,
   placeholder parity, static text plus the four attributes, the three
   formatters, `mindspark:lang` import, export and reset, script order, and
   registries staying free of browser globals.
4. Record the table and the script order in `AGENTS.md`.
5. Then decide between the bulk `app.js` migration and a thin vertical slice
   of phase 2 that fills the 73 keys already marked, which is cheaper to
   verify in a browser.

## 7. Commits on this branch

```text
2bbfa4b Add the i18n message layer and mark the static shell for translation
        public/i18n.js               | 170 ++++++++++
        public/index.html            | 131 ++++++-----
        test/a11y-and-docs.test.mjs  |   2 +-
        test/repo-target-ui.test.mjs |   2 +-
        4 files changed, 238 insertions(+), 67 deletions(-)
```

This document is the commit that follows it on the same branch. Nothing was
pushed to `origin` (prasadpatil25/MindSpark); the branch lives on `fork`
(kute/MindSpark).

`.codegraph/` in the working tree is a local codegraph index. It is not
tracked. If it should stay out permanently, add `.codegraph/` to the
repository `.gitignore`; it was left alone here.
