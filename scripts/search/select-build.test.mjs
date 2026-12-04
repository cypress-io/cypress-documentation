import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, describe, expect, test } from 'vitest'

const SCRIPT = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'select-build.sh'
)
const REPO = 'cypress-io/cypress-documentation'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'select-build-'))
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }))

// Answers `gh api <path> --jq <filter>` from a map of path to JSON response,
// applying the script's real jq filter, and fails like gh on an unknown path.
fs.writeFileSync(
  path.join(tmp, 'gh'),
  `#!/usr/bin/env bash
set -euo pipefail
if [ "$2" = "\${FAIL_ONCE:-}" ] && [ ! -e "$FIXTURES.failed" ]; then
  touch "$FIXTURES.failed"
  echo "gh: HTTP 502" >&2
  exit 1
fi
response=$(jq -ce --arg p "$2" '.[$p]' "$FIXTURES") || { echo "gh: HTTP 404 $2" >&2; exit 1; }
echo "$response" | jq -r "$4"
`,
  { mode: 0o755 }
)

const commitsPath = `repos/${REPO}/commits?sha=main&per_page=30`
const runsPath = (sha) =>
  `repos/${REPO}/actions/runs?head_sha=${sha}&event=push&per_page=20`
const jobsPath = (id) => `repos/${REPO}/actions/runs/${id}/jobs?per_page=100`
const artifactsPath = (id) => `repos/${REPO}/actions/runs/${id}/artifacts`

/**
 * Fixtures for main's commits, newest first. Each commit can have a CI run
 * with a Build conclusion and a dist artifact.
 */
const fixtures = (commits) => {
  const map = { [commitsPath]: commits.map(({ sha }) => ({ sha })) }
  commits.forEach(({ sha, build, artifact = true, run = true }, i) => {
    const id = 100 + i
    map[runsPath(sha)] = {
      workflow_runs: run
        ? [
            { id: 999, path: '.github/workflows/other.yml' },
            { id, path: '.github/workflows/ci.yml' },
          ]
        : [],
    }
    map[jobsPath(id)] = {
      jobs: [
        { name: 'Lint JS/CSS/Markdown', conclusion: 'success' },
        { name: 'Build', conclusion: build },
      ],
    }
    map[artifactsPath(id)] = {
      artifacts: [{ name: 'dist', expired: !artifact }],
    }
  })
  return map
}

const run = (thisSha, map, env = {}) => {
  const fixturesFile = path.join(tmp, `fixtures-${Math.random()}.json`)
  const outputFile = path.join(tmp, `output-${Math.random()}`)
  fs.writeFileSync(fixturesFile, JSON.stringify(map))
  fs.writeFileSync(outputFile, '')
  const result = spawnSync('bash', [SCRIPT], {
    encoding: 'utf8',
    env: {
      ...process.env,
      PATH: `${tmp}:${process.env.PATH}`,
      FIXTURES: fixturesFile,
      GITHUB_REPOSITORY: REPO,
      GITHUB_SHA: thisSha,
      GITHUB_OUTPUT: outputFile,
      GH_RETRY_DELAY: '0',
      ...env,
    },
  })
  const output = Object.fromEntries(
    fs
      .readFileSync(outputFile, 'utf8')
      .split('\n')
      .filter(Boolean)
      .map((line) => line.split('='))
  )
  return { status: result.status, output, log: result.stdout + result.stderr }
}

describe('select-build.sh', () => {
  test('indexes this commit when it is the head of main', () => {
    const { status, output } = run(
      'aaa',
      fixtures([{ sha: 'aaa', build: 'success' }])
    )
    expect(status).toBe(0)
    expect(output).toEqual({ sha: 'aaa', run_id: '' })
  })

  test('indexes a newer commit whose Build passed, from its run', () => {
    const { status, output } = run(
      'aaa',
      fixtures([
        { sha: 'bbb', build: 'success' },
        { sha: 'aaa', build: 'success' },
      ])
    )
    expect(status).toBe(0)
    expect(output).toEqual({ sha: 'bbb', run_id: '100' })
  })

  test('passes over newer commits that are still building, failed, or have no run', () => {
    const { status, output, log } = run(
      'aaa',
      fixtures([
        { sha: 'eee', build: null },
        { sha: 'ddd', build: 'failure' },
        { sha: 'ccc', run: false },
        { sha: 'bbb', build: 'success' },
        { sha: 'aaa', build: 'success' },
      ])
    )
    expect(status).toBe(0)
    expect(output).toEqual({ sha: 'bbb', run_id: '103' })
    expect(log).toMatch(/eee: Build is pending/)
    expect(log).toMatch(/ddd: Build is failure/)
    expect(log).toMatch(/ccc: no CI run yet/)
  })

  test('skips rather than index an older build once a newer one passed and expired', () => {
    // A re-run of CI on an old commit, after the newer commit's artifact
    // expired, must not take search back to the old commit's docs.
    const { status, output, log } = run(
      'aaa',
      fixtures([
        { sha: 'bbb', build: 'success', artifact: false },
        { sha: 'aaa', build: 'success' },
      ])
    )
    expect(status).toBe(0)
    expect(output).toEqual({ skip: 'true' })
    expect(log).toMatch(/::notice::bbb, newer than this commit/)
  })

  test('skips when this commit is more than 30 commits behind', () => {
    const { status, output, log } = run(
      'old',
      fixtures([{ sha: 'bbb', build: 'failure' }])
    )
    expect(status).toBe(0)
    expect(output).toEqual({ skip: 'true' })
    expect(log).toMatch(/::notice::old is not among the 30 newest/)
  })

  test('retries a lookup that fails once', () => {
    const { status, output } = run(
      'aaa',
      fixtures([
        { sha: 'bbb', build: 'success' },
        { sha: 'aaa', build: 'success' },
      ]),
      { FAIL_ONCE: jobsPath(100) }
    )
    expect(status).toBe(0)
    expect(output).toEqual({ sha: 'bbb', run_id: '100' })
  })

  test('retries listing the commits on main', () => {
    const { status, output } = run(
      'aaa',
      fixtures([{ sha: 'aaa', build: 'success' }]),
      { FAIL_ONCE: commitsPath }
    )
    expect(status).toBe(0)
    expect(output).toEqual({ sha: 'aaa', run_id: '' })
  })

  test('fails when the GitHub API fails, rather than skipping quietly', () => {
    const { status, output } = run('aaa', {})
    expect(status).not.toBe(0)
    expect(output).toEqual({})
  })

  test('fails when a lookup for a newer commit fails', () => {
    const map = fixtures([
      { sha: 'bbb', build: 'success' },
      { sha: 'aaa', build: 'success' },
    ])
    delete map[jobsPath(100)]
    const { status, output } = run('aaa', map)
    expect(status).not.toBe(0)
    expect(output).toEqual({})
  })
})
