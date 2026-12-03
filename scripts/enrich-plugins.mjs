#!/usr/bin/env node
// @ts-check
/**
 * Enriches the curated plugin list (src/data/plugins.json) with live signals
 * pulled from the npm registry and GitHub, writing the result to
 * src/data/plugins-generated.json.
 *
 * The generated file is consumed by the PluginsList component and is committed
 * to the repo so the site can build without network access. Re-run this script
 * periodically (or in CI on a schedule) to refresh the data:
 *
 *   npm run enrich:plugins
 *
 * Every network lookup is best-effort: if a request fails, the corresponding
 * field is simply omitted and the existing value (if any) is preserved, so a
 * flaky network or a blocked endpoint can never corrupt the committed data.
 */

import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'

const __dirname = dirname(fileURLToPath(import.meta.url))
const ROOT = resolve(__dirname, '..')
const SOURCE = resolve(ROOT, 'src/data/plugins.json')
const OUTPUT = resolve(ROOT, 'src/data/plugins-generated.json')

const REGISTRY = 'https://registry.npmjs.org'
const GITHUB_API = 'https://api.github.com'
const CONCURRENCY = 6

const REQUEST_TIMEOUT_MS = 15000
const MAX_RETRIES = 2
// A server asking for a longer pause than one request is allowed to take is
// treated as a refusal: the run moves on instead of stalling a worker.
const MAX_RETRY_AFTER_MS = REQUEST_TIMEOUT_MS
// Statuses that usually clear up on their own: rate limits, timeouts, and
// gateway or origin outages (including Cloudflare's 52x codes).
const RETRY_STATUSES = new Set([
  408, 413, 429, 500, 502, 503, 504, 521, 522, 524,
])
// Transient network failures. fetch reports them as the `code` on the error's
// `cause`, using Node's errno names or undici's own for socket and timeout
// failures. Anything else (a TLS or URL error, say) won't succeed on a retry.
const RETRY_ERROR_CODES = new Set([
  'ETIMEDOUT',
  'ECONNRESET',
  'EADDRINUSE',
  'ECONNREFUSED',
  'EPIPE',
  'ENOTFOUND',
  'ENETUNREACH',
  'EAI_AGAIN',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
])

// A zero or negative delay names no wait at all, so it falls back to the
// regular backoff rather than letting every worker retry at once.
function retryAfterMs(header) {
  if (header === null || header.trim() === '') return undefined
  const seconds = Number(header)
  if (!Number.isNaN(seconds)) return seconds > 0 ? seconds * 1000 : undefined
  const date = Date.parse(header)
  if (Number.isNaN(date)) return undefined
  return Math.max(date - Date.now(), 1)
}

// The jitter keeps workers that failed together from retrying in the same
// instant.
function backoffMs(retry) {
  return 2 ** retry * 1000 + Math.random() * 100
}

function isRetryableError(err) {
  if (err instanceof Error && err.name === 'TimeoutError') return true
  const code = err instanceof Error && /** @type {any} */ (err).cause?.code
  return typeof code === 'string' && RETRY_ERROR_CODES.has(code)
}

/** Fetch JSON. Returns the body on 2xx, `{ __status }` on an HTTP error, or
 *  null on a network/timeout failure (after retries) or a 2xx body that isn't
 *  valid JSON. Never throws. */
async function fetchJson(url, headers = {}) {
  for (let retry = 0; ; retry++) {
    let res
    try {
      // The signal also covers reading the body, so one deadline bounds the
      // whole attempt. Each attempt gets a fresh one: an aborted signal stays
      // aborted.
      res = await fetch(url, {
        headers: { accept: 'application/json', ...headers },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (res.ok) {
        const text = await res.text()
        try {
          return JSON.parse(text)
        } catch {
          return null
        }
      }
    } catch (err) {
      if (retry >= MAX_RETRIES || !isRetryableError(err)) return null
      await sleep(backoffMs(retry))
      continue
    }

    // Release the connection: an unread error body keeps its socket busy.
    await res.body?.cancel().catch(() => {})
    const status = res.status
    if (retry >= MAX_RETRIES || !RETRY_STATUSES.has(status)) {
      return { __status: status }
    }
    const wait = retryAfterMs(res.headers.get('retry-after'))
    if (wait === undefined) {
      // A 413 only clears up when the server says when to come back.
      if (status === 413) return { __status: status }
      await sleep(backoffMs(retry))
    } else if (wait > MAX_RETRY_AFTER_MS) {
      return { __status: status }
    } else {
      await sleep(wait)
    }
  }
}

/** Map `items` through `fn` with at most `limit` calls in flight, resolving to
 *  the results in input order. Each worker picks up the next item as soon as
 *  its current one settles, so one slow request holds up only its own slot. */
async function mapConcurrent(items, limit, fn) {
  // With no workers every result stays empty, and main() would overwrite the
  // committed data with nothing.
  if (!(Number.isInteger(limit) && limit >= 1)) {
    throw new TypeError(`Expected a positive integer limit, got ${limit}`)
  }
  const results = new Array(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i])
    }
  }
  const workers = Array.from({ length: Math.min(limit, items.length) }, worker)
  await Promise.all(workers)
  return results
}

/** Look up a package's packument. The registry accepts scoped names
 *  (`@scope/name`) unencoded in the path. Returns:
 *   - { data }      on success,
 *   - { notFound }  on a definitive 404 (package does not exist), or
 *   - {}            on any transient failure (network error, timeout, 5xx),
 *  so callers can tell "genuinely gone" apart from "couldn't reach the registry". */
async function npmManifest(pkg) {
  const data = await fetchJson(`${REGISTRY}/${pkg}`)
  if (data && !data.__status && data.name) return { data }
  if (data && data.__status === 404) return { notFound: true }
  return {}
}

/** Extract a supported Cypress version range from a package manifest, if any. */
function cypressCompat(versionManifest) {
  if (!versionManifest) return undefined
  const buckets = [
    versionManifest.peerDependencies,
    versionManifest.devDependencies,
    versionManifest.dependencies,
  ]
  for (const bucket of buckets) {
    const range = bucket && bucket.cypress
    if (typeof range !== 'string') continue
    const trimmed = range.trim()
    // Skip meaningless placeholders (monorepo dev versions, wildcards, etc.).
    if (!trimmed || trimmed === '*' || trimmed === 'latest') continue
    if (/^workspace:/.test(trimmed) || /^0\.0\.0/.test(trimmed)) continue
    return trimmed
  }
  return undefined
}

/** Parse "owner/repo" out of a GitHub URL, or null. Subpath links
 *  (`…/tree/…`, `…/blob/…`) are skipped: they point into a repo — often a
 *  monorepo like cypress-io/cypress — whose archived status wouldn't reflect the
 *  individual package. */
function parseGitHub(link) {
  if (!link) return null
  const m = /github\.com\/([^/]+)\/([^/#?]+)(\/[^#?]*)?/i.exec(link)
  if (!m) return null
  const owner = m[1]
  const repo = m[2].replace(/\.git$/, '')
  const rest = m[3] || ''
  if (owner === 'sponsors' || owner === 'marketplace') return null
  if (/^\/(tree|blob)\//.test(rest)) return null
  return { owner, repo }
}

/** "owner/repo" from a package's `repository` field: a URL, or the
 *  `github:owner/repo` and bare `owner/repo` shorthands. Null otherwise. */
function repoOf(repository) {
  const raw =
    typeof repository === 'string' ? repository : repository && repository.url
  if (typeof raw !== 'string') return null
  const url =
    /(?:github\.com|gitlab\.com|bitbucket\.org)[/:]([^/]+)\/([^/#?]+)/i.exec(
      raw
    )
  if (url) return `${url[1]}/${url[2].replace(/\.git$/, '')}`
  const short = /^(?:(?:github|gitlab|bitbucket):)?([\w.-]+)\/([\w.-]+)$/.exec(
    raw
  )
  return short ? `${short[1]}/${short[2]}` : null
}

/** The "owner/repo" a plugin moved to, when its npm package names a different
 *  repository owner than the plugin's `link`. The card credits the link's
 *  owner, so a link left behind after a move shows the wrong byline. */
function movedRepo(link, repository) {
  const from =
    /^https?:\/\/(?:www\.)?(?:github\.com|gitlab\.com|bitbucket\.org)\/([^/#?]+)/i.exec(
      link || ''
    )
  const to = repoOf(repository)
  if (!from || !to) return undefined
  return to.split('/')[0].toLowerCase() === from[1].toLowerCase()
    ? undefined
    : to
}

/** npm reserves removed package names under a `0.0.x-security` placeholder
 *  described as "security holding package". Treat those as not published. */
function isSecurityPlaceholder(latest, versionManifest) {
  if (/-security$/.test(latest || '')) return true
  const desc = versionManifest && versionManifest.description
  return (
    typeof desc === 'string' &&
    desc.toLowerCase() === 'security holding package'
  )
}

/**
 * Resolve the canonical npm package name for a plugin entry.
 * Preference: explicit `npm` field -> the plugin `name` if it's itself a real
 * package. We deliberately do NOT guess from the GitHub repo basename, since
 * monorepo subpaths (e.g. cypress-io/cypress/tree/.../npm/webpack-preprocessor)
 * and generic repo names would resolve to the wrong package. Entries whose
 * display name isn't the package should set an explicit `npm` field.
 * Returns the manifest too so callers don't re-fetch, plus `notFound` which is
 * true only when a candidate got a definitive 404 (not a transient failure).
 */
async function resolveNpm(plugin) {
  const candidates = []
  if (plugin.npm) candidates.push(plugin.npm)
  // Also try the display name when it looks like a package specifier (lowercase,
  // no spaces). This is a fallback: if an explicit `npm` value is wrong or has
  // been removed, a valid display name can still resolve.
  if (
    plugin.name &&
    !/\s/.test(plugin.name) &&
    /^(@[\w.-]+\/)?[\w.-]+$/.test(plugin.name) &&
    plugin.name === plugin.name.toLowerCase()
  ) {
    candidates.push(plugin.name)
  }

  let notFound = false
  for (const candidate of [...new Set(candidates)]) {
    const result = await npmManifest(candidate)
    if (result.data)
      return { pkg: result.data.name, manifest: result.data, notFound: false }
    if (result.notFound) notFound = true
  }
  return { pkg: plugin.npm || null, manifest: null, notFound }
}

/** Check whether a plugin's GitHub repo is archived (used to flag deprecation).
 *  `applicable` is false when there's no usable repo to query (missing link, or
 *  a subpath/monorepo link); `ok` is false on a transient failure, so callers
 *  can preserve a prior archived flag instead of dropping it. */
async function githubArchived(link) {
  const gh = parseGitHub(link)
  if (!gh) return { applicable: false, ok: false }
  const headers = process.env.GITHUB_TOKEN
    ? { authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
    : {}
  const data = await fetchJson(
    `${GITHUB_API}/repos/${gh.owner}/${gh.repo}`,
    headers
  )
  if (!data || data.__status) return { applicable: true, ok: false }
  return { applicable: true, ok: true, archived: data.archived === true }
}

/**
 * Enrich a single plugin entry. Returns [name, metadata] or null.
 *
 * Metadata is rebuilt from scratch each run (rather than spreading the prior
 * value) so a signal can never go stale. Each source's fields are only carried
 * over from `existing` when that source fails *transiently* — a definitive 404
 * or a healthy fresh fetch always wins.
 */
async function enrichPlugin(plugin, existing) {
  const prior = existing || {}
  const meta = {}
  const markDeprecated = (reason) => {
    meta.deprecated = true
    if (!meta.deprecatedReason && reason) meta.deprecatedReason = reason
  }

  const { pkg, manifest, notFound } = await resolveNpm(plugin)
  if (pkg) meta.npm = pkg

  // --- npm-registry-derived signals ---
  if (manifest) {
    const latest = manifest['dist-tags'] && manifest['dist-tags'].latest
    const vm =
      latest && manifest.versions ? manifest.versions[latest] : undefined
    if (latest && isSecurityPlaceholder(latest, vm)) {
      // npm is holding this name for security; the plugin is effectively gone.
      markDeprecated(
        'This npm package name is a security placeholder; the plugin is no longer published.'
      )
    } else if (latest) {
      meta.version = latest
      if (manifest.time && manifest.time[latest]) {
        meta.lastPublished = manifest.time[latest]
      }
      const compat = cypressCompat(vm)
      if (compat) meta.cypressVersion = compat
      const moved = movedRepo(
        plugin.link,
        (vm && vm.repository) || manifest.repository
      )
      if (moved) meta.repoMovedTo = moved
      if (vm && typeof vm.deprecated === 'string') markDeprecated(vm.deprecated)
    }
  } else if (pkg && notFound) {
    // Definitively removed from npm -> deprecated. Deliberately drop any prior
    // version/date/compat so a card never shows a deprecation notice alongside
    // stale "freshness" signals.
    markDeprecated('Package not found on the npm registry.')
  } else if (pkg) {
    // Transient registry failure for a known package -> keep prior npm signals.
    for (const k of ['version', 'lastPublished', 'cypressVersion']) {
      if (prior[k] !== undefined) meta[k] = prior[k]
    }
    // Keep a prior move only while the link still points at the old owner, so
    // a link fixed since the last run clears it.
    const moved = prior.repoMovedTo && movedRepo(plugin.link, prior.repoMovedTo)
    if (moved) meta.repoMovedTo = moved
    if (prior.deprecated) markDeprecated(prior.deprecatedReason)
  }

  // --- GitHub: archived repos are treated as deprecated ---
  const gh = await githubArchived(plugin.link)
  if (gh.ok) {
    if (gh.archived) {
      meta.archived = true
      markDeprecated('Source repository is archived.')
    }
  } else if (gh.applicable && prior.archived) {
    // Transient GitHub failure -> keep a prior archived flag so an archived repo
    // isn't silently un-deprecated just because GitHub failed.
    meta.archived = true
    markDeprecated('Source repository is archived.')
  }

  return Object.keys(meta).length ? [plugin.name, meta] : null
}

async function main() {
  const source = JSON.parse(await readFile(SOURCE, 'utf8'))
  let existing = {}
  try {
    const prior = JSON.parse(await readFile(OUTPUT, 'utf8'))
    // Prior metadata lives under the `plugins` key of the generated file.
    existing = (prior && prior.plugins) || {}
  } catch {
    existing = {}
  }

  const flat = []
  for (const category of source.plugins) {
    for (const plugin of category.plugins || []) flat.push(plugin)
  }
  console.log(`Enriching ${flat.length} plugins (concurrency ${CONCURRENCY})…`)

  const entries = await mapConcurrent(flat, CONCURRENCY, async (plugin) => {
    const result = await enrichPlugin(plugin, existing[plugin.name])
    process.stdout.write(result ? '.' : 'x')
    return result
  })
  process.stdout.write('\n')

  const generated = {}
  for (const entry of entries) {
    if (entry) generated[entry[0]] = entry[1]
  }

  const deprecated = Object.values(generated).filter((m) => m.deprecated).length
  const withVersion = Object.values(generated).filter((m) => m.version).length
  console.log(
    `Resolved metadata for ${Object.keys(generated).length} plugins ` +
      `(${withVersion} with a version, ${deprecated} flagged deprecated).`
  )
  for (const [name, m] of Object.entries(generated)) {
    if (m.repoMovedTo) {
      console.warn(
        `${name}: its npm package now names ${m.repoMovedTo}. ` +
          'Update its `link` in src/data/plugins.json.'
      )
    }
  }

  const payload =
    JSON.stringify(
      {
        _comment:
          'Generated by scripts/enrich-plugins.mjs. Do not edit by hand.',
        plugins: generated,
      },
      null,
      2
    ) + '\n'
  await writeFile(OUTPUT, payload)
  console.log(`Wrote ${OUTPUT}`)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
