# Repository Guide for AI Agents

Cypress Documentation: a **Docusaurus 3** (TypeScript) docs site. Content is in
`docs/**/*.mdx`. These are the always-apply rules. For examples and the full
detail behind each rule, read **[`AGENTS_REFERENCE.md`](./AGENTS_REFERENCE.md)**
(and the section links below).

## Directory guides

Some directories carry their own `AGENTS.md` (plus a `CLAUDE.md` that imports
it) for conventions that apply only inside them. Read the one for the directory
you're working in:

| Directory              | Covers                                                      |
| ---------------------- | ----------------------------------------------------------- |
| `docs/api/`            | the Cypress source behind a page, frontmatter, the skeleton |
| `docs/partials/`       | when a partial is warranted, naming, registration           |
| `docs/app/releases/`   | changelog entry format                                      |
| `src/`                 | component layout, registration, swizzled theme files        |
| `plugins/`             | the sub-package build and dependency rules                  |
| `cypress/`             | the generated page list, what the crawl specs are for       |
| `.github/workflows/`   | pinning actions, what forks copy, required checks           |
| `scripts/screenshots/` | editing the Puppeteer capture scripts                       |

Three conventions hold for every one of them:

1. **Each opens with a pointer back here.** Tools differ on whether they merge a
   nested file with its ancestors or read only the nearest one, so a nested file
   never assumes this file was loaded.
2. **They are additive, never contradictory.** A nested rule that conflicts with
   a rule in this file is a sign the rule in this file is wrong. Fix it here.
3. **Keep them short**, under about 75 lines. They are the rules that apply
   here, not a second reference manual. Treat 75 as a ceiling rather than a
   target: most directories need far less, and a guide that splits one
   convention across two files to hit a number costs the reader more than the
   lines saved. Detail belongs in `AGENTS_REFERENCE.md`; link its anchor rather
   than restating it.

Four things walk `docs/` independently, and each skips these two filenames: the
docs build (`exclude` in `docusaurus.config.js`), the LLM export (`walkDocs` in
`plugins/llm`), `npm run lint:frontmatter`, and `npm run preview:og`. Because
they match on filename, adding a nested guide to a **new** directory needs no
config change. Prettier still formats them, so `npm run lint:fix` applies as
usual — check `.prettierignore` when adding a guide outside `docs/`, since a
guide inside an ignored directory is silently skipped and a negation cannot pull
it back out.

## Commands

```bash
npm i                 # install (runs patch-package via postinstall)
npm run start         # local dev server at http://localhost:3000
npm run build         # production build into dist/ (also rebuilds plugins)
npm run lint:fix      # Prettier autofix on **/*.{md,mdx}
npm run typecheck     # tsc
npm test              # cypress e2e (needs `npm run serve`, not the dev server)
npm run test:plugins  # vitest unit tests for plugins/
npm run api:source -- blur   # locate the Cypress source a /api page documents
npm run lint:pronouns -- docs/app/ai/cypress-tap.mdx   # list sentences that open with a bare pronoun
```

Install before you lint. With no `node_modules` present, `npm run lint:fix`
still runs, but on whatever Prettier `npx` fetches rather than the pinned one,
and a different version reformats files the pinned one leaves alone. For
content-only work, `CYPRESS_INSTALL_BINARY=0 npm i` skips a 250 MB download and
is enough for every command above except `npm test`.

## Verify ladder (cheap → authoritative)

1. `npm run lint:fix` — **required before every commit** (a Husky/lint-staged
   hook and CI both enforce Prettier on `*.{md,mdx}`).
2. `npm run build` — the real safety net for content: `onBrokenLinks` and
   `onBrokenMarkdownLinks` are `throw`, so any bad link or anchor fails the build.
3. `npm run typecheck` — when you touched TypeScript in `src/` or `cypress/`, or
   a script in `scripts/screenshots/`.
4. `npm run test:plugins` — only when you touched `plugins/`.
5. `npm test` — for nav/routing or broad changes. Serve a production build
   first (`npm run build`, then `npm run serve`), which is what CI does. The dev
   server injects page titles during hydration, so the specs that assert on
   server-rendered HTML fail against it.

CI runs all of these, so a miss fails the PR rather than `main`. None of them
executes the code inside a code block, so an added or rewritten example also
needs [running it yourself](./AGENTS_REFERENCE.md#verifying-code-examples).

## Pull requests

When opening a PR, fill out **[`.github/pull_request_template.md`](./.github/pull_request_template.md)**
(GitHub loads it into the PR body automatically). It is the historical record of
the change: complete every section, explaining _why_ the change was made, not
just _what_ changed.

For a **release PR** (opened from a `releases/*` branch to document a specific
product release), use the release template instead:
**[`.github/PULL_REQUEST_TEMPLATE/release.md`](./.github/PULL_REQUEST_TEMPLATE/release.md)**.
Select it by appending `?template=release.md` to the compare URL. Name the
target release, list every included change, and make sure a new changelog entry
is one of them.

## Rules

Each rule is a hard convention. See the linked section for the how and why.

**Pages** — [details](./AGENTS_REFERENCE.md#adding-moving--removing-pages)

- A page is an `.mdx` file under `docs/<section>/`; sidebars are autogenerated, so
  never hand-edit `sidebars.js` to add one.
- Include the standard frontmatter (`title`, `description`, `sidebar_label`,
  `slug`). `title` and `description` are the page's `<title>` and meta
  description, so make them **SEO-friendly**: lead with the key term and
  summarize the page accurately. Match the section's house style and mirror a
  sibling file when unsure. Never append `| Cypress Documentation` to a `title`:
  a per-section suffix is appended at build time from `src/sectionTitles.js`,
  and `cypress/e2e/page_titles.cy.ts` asserts it. Never add a `keywords` field to
  frontmatter —
  Docusaurus only emits it as a `<meta name="keywords">` tag that modern search
  engines ignore and that the site's own search doesn't index, so it adds noise
  with no benefit.
- Order with `sidebar_position` and `_category_.json`, not `sidebars.js`. Without
  a `sidebar_position`, pages sort alphabetically; if sibling files don't define
  one, match them and skip it rather than introducing positions.
- Moving/renaming/deleting a page **requires** a `301` in `static/_redirects`,
  plus updating in-repo links to it.

**Authoring** — [components](./AGENTS_REFERENCE.md#mdx-components),
[partials](./AGENTS_REFERENCE.md#partials),
[naming](./AGENTS_REFERENCE.md#product-heading--naming),
[code blocks](./AGENTS_REFERENCE.md#code-blocks),
[AI prompts vs code blocks](./AGENTS_REFERENCE.md#ai-prompts-copyprompt-vs-a-code-block),
[alt text](./AGENTS_REFERENCE.md#accessible-image-alt-text),
[diagram contrast](./AGENTS_REFERENCE.md#diagram-color-contrast),
[screenshots](./scripts/screenshots/README.md)

- Use the MDX components, not raw HTML: `<DocsImage>` / `<DocsVideo>` / `<Icon>`.
  Always give images meaningful `alt` (describe purpose, not "screenshot of…").
- Capture Cypress App screenshots from a real run of the page's own snippet, never
  a mock-up: follow the [capture procedure](./scripts/screenshots/README.md).
- Check every diagram you add or change against WCAG 2.2 AA color contrast before
  committing it: 4.5:1 for text and 3:1 for lines and shapes the reader needs.
  Measure each color pair against what it sits on, and report the ratios.
- Start every product page with `<ProductHeading product="…" />`. Use canonical
  names: Cypress App, Cypress Cloud, Cypress Accessibility, UI Coverage.
- Reuse `docs/partials/_*.mdx` instead of repeating content, but only create a
  partial for content rendered in **more than one location**. If it's used in a
  single page, inline it there instead.
- End related pages with a `## See also` section (sentence-case H2, as the page's
  last section): a short bulleted list of doc-to-doc links to closely related
  pages, command names in backticks, with an optional `- short description` after
  a link. It's standard on API reference pages; add it to guides and other pages
  only when there are genuinely related pages worth surfacing. Don't pad it with
  tangential links or repeat links already prominent in the page body.
- Alphabetize the rows of options tables and other reference tables by their
  first column, `log` included. Keep a different order only when the order
  itself carries meaning the reader needs, such as a `## History` table (newest
  first), sequential steps, a scale from least to most severe, or a permissions
  table ordered from the permissions every role has to those only the most
  senior role has.
- Tag every code block with a language; add `title="file.ext"` for file snippets.
  When an example pairs test code with the app code it runs against (markup,
  source, a fixture), title every block in the pair with its filename, such as
  `index.html` and `spec.cy.js`, so the reader tells them apart at a glance.
- For a copyable, reusable AI prompt (or an agent skill/rule), use `<CopyPrompt>`,
  not a code block; keep example-specific prompts, code, commands, and diagrams in
  code blocks. Prompts are expanded by default; add `defaultCollapsed` past 350
  characters, and never wrap the prompt in quotes. Write `subtext` as the outcome
  the reader gets, not a restatement that the card copies a prompt for an AI
  assistant.

**Code comments** — [details](./AGENTS_REFERENCE.md#code-comments)

- In the site's own code (`src/`, `plugins/`, `scripts/`, `cypress/`, config
  files), prefer no comment when the code is self-explanatory. When one is
  needed, explain the _why_ the code can't say, once, about the code as it is
  now: no change history, no "matches the old tool", and no benchmark numbers.

**Code examples** — [details](./AGENTS_REFERENCE.md#verifying-code-examples),
[domains](./AGENTS_REFERENCE.md#domains-in-code-examples),
[preferences](./AGENTS_REFERENCE.md#code-example-preferences)

- Write test code the way a user drives the app. These preferences cover test
  code only: specs, custom commands, support files, and config. They never
  apply to app code in an example, such as the markup or source a test runs
  against. Each one also gives way when the example exists to show the thing it
  steers away from, such as the `.trigger()` page explaining the default
  `Event`:
  - Drive the application under test through its UI or its API (`cy.request()`,
    `cy.intercept()`) where you can.
  - When a test does reach app code on `window`, such as a store or a function
    the app exposes, chain to it with `.its()` and `.invoke()`
    (`cy.window().its('store').invoke('getState')`). Don't call it directly on
    `win` inside a `.then()` callback.
  - Don't depend on `window.Cypress` in the test.
  - Read the DOM with `.invoke()` and `.its()`, not with element callbacks.
    jQuery methods work through `.invoke()`: `.invoke('outerWidth')`,
    `.invoke('prop', 'scrollHeight')`.
  - Prefer Cypress actions such as `.click()` and `.type()` to hand-built
    events. When `.trigger()` has to pass event properties, pass the matching
    `eventConstructor` (such as `'MouseEvent'`), since the default plain `Event`
    attaches them as-is to an event that is the wrong type.
  - Don't wait a fixed time with `cy.wait(ms)`. Wait for what the test needs:
    an assertion on the UI, which retries, or `cy.wait('@alias')` on a request
    from `cy.intercept()`. The one exception is a short pause between polls of
    an endpoint that has nothing else to wait on, such as a job status.
  - Keep passwords out of examples unless signing in is what the example is
    about. Fill a form with other data, such as a name or an address. When an
    example does type a password, read it with `cy.env()` and type it with
    `{ log: false }`, so the value appears in neither the spec nor the
    Command Log. Don't assert on the password's value either, since the
    assertion logs it. Never write a password as a literal string.

- Every host an example runs against is `cypress.io` or a subdomain, as if
  Cypress only runs code it controls. When it should run as written, use a
  [real Cypress site](./AGENTS_REFERENCE.md#real-cypress-sites-for-examples-that-run-as-written):
  `example.cypress.io` for typing, clicking, and checking text, or
  `www.cypress.io`, `docs.cypress.io`, `learn.cypress.io`,
  `www.cypress.io/blog`, or `cloud.cypress.io` to demonstrate a concept (where
  the page landed, that an element exists) rather than check text that can
  change.
  Otherwise use a stand-in such as `app.cypress.io` or `auth.cypress.io`. Never
  `example.com`, a third-party site, or an invented domain. `localhost` is fine
  for the reader's own server.

  ```js
  cy.visit('https://app.cypress.io') // ✅ not https://www.example.com
  cy.origin('https://auth.cypress.io', () => {}) // ✅ not https://login.acme.com
  ```

- Run every code example you add or rewrite before committing it: typecheck and
  run it in the throwaway `.example-check/` harness, pasted in verbatim, with an
  assertion for each claim the prose makes. `npm run build` never executes the
  code inside a block, so this is the only check it gets.
- Report every result in the thread, passes included. For each failure, give the
  error as Cypress printed it, the cause, and a fix with a worked code example
  you ran and watched pass. Never commit an example that failed.
- An example you can't run locally (a record key, a Cloud or third-party
  service) gets reported as not run, with the reason. Being short is not a
  reason.
- In Claude Code, the first `git commit` after examples change stops once with
  a reminder listing them. Run them and report (or say why one doesn't need a
  run), then commit again. The judgment is yours. A new or mostly rewritten page
  stops it the same way for a [style review](./AGENTS_REFERENCE.md#reviewing-a-new-or-rewritten-page).

**API reference** — [details](./AGENTS_REFERENCE.md#api-source-of-truth)

- The behavior an `/api` page describes is implemented in `cypress-io/cypress`,
  not here. Before writing or changing a behavior claim, read that source:
  `npm run api:source -- <command>` syncs a pinned, sparse checkout of it into
  `.cypress-source/` and resolves the command to its implementation, published
  types, error messages, and driver specs.
- Every page that documents one API shows its published TypeScript declaration
  in a `### Signature` block after the `javascript` syntax block, copied from
  the source, never written by hand
  ([details](./AGENTS_REFERENCE.md#signature-blocks)).
- Where the source contradicts the page, flag the conflict rather than rewriting
  the page to match. The fix may belong in `cypress-io/cypress`.

**Writing style** — [details](./AGENTS_REFERENCE.md#writing-style)

- **Lead a guide with the value of the feature**, what it does for the reader,
  before getting into configuration or steps. How you do that is up to the page.
- **Write headings that stand on their own**, since search engines and answer
  engines surface them without the page around them. "Cypress Cloud MCP
  workflows to try", not "Workflows to try". Add the context that makes the
  heading this page's, keep it to roughly 40 to 60 characters, and use sentence
  case. Name a task with an imperative verb ("Load global styles in component
  tests", not "Loading…" or "How to load…"); headings that name a thing stay
  nouns. The fixed API page skeleton, function-name headings on
  [namespace API pages](./AGENTS_REFERENCE.md#namespace-api-pages), and
  `## See also` are exempt.
- Address the reader as **you**. Reserve "we" for Cypress speaking as a team
  ("we recommend"), never as a stand-in for the reader.
- **Present tense, active voice.** "Cypress retries the assertion", not "Cypress
  will retry the assertion" or "the assertion is retried".
- **Keep body text current.** Describe how the product works today, without
  naming the Cypress release that added or changed it ("supports Escape", not
  "supports Escape in Cypress 15.3.0 and later"). Version history goes in the
  page's `## History` table and the changelog. Deprecation, removal, and
  migration notes are the exception, since the reader needs the version to
  upgrade.
- **Say what something does**, not what it lets the reader do. "`cy.session()`
  caches and restores session state", not "allows you to cache…". The same
  goes for "lets you", "enables you to", "allows users to", "gives you the
  ability to", "provides you with", and "makes it possible to".
- **Describe what Cypress does, not what it can't do.** "`.selectFile()`
  attaches files directly to the page", not "Cypress can't control the file
  picker, so `.selectFile()` attaches files directly." Name a limit only when
  the reader needs it to act: an error they will hit, a deprecation or removal,
  an unsupported browser or platform, or a troubleshooting or known-limitations
  section ([details](./AGENTS_REFERENCE.md#person-and-tense)).
- **Name the subject in every sentence.** Repeat the noun instead of pointing
  back to an earlier sentence with "it", "this", or "they" ("The agent runs
  your specs", not "It runs your specs"), so each sentence stands on its own.
  A pronoun for a noun in the same sentence is fine. To list the candidates,
  run `npm run lint:pronouns -- <file>`.
- Plain words over formal ones: not `leverage`, `utilize`, or `in order to`.
- Cut filler. `please`, `note that`, and hedges that carry no information.
- Call Cypress and well-written tests **flake-resistant**, never `flake-free`,
  `flakeless`, or `zero flake`. No tool rules out flake, so a promise that it
  never happens reads as marketing and breaks the first time a reader sees one.
  A measured result stays literal, such as a Run Check that allows zero flaky
  tests ([details](./AGENTS_REFERENCE.md#word-choice)).
- Don't use minimizing words like "simply", "just", "easy", or "obviously" in
  instructions. They undermine a reader who is struggling and add nothing; state
  the step plainly instead. Don't tell the reader a feature is easy or fast,
  either. Show it with a short example and let them draw the conclusion. The
  rule is the minimizing sense, not the letters: "not just", "just as", and
  `just-in-time` are other words doing other work.
- Go easy on em dashes. Overused, they read as AI-generated, so prefer a comma,
  period, colon, or parentheses and rework the sentence rather than reaching for
  a dash. Keep one where it is clearly the best fit, rarely more than one per
  paragraph.
- **Link text names its destination.** Never `[here]`, `[this link]`, or
  `[learn more]`.
- Oxford comma. US English, except that every `cancel` form doubles the `l`:
  **cancellation**, **cancelled**, **cancelling**. Leave a single `l` only where
  it is a literal you are quoting, such as an API value or UI string.
- Write "accessibility", not "a11y", in prose. Keep `a11y` where it is part of an
  actual name, such as the `data-a11y-ignore` attribute, the `checkA11y()`
  command, or an identifier like a `groupId` or an image filename.
- Bullets take no terminal punctuation when they are fragments and a period when
  they are full sentences. Don't mix the two within one list.
- Use **bold** only for real UI controls the reader acts on in a walkthrough
  (actual buttons, links, tabs, and flows in Cypress Cloud or the Cypress App,
  e.g. the **App Quality** tab). Put hypothetical UI labels from illustrative
  examples in `"quotes"` instead (e.g. an `"Add to cart"` button in a sample),
  so invented examples stay distinct from the real UI a tutorial navigates.
- Describe configuration by what it does and accepts. Don't call out fields or
  features a property lacks (e.g. "there is no `comment` field") unless the
  absence is a documented point of confusion.
- Frame behavior explanations positively and reader-first. Avoid phrasings that
  sound like caveats about the product's design, such as "consequences of this
  design"; prefer neutral lead-ins like "Keep these behaviors in mind".

**Directives & tabs** — [tabs](./AGENTS_REFERENCE.md#tabs),
[config](./AGENTS_REFERENCE.md#cypress-config-examples),
[e2e/ct](./AGENTS_REFERENCE.md#e2e-vs-component-examples)

- Cypress config snippets → `:::cypress-config-example` (or
  `:::cypress-config-plugin-example`). Never hand-write `defineConfig` + tabs.
- TS/JS examples → one `ts` block tagged `copyTsToJs`; never maintain a JS copy.
- E2E-vs-component snippets → `:::visit-mount-example`.
- Package-manager commands → `<PackageManagerTabs>` (with `install`, `run`, or
  `exec`) or `<CypressCommandTabs>` for `cypress` subcommands. Never hand-write
  npm/Yarn/pnpm/Bun tab sets.
- Tabs sync via a shared `groupId`. Fixed orders: package managers
  **npm → Yarn → pnpm → Bun**; frameworks **React → Angular → Vue → Svelte**; JS
  before TS.
- A `<TabItem>` holds code blocks, code components, and admonitions, never
  plain paragraphs or lists: the site styles tab panels as a dark code surface,
  so plain prose inside one is unreadable in light mode and code blocks nested
  in a list run flush to the edge. When the same kind of instructions repeats
  for different tools or variations (an agent sandbox, a CI provider, an AI
  client) and each needs its own prose or steps, put each variation in an
  `<AccordionBlock>` instead ([details](./AGENTS_REFERENCE.md#keep-prose-out-of-tabs)).
- Never nest one tab group inside another. Inside framework or other tabs, show
  only the JavaScript version in a plain `js` block, never a `copyTsToJs` block,
  which renders its own tabs.

**Admonitions** — [details](./AGENTS_REFERENCE.md#admonition-blocks)

- `:::info` (default), `:::tip`, `:::note`, `:::caution` (prefer over
  `:::warning`), `:::danger`. Keep them short and infrequent. Never add a
  custom title (`:::tip Do this`); site CSS hides every admonition heading. When
  a visible heading is warranted, put a bold lead line in the body, then a blank
  line, then the rest.

**Linking** — [details](./AGENTS_REFERENCE.md#linking)

- Doc-to-doc: absolute site path, no `.mdx` extension (`/api/commands/origin`).
- Heading anchors **preserve case** and hyphenate spaces
  (`## Disabling Web Security` → `#Disabling-Web-Security`); avoid custom
  `{#id}` anchors.
- Links to `www.cypress.io` / `on.cypress.io` / `learn.cypress.io` need UTM
  params (`utm_source=docs.cypress.io` + a placement `utm_medium`). Do not add
  them to internal links or `cloud.cypress.io`.

**GitHub Actions workflows** — [details](./.github/workflows/AGENTS.md)

- Read that guide before adding or editing a workflow. Every file in
  `.github/workflows/` is copied into each fork and runs there with reduced
  permissions, so an unguarded job that pushes commits, opens pull requests, or
  reads secrets fails in somebody else's repository.

**Dependencies and `patches/`** — [details](./CONTRIBUTING.md#update-patches-after-a-dependency-change)

- Whenever you change `package.json` or `package-lock.json`, follow the
  CONTRIBUTING.md steps before committing: run `npm ci`, regenerate any patch whose filename
  version no longer matches the installed version, delete the old patch file,
  and confirm a clean `patch-package` run.
- If a patch fails to apply to the new version, stop and report it. Don't drop
  the patch or downgrade the package to make the install pass.
