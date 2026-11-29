/**
 * Rebuilds the docs search index from the production build in `dist/`.
 *
 * Every page in `dist/sitemap.xml` is turned into DocSearch records (see
 * extract-records.mjs), the records are checked against the live index, and
 * only then are they uploaded to `<index>_tmp` together with the settings,
 * synonyms, and query rules defined in this directory. A single move replaces
 * the live index with the finished one, so search never serves a half-built
 * index, and a build that would shrink the index past the allowed delta stops
 * before anything is uploaded.
 *
 * Usage:
 *   node scripts/search/build-algolia-index.mjs --dry-run [--out records.json]
 *   ALGOLIA_APPLICATION_ID=… ALGOLIA_API_KEY=… node scripts/search/build-algolia-index.mjs
 *
 * The API key needs the addObject, deleteIndex, editSettings, and listIndexes
 * ACLs on `cypress_docs` and `cypress_docs_tmp`.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { AlgoliaClient } from './algolia-client.mjs'
import { extractRecords } from './extract-records.mjs'
import config from './config.json' with { type: 'json' }
import queryRules from './query-rules.json' with { type: 'json' }

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '../..'
)

// A page that matches the selectors yields dozens of records, so more than a
// few empty pages means the site's markup changed under the selectors.
export const MAX_EMPTY_PAGE_RATIO = 0.05

/**
 * The DocSearch v3 index settings. `custom_settings` in config.json is applied
 * on top, so a tuning change belongs there.
 */
export const DEFAULT_SETTINGS = {
  searchableAttributes: [
    ...['lvl0', 'lvl1', 'lvl2', 'lvl3', 'lvl4', 'lvl5', 'lvl6'].map(
      (lvl) => `unordered(hierarchy_radio.${lvl})`
    ),
    ...['lvl0', 'lvl1', 'lvl2', 'lvl3', 'lvl4', 'lvl5', 'lvl6'].map(
      (lvl) => `unordered(hierarchy.${lvl})`
    ),
    'content',
  ],
  camelCaseAttributes: ['hierarchy', 'hierarchy_radio', 'content'],
  attributesToHighlight: ['hierarchy', 'content'],
  attributesToSnippet: ['content:10'],
  attributesForFaceting: ['type', 'language', 'version', 'docusaurus_tag'],
  customRanking: [
    'desc(weight.page_rank)',
    'desc(weight.level)',
    'asc(weight.position)',
  ],
  ranking: [
    'words',
    'filters',
    'typo',
    'attribute',
    'proximity',
    'exact',
    'custom',
  ],
  distinct: true,
  attributeForDistinct: 'url',
  minWordSizefor1Typo: 3,
  minWordSizefor2Typos: 7,
  allowTyposOnNumericTokens: false,
  minProximity: 1,
  ignorePlurals: true,
  advancedSyntax: true,
  attributeCriteriaComputedByMinProximity: true,
  removeWordsIfNoResults: 'allOptional',
}

/**
 * Index settings: the defaults with config.json's `custom_settings` on top.
 * Synonyms are uploaded on their own, so they're left out here.
 *
 * @param {{ custom_settings?: Record<string, unknown> }} cfg
 */
export const buildSettings = (cfg) => {
  const { synonyms: _synonyms, ...custom } = cfg.custom_settings ?? {}
  return { ...DEFAULT_SETTINGS, ...custom }
}

/**
 * Turns config.json's synonym groups into Algolia multi-way synonyms, each
 * with an objectID derived from its words so reruns replace rather than add.
 *
 * @param {{ custom_settings?: { synonyms?: string[][] } }} cfg
 */
export const buildSynonyms = (cfg) =>
  (cfg.custom_settings?.synonyms ?? []).map((group) => ({
    objectID: `synonym-${group.join('-').replace(/[^a-z0-9-]/gi, '_')}`,
    type: 'synonym',
    synonyms: group,
  }))

/**
 * The page URLs to index: every sitemap entry under a start URL that no stop
 * URL covers.
 *
 * @param {string} sitemapXml
 * @param {{ start_urls: string[], stop_urls?: string[] }} cfg
 * @returns {string[]}
 */
export const selectPageUrls = (sitemapXml, cfg) =>
  [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)]
    .map((match) => match[1].trim())
    .filter((url) => cfg.start_urls.some((start) => url.startsWith(start)))
    .filter(
      (url) => !(cfg.stop_urls ?? []).some((stop) => url.startsWith(stop))
    )

/**
 * The built file that serves a URL: `<path>/index.html`, or `<path>.html`.
 *
 * @param {string} dist
 * @param {string} url
 * @returns {string | null}
 */
export const pageFileForUrl = (dist, url) => {
  const pathname = decodeURIComponent(new URL(url).pathname)
  const candidates = [
    path.join(dist, pathname, 'index.html'),
    path.join(dist, `${pathname.replace(/\/$/, '')}.html`),
  ]
  return candidates.find((file) => fs.existsSync(file)) ?? null
}

/**
 * Extracts records from every page in the built site.
 *
 * @param {string} dist
 * @param {typeof config} cfg
 */
export const extractSite = (dist, cfg) => {
  const sitemap = fs.readFileSync(path.join(dist, 'sitemap.xml'), 'utf8')
  const urls = selectPageUrls(sitemap, cfg)

  const missing = []
  const emptyPages = []
  const records = []
  for (const url of urls) {
    const file = pageFileForUrl(dist, url)
    if (!file) {
      missing.push(url)
      continue
    }
    const pageRecords = extractRecords(fs.readFileSync(file, 'utf8'), {
      url,
      config: cfg,
    })
    if (pageRecords.length === 0) emptyPages.push(url)
    records.push(...pageRecords)
  }

  return { pageCount: urls.length, missing, emptyPages, records }
}

/**
 * Decides whether a rebuilt index is safe to swap in. Pure, so it can be unit
 * tested without a build or a network call.
 *
 * @param {object} params
 * @param {number} params.newCount - records extracted from the build
 * @param {number | null} params.liveCount - records in the live index, or
 *   null when there is none yet (or in a dry run)
 * @param {number} params.pageCount - pages listed in the sitemap
 * @param {number} params.emptyPageCount - pages that yielded no records
 * @param {number} params.missingPageCount - sitemap pages with no built file
 * @param {number} params.acceptableDelta - absolute tolerance (e.g. 1000)
 * @param {number} params.acceptableDeltaRatio - tolerance as a fraction of the
 *   live count (e.g. 0.05)
 * @param {boolean} [params.allowDrop] - accept a large drop on purpose, such
 *   as after removing a section of the docs
 */
export const evaluateRebuild = ({
  newCount,
  liveCount,
  pageCount,
  emptyPageCount,
  missingPageCount,
  acceptableDelta,
  acceptableDeltaRatio,
  allowDrop = false,
}) => {
  const acceptableIndexDelta =
    liveCount === null
      ? acceptableDelta
      : Math.max(acceptableDelta, Math.floor(liveCount * acceptableDeltaRatio))
  const indexDelta = liveCount === null ? null : newCount - liveCount
  const base = { indexDelta, acceptableIndexDelta }
  const fail = (reason, message) => ({ ...base, ok: false, reason, message })

  if (missingPageCount > 0) {
    return fail(
      'missing-pages',
      `${missingPageCount} sitemap page(s) have no built HTML file. Is dist/ from the same build as its sitemap?`
    )
  }
  if (newCount === 0) {
    return fail('empty', 'The build produced no search records.')
  }
  if (pageCount > 0 && emptyPageCount / pageCount > MAX_EMPTY_PAGE_RATIO) {
    return fail(
      'empty-pages',
      `${emptyPageCount} of ${pageCount} pages produced no records. The page markup may no longer match the selectors in config.json.`
    )
  }
  if (indexDelta !== null && indexDelta < -acceptableIndexDelta) {
    if (!allowDrop) {
      return fail(
        'index-drop',
        `The rebuilt index would have ${newCount} records, ${-indexDelta} fewer than the live ${liveCount}, past the acceptable delta of ${acceptableIndexDelta}. Set ALGOLIA_ALLOW_INDEX_DROP=1 if the drop is intended.`
      )
    }
    return {
      ...base,
      ok: true,
      reason: 'allowed-drop',
      message: `Index shrinks from ${liveCount} to ${newCount} records, allowed by ALGOLIA_ALLOW_INDEX_DROP.`,
    }
  }
  if (indexDelta !== null && indexDelta > acceptableIndexDelta) {
    return {
      ...base,
      ok: true,
      reason: 'large-increase',
      message: `Index grows from ${liveCount} to ${newCount} records. Expected after large doc additions or when recovering an under-filled index.`,
    }
  }
  return {
    ...base,
    ok: true,
    reason: 'ok',
    message:
      liveCount === null
        ? `Built ${newCount} records.`
        : `Built ${newCount} records (live index: ${liveCount}).`,
  }
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Waits for the index list to report the expected count. The list's entry
 * counts lag a published task by a few seconds.
 */
const waitForCount = async (
  client,
  indexName,
  expected,
  timeoutMs = 120_000
) => {
  const deadline = Date.now() + timeoutMs
  let count = null
  while (Date.now() < deadline) {
    count = await client.findEntriesForIndex(indexName)
    if (count === expected) return count
    await sleep(5000)
  }
  return count
}

const main = async () => {
  const { values } = parseArgs({
    options: {
      'dry-run': { type: 'boolean', default: false },
      dist: { type: 'string', default: path.join(REPO_ROOT, 'dist') },
      out: { type: 'string' },
    },
  })
  const dryRun = values['dry-run']
  const dist = path.resolve(values.dist)
  const indexName = config.index_name
  const tmpIndexName = `${indexName}_tmp`

  if (!fs.existsSync(path.join(dist, 'sitemap.xml'))) {
    throw new Error(
      `No sitemap.xml in ${dist}. Run \`npm run build\` first, or pass --dist.`
    )
  }

  console.time('extract')
  const { pageCount, missing, emptyPages, records } = extractSite(dist, config)
  console.timeEnd('extract')
  console.log(`Pages in sitemap: ${pageCount}`)
  console.log(`Records extracted: ${records.length}`)
  if (emptyPages.length) {
    console.log(`Pages with no records (${emptyPages.length}):`)
    emptyPages.forEach((url) => console.log(`  ${url}`))
  }
  if (missing.length) {
    console.error(`Sitemap pages with no built file (${missing.length}):`)
    missing.forEach((url) => console.error(`  ${url}`))
  }
  if (values.out) {
    fs.writeFileSync(values.out, JSON.stringify(records, null, 2))
    console.log(`Wrote records to ${values.out}`)
  }

  const evaluate = (liveCount) =>
    evaluateRebuild({
      newCount: records.length,
      liveCount,
      pageCount,
      emptyPageCount: emptyPages.length,
      missingPageCount: missing.length,
      acceptableDelta: parseInt(process.env.ALGOLIA_ACCEPTABLE_DELTA) || 1000,
      acceptableDeltaRatio:
        parseFloat(process.env.ALGOLIA_ACCEPTABLE_DELTA_RATIO) || 0.05,
      allowDrop: process.env.ALGOLIA_ALLOW_INDEX_DROP === '1',
    })

  if (dryRun) {
    const result = evaluate(null)
    console[result.ok ? 'log' : 'error'](result.message)
    console.log('Dry run: nothing was uploaded.')
    return result.ok ? 0 : 1
  }

  const client = new AlgoliaClient(
    indexName,
    process.env.ALGOLIA_API_KEY,
    process.env.ALGOLIA_APPLICATION_ID
  )

  const liveCount = await client.findEntriesForIndex(indexName)
  console.log(`Records in live index ${indexName}: ${liveCount ?? 'none'}`)
  const result = evaluate(liveCount)
  if (!result.ok) {
    console.error(result.message)
    console.error('The live index was left unchanged.')
    return 1
  }
  console[result.reason === 'ok' ? 'log' : 'warn'](result.message)

  console.log(`Building ${tmpIndexName}...`)
  await client.deleteIndex(tmpIndexName)
  await client.setSettings(tmpIndexName, buildSettings(config))
  const synonyms = buildSynonyms(config)
  await client.replaceSynonyms(tmpIndexName, synonyms)
  await client.replaceRules(tmpIndexName, queryRules)
  console.log(
    `Uploaded settings, ${synonyms.length} synonyms, and ${queryRules.length} rules.`
  )
  await client.addObjects(tmpIndexName, records)

  const tmpCount = await waitForCount(client, tmpIndexName, records.length)
  if (tmpCount !== records.length) {
    console.error(
      `${tmpIndexName} holds ${tmpCount} records, expected ${records.length}. The live index was left unchanged.`
    )
    return 1
  }
  console.log(`${tmpIndexName} holds all ${tmpCount} records.`)

  await client.moveIndex(tmpIndexName, indexName)
  const finalCount = await waitForCount(client, indexName, records.length)
  if (finalCount !== records.length) {
    console.error(
      `${indexName} reports ${finalCount} records after the move, expected ${records.length}.`
    )
    return 1
  }
  console.log(
    `Replaced ${indexName}: ${liveCount ?? 0} -> ${finalCount} records.`
  )
  return 0
}

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (invokedDirectly) {
  main().then(
    (code) => process.exit(code),
    (error) => {
      console.error(error)
      process.exit(1)
    }
  )
}
