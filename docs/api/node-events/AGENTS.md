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
- The lead is one or two sentences under the H1: first what a handler uses the
  event for, then when Cypress fires it. Mode-by-mode detail belongs in
  `## Notes`.

## Event page skeleton

| Section            | Contents                                                                                                                                                                                                    |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `## Syntax`        | `<WarningSetupNodeEvents />`, then the `on()` signature in one `ts` block inside `:::cypress-config-plugin-example`                                                                                         |
| `### Arguments`    | one `<Icon name="angle-right" /> **name _(Object)_**` entry per handler argument, with an alphabetized property table or partial                                                                            |
| `### Return value` | whether Cypress awaits a returned promise, and whether it uses or ignores the value. Takes the place of `<HeaderYields />`                                                                                  |
| `## Examples`      | `###` headings that name a task, each with one `:::cypress-config-plugin-example`: an imports block if needed, then the handler                                                                             |
| `## Notes`         | `###` sections for when the event fires (for a run or spec event, `cypress run` with `--workers`, parallel, `--shard`, and no specs, then `cypress open`), more than one handler, and a handler that throws |
| `## History`       | version table, newest first, from the release that added the event                                                                                                                                          |
| `## See also`      | the sibling events, then related guides                                                                                                                                                                     |

- Document each argument's shape in a property table from the published type
  in `cli/types/`, confirmed in a real run. Never as a commented-out object
  inside an example: those drift to stale versions and invented hosts, and
  nothing checks them.
- Keep the `experimentalInteractiveRunEvents` requirement in the `cypress open`
  note, not in an admonition above the signature, and link it as
  `/app/references/experiments#Configuration`.
- Name the event in every `## Notes` heading, in backticks
  (``### When `after:run` fires in cypress open``), so the heading stands on
  its own. The backticks keep the whole name in the anchor
  (`#When-afterrun-fires-in-cypress-open`); a bare `after:run` drops `:run`.
- Every example typechecks against `Cypress.PluginEvents` in strict mode.
  Narrow a union argument the way the type requires, such as
  `'runs' in results` for `after:run`.

## Source for event behavior

`npm run api:source` leaves out `packages/server/` and `packages/errors/`. Add
them with
`git -C .cypress-source sparse-checkout add 'packages/server/lib/**' 'packages/errors/src/**'`,
or read them on GitHub at the same tag. A sync that moves to a new ref, or
re-fetches a branch such as `develop`, resets the sparse paths, so run the
`add` again after one.

- `packages/server/lib/modes/run.ts`: when each run event fires in
  `cypress run`, with or without `--workers`
- `packages/server/lib/modes/pass-with-no-tests.ts`: a run with no specs, such
  as an empty shard, which fires no run events
- `packages/server/lib/project-base.ts`: the run events in `cypress open`
- `packages/server/lib/socket-base.ts` and `open_project.ts`: when
  `before:spec` fires, and `after:spec` in `cypress open`
- `packages/server/lib/plugins/`: `child/combine_handlers.ts` for several
  handlers, and `merge_plugin_results.ts` for the returned properties kept
- `packages/server/lib/plugins/run_events.ts` and the
  `PLUGINS_RUN_EVENT_ERROR` message in `packages/errors/src/errors.ts`: what a
  handler that throws prints
