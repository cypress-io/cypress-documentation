# Agent rules: Node event pages

The root [`AGENTS.md`](../../../AGENTS.md) and
[`docs/api/AGENTS.md`](../AGENTS.md) still apply; this file adds the shape for
the pages in `docs/api/node-events/`. Mirror
[`after-run-api.mdx`](./after-run-api.mdx), the reference page for this shape.

## Which pages take the shape

- **Event pages**, one per `on()` event: `before:run`, `after:run`,
  `before:spec`, `after:spec`, `before:browser:launch`, and `after:screenshot`.
  Each follows the skeleton below.
- **Guide-style pages**: `overview`, `configuration-api`, and
  `preprocessors-api`. Each covers more than one event or a whole contract, so
  each keeps the `/api` skeleton only where it fits.

## Event page frontmatter and lead

- `title`: `'after:run event'`. `sidebar_label`: `'after:run'`. No `slug`,
  since no sibling carries one.
- `description`: one sentence on when the event fires and what the handler
  receives.
- The H1 is the event name a reader passes to `on()`: `# after:run`.
- The lead is one or two sentences under the H1: when the event fires, and
  what a handler uses it for. Mode-by-mode detail belongs in `## Notes`.

## Event page skeleton

| Section            | Contents                                                                                                                         |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| `## Syntax`        | `<WarningSetupNodeEvents />`, then the `on()` signature in one `ts` block inside `:::cypress-config-plugin-example`              |
| `### Arguments`    | one `<Icon name="angle-right" /> **name _(Object)_**` entry per handler argument, with an alphabetized property table or partial |
| `### Return value` | whether Cypress awaits a returned promise, and whether it uses or ignores the value. Takes the place of `<HeaderYields />`       |
| `## Examples`      | `###` headings that name a task, each with one runnable `ts` block                                                               |
| `## Notes`         | `###` sections for `cypress run`, `cypress open`, `--parallel` and `--workers`, more than one handler, and a handler that throws |
| `## History`       | version table, newest first, from the release that added the event                                                               |
| `## See also`      | the sibling events, then related guides                                                                                          |

- Document each argument's shape in a property table from the published type
  in `cli/types/`, confirmed in a real run. Never as a commented-out object
  inside an example: those drift to stale versions and invented hosts, and
  nothing checks them.
- Keep the `experimentalInteractiveRunEvents` requirement in the `cypress open`
  note, not in an admonition above the signature, and link it as
  `/app/references/experiments#Configuration`.
- Name the event in every `## Notes` heading (`### When after:run fires in
cypress open`), so the heading stands on its own.
- Every example typechecks against `Cypress.PluginEvents` in strict mode.
  Narrow a union argument the way the type requires, such as
  `'runs' in results` for `after:run`.

## Source for event behavior

`npm run api:source` leaves out `packages/server/`. Add what you need with
`git -C .cypress-source sparse-checkout add 'packages/server/lib/**'`, or
read it on GitHub at the same tag:

- `packages/server/lib/modes/run.ts`: when each run event fires in
  `cypress run`, with or without `--workers`
- `packages/server/lib/project-base.ts`: `after:run` in `cypress open`
- `packages/server/lib/plugins/child/combine_handlers.ts`: what happens when
  an event is registered more than once
- `packages/server/lib/plugins/run_events.ts` and the
  `PLUGINS_RUN_EVENT_ERROR` message in `packages/errors/src/errors.ts`: what a
  handler that throws prints
