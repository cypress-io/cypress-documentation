# Contributing to Cypress Documentation

Thanks for taking the time to contribute! :smile:

## Table of Contents

- [Contributing to Cypress Documentation](#contributing-to-cypress-documentation)
  - [Table of Contents](#table-of-contents)
  - [Writing Documentation](#writing-documentation)
    - [VSCode MDX Extension](#vscode-mdx-extension)
      - [Images](#images)
      - [Videos](#videos)
      - [Icons](#icons)
    - [Partials](#partials)
    - [Adding Plugins](#adding-plugins)
    - [Adding Pages](#adding-pages)
    - [Patches](#patches)
      - [@docusaurus/mdx-loader patch](#docusaurusmdx-loader-patch)
  - [Committing Code](#committing-code)
    - [Running the End-to-End Tests](#running-the-end-to-end-tests)
    - [Pull Requests](#pull-requests)
    - [Contributor License Agreement](#contributor-license-agreement)
  - [Deployment](#deployment)

## Writing Documentation

The documentation uses [Docusaurus](https://docusaurus.io) to generate a static
website. Refer to the [Docusaurus](https://docusaurus.io/docs) documentation for
specifics about the framework.

**Fork this repository**

Using GitHub, [create a copy](https://guides.github.com/activities/forking/) (a
fork) of this repository under your personal account.

**Clone your forked repository**

```shell
git clone https://github.com/<your username>/cypress-documentation.git
cd cypress-documentation
```

### VSCode MDX Extension

If you are using VS Code, download the
[MDX extension](https://marketplace.visualstudio.com/items?itemName=unifiedjs.vscode-mdx)
to get full editor support for MDX files.

#### Images

If you are starting a new page and want to add images, add a new folder to
[`static/img`](/static/img). For example when adding a new "Code Coverage" page
to `app/tooling`, I have created new folder `assets/img/app/tooling` and
copied an image there called `coverage-object.png`. Within the markdown, I can
include the image using the
[`<DocsImage />` component](/src/components/docs-image).

```jsx
<DocsImage
  src="/img/app/tooling/coverage-object.png"
  alt="code coverage object"
/>
```

You should always include the `alt` and `title` attributes to ensure the image is accessible and to give the user more information about the image.

#### Videos

You can embed videos within the markdown with the
[`<DocsVideo />`](src/components/docs-video) component. Currently, it supports
local files, YouTube, and Vimeo embeds. Set the `src` prop to a relative path
for a local video file or the embed link for YouTube or Vimeo videos. You should
also set a `title` prop describing the video for accessibility reasons.

```jsx
<DocsVideo
  src="https://www.youtube.com/embed/dQw4w9WgXcQ"
  title="Cypress Tips and Tricks"
/>
```

#### Icons

[Font Awesome](https://fontawesome.com/) icons can be used within markdown by
using the [`<Icon />`](src/components/icon) component. Set the `name` prop to
the name of the Font Awesome icon you want to use. Make sure that the icon
appears in the list of imported icons within the
[MDXComponents.js](src/theme/MDXComponents.js) file under the `fontawesome` key.

```jsx
<Icon name="question-circle" />
```

### Partials

Partials are snippets of reusable markdown that can be inserted into other
markdown files. You may want to use a partial when you are writing the same
content across multiple markdown files.

You can learn about how to import markdown & partials
[here](https://docusaurus.io/docs/markdown-features/react#importing-markdown).

### Adding Plugins

To add a plugin, submit a [pull request](#Pull-Requests) with the corresponding
data added to the [`plugins.json`](/src/data/plugins.json) file.
Your plugin entry should have a name, description, link to the plugin's code (for example to a repository on GitHub),
as well as any keywords.

Each entry supports the following fields:

| Field         | Required | Description                                                                                                                |
| ------------- | -------- | -------------------------------------------------------------------------------------------------------------------------- |
| `name`        | yes      | Display name. If the plugin is published to npm, this is usually the package name.                                         |
| `description` | yes      | Short summary of what the plugin does. Basic HTML is allowed.                                                              |
| `link`        | yes      | URL to the plugin's source or documentation.                                                                               |
| `keywords`    | no       | Array of tags used for search and filtering.                                                                               |
| `badge`       | no       | One of `official`, `vendor`, or `community` (defaults to `community`).                                                     |
| `vendor`      | no       | With the `vendor` badge, the company that builds the plugin, shown as `Built by <vendor>` on its card.                     |
| `author`      | no       | With the `community` badge, the name shown after "Community ·". Set it only when the default below isn't a readable name.  |
| `npm`         | no       | The npm package name. Set this only when it differs from `name` (for example an official monorepo package or scoped name). |

Signals shown on each card — latest version, last published date, and Cypress
compatibility — are generated automatically into
[`plugins-generated.json`](/src/data/plugins-generated.json) by
`npm run enrich:plugins`. You do not need to edit that file by hand; it is
refreshed from the npm registry. Setting an accurate `npm` field is what lets
the script find these signals for your plugin.

A community plugin's card credits the owner of the repository its `link` points
to, or its npm scope when the link isn't a repository. Keep the `link` on the
repository's current home. When a plugin's npm package names a different
repository owner than its `link`, `npm run enrich:plugins` records the new home
as `repoMovedTo` in the generated file, so a moved repository shows up in the
nightly refresh pull request.

We want to showcase plugins that work and have a good developer experience. This
means that a good plugin generally has:

1. Purpose of plugin articulated up front
1. Installation guide
1. Options and API are documented
1. Easy to follow documentation. Users should not have to read the source code
   to get things working.

Each plugin submitted to the plugins list should have the following:

1. Integration tests with Cypress
   - Demonstrates the plugin working
   - Acts as real-world example usage

1. CI pipeline
1. Compatibility with at least the latest major version of Cypress
1. Populated [package-json](https://docs.npmjs.com/cli/v11/configuring-npm/package-json) fields
   - [homepage](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#homepage)
   - [repository](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#repository) for the command [npm repo](https://docs.npmjs.com/cli/v11/commands/npm-repo)
   - [bugs](https://docs.npmjs.com/cli/v11/configuring-npm/package-json#bugs) for the command [npm bugs](https://docs.npmjs.com/cli/v11/commands/npm-bugs)

Each category sets a `stage`, one of the `id`s in the `stages` list at the top
of `plugins.json` (Set up, Write, Run, Check, and Report & ship). The page shows
categories stage by stage, alphabetically within each stage, with the stage name
above the category title. A category with a long `name` can set a `shortName`
for the category dropdown. A category's anchor comes from its `name`, so when you
rename a category or merge one into another, list the old anchor in the
surviving category's `aliases` (for example `"aliases": ["email"]`) so existing
links still land on it.

By default, plugins are sorted within each category by badge tier and then by
most recently published first, so the entry order in `plugins.json` does not
matter. Readers can also sort by most recently updated or by name. The badge
tiers, in order:

- official (Cypress owned)
- vendor and community, sorted together (owned by the company behind the
  product the plugin connects to, or by independent authors)
- deprecated (npm registry missing, source repo archived or incompatible with v10+)

The `deprecated` state is applied automatically by `npm run enrich:plugins` when
a package is unpublished from npm, its npm entry is marked deprecated, or its
source repository is archived. Deprecated plugins are flagged in the UI and are
candidates for removal.

### Adding Pages

To add a page, such as a new guide or API documentation check out how to do so
[here](https://docusaurus.io/docs/create-doc).

### Patches

From time to time, we find we need to patch a library using
[patch-package](https://www.npmjs.com/package/patch-package) for various
reasons. Each of the patches should be explained below for future understanding.

The patches live in `patches/` and are applied by the `postinstall` script. Each
file is named `<package>+<version>.patch` (a scope's `/` becomes `+`), for
example `@docusaurus+core+3.10.2.patch`.

#### Update patches after a dependency change

The version in a patch filename must match the version `package-lock.json`
installs. A patch for an older version still applies, but every install, local
and in CI, prints `patch-package detected a patch file version mismatch`.

Whenever you change `package.json` or `package-lock.json` (an install, an
upgrade, `npm audit fix`, a regenerated lockfile), check the patches before you
commit:

1. Run `npm ci` and read the `patch-package` output. Each patch should show `✔`
   and the run should end with no warnings. `npm ci` installs exactly what the
   lockfile lists, without rewriting it, the same way CI does.
2. For each version mismatch, regenerate the patch from the patched
   `node_modules`:

   ```bash
   npx patch-package @docusaurus/core
   ```

   This creates a file for the new version but leaves the old one in place.
   Delete `<package>+<old-version>.patch`, or the mismatch warning keeps
   printing.

3. Run `npm ci` again and confirm a clean `patch-package` run.
4. Commit the renamed patches in the same commit as the lockfile change.

If a patch fails to apply to the new version, the patched code has changed
upstream. Update the patch by hand against the new version, or ask in the pull
request. Don't drop the patch or pin the package back to get the install to
pass, since both patches change behavior across the whole site.

#### @docusaurus/core patch

When a page loads with a hash in the URL, or the hash changes on the same page,
the browser or Docusaurus scrolls to the matching heading once. Content that
renders after that, such as images and tabs, can push the heading out of view.
This patch checks again after 250 ms and scrolls to the heading if it is not in
the viewport.

#### @docusaurus/mdx-loader patch

Docusaurus lower cases header anchor ids, and to maintain consistency with past
docs implementations, we need to preserve the casing of our header ids. This
patch passes in the `maintainCase` option as true to the github slugger to
achieve this.

We also opened an [issue](https://github.com/facebook/docusaurus/issues/7946) to
add this as a feature to Docusaurus, so if this gets implemented this patch can
go away.

## Committing Code

### Running the End-to-End Tests

The end-to-end tests crawl a production build of the site. Run `npm run build`
and then `npm run serve`, and in a second terminal run `npm test`.

The tests run in [Chrome for Testing](https://developer.chrome.com/blog/chrome-for-testing),
which stays on one version so every run is reproducible. If `npm test` stops
with "invalid browser name", Chrome for Testing isn't installed yet. You have
two ways forward:

- Install it with `npx @puppeteer/browsers install chrome@stable`, then put the
  binary where Cypress finds it. On Linux, that means `chrome` on your `PATH`.
- Run the tests in another Chromium-based browser by passing its path:
  `npx cypress run --browser /path/to/chrome`. CI still runs Chrome for
  Testing, so a pass here is a good sign rather than the final word.

### Pull Requests

You should push your local changes to your forked GitHub repository and then
open a pull request (PR) from your repo to the
`cypress-io/cypress-documentation` repo.

- The PR should be from your repository to the appropriate branch in the
  `cypress-io/cypress-documentation` repository.
  - For documentation changes that are not tied to a feature release, open a PRs
    against the `main` branch.
  - For documentation additions for unreleased features, open a PR against the
    corresponding `X.Y.Z-release` branch. Once the release is performed, this
    branch will be merged into `main` by the releaser.
- When opening a PR for a specific issue already open, please use the
  `closes #issueNumber` syntax in the pull request description&mdash;for
  example, `closes #138`&mdash;so that the issue will be
  [automatically closed](https://help.github.com/articles/closing-issues-using-keywords/)
  when the PR is merged.
- Please check the "Allow edits from maintainers" checkbox when submitting your
  PR. This will make it easier for the maintainers to make minor adjustments, to
  help with tests or any other changes we may need.
  ![Allow edits from maintainers checkbox](https://user-images.githubusercontent.com/1271181/31393427-b3105d44-ada9-11e7-80f2-0dac51e3919e.png)
- A PR opened from a branch in this repository gets a preview of the built
  site, hosted on Cloudflare and updated on every push. Open it from the
  **Details** link on the PR's `cloudflare/preview` status check, or visit
  `https://pr-<number>-cypress-documentation.cypress-io.workers.dev`, where
  `<number>` is the PR number.
- A PR opened from a fork doesn't get a preview, because building one needs
  credentials that GitHub doesn't share with forks. To check your changes, run
  `npm run build` and then `npm run serve`, and open
  [http://localhost:3000](http://localhost:3000).

### Contributor License Agreement

We use a [`cla-assistant.io`](https://cla-assistant.io/) web hook to make sure
every contributor assigns the rights of their contribution to Cypress.io.

After making a [pull request](#pull-requests), the CLA assistant will add a
review comment. Click on the link and accept the CLA. That's it!

## Deployment

We will try to review and merge pull requests as fast as possible. After
merging, the changes will be made available on the official
[https://docs.cypress.io](https://docs.cypress.io) website.
