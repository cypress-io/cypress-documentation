import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, test, vi } from 'vitest'
import config from './config.json' with { type: 'json' }
import {
  DEFAULT_SETTINGS,
  MAX_RECORD_BYTES,
  buildSettings,
  buildSynonyms,
  countIsClose,
  decodeXmlEntities,
  evaluateRebuild,
  extractSite,
  numberFromEnv,
  pageFileForUrl,
  selectPageUrls,
  waitForCount,
} from './build-algolia-index.mjs'

const healthy = {
  newCount: 40000,
  liveCount: 40000,
  pageCount: 300,
  emptyPageCount: 1,
  missingPageCount: 0,
  acceptableDelta: 1000,
  acceptableDeltaRatio: 0.05,
}

describe('evaluateRebuild', () => {
  test('passes a rebuild close to the live count', () => {
    const result = evaluateRebuild({ ...healthy, newCount: 40100 })
    expect(result).toMatchObject({ ok: true, reason: 'ok', indexDelta: 100 })
  })

  test('scales the tolerance with the live count', () => {
    // 5% of 40,000 is 2,000, more than the absolute 1,000.
    expect(evaluateRebuild({ ...healthy, newCount: 38100 }).ok).toBe(true)
    expect(evaluateRebuild({ ...healthy, newCount: 37900 }).ok).toBe(false)
  })

  test('refuses a drop past the tolerance before anything is uploaded', () => {
    const result = evaluateRebuild({ ...healthy, newCount: 19411 })
    expect(result).toMatchObject({ ok: false, reason: 'index-drop' })
    expect(result.message).toMatch(/ALGOLIA_ALLOW_INDEX_DROP=1/)
  })

  test('accepts a large drop when it is allowed on purpose', () => {
    const result = evaluateRebuild({
      ...healthy,
      newCount: 19411,
      allowDrop: true,
    })
    expect(result).toMatchObject({ ok: true, reason: 'allowed-drop' })
  })

  test('accepts and flags a large increase, such as recovering a gutted index', () => {
    const result = evaluateRebuild({
      ...healthy,
      liveCount: 19411,
      newCount: 38826,
    })
    expect(result).toMatchObject({ ok: true, reason: 'large-increase' })
  })

  test('passes when there is no live index yet', () => {
    const result = evaluateRebuild({ ...healthy, liveCount: null })
    expect(result).toMatchObject({ ok: true, reason: 'ok', indexDelta: null })
  })

  test('fails an empty build', () => {
    expect(evaluateRebuild({ ...healthy, newCount: 0 }).reason).toBe('empty')
  })

  test('fails when many pages yield no records, since the selectors broke', () => {
    const result = evaluateRebuild({ ...healthy, emptyPageCount: 30 })
    expect(result).toMatchObject({ ok: false, reason: 'empty-pages' })
  })

  test('fails when sitemap pages have no built file', () => {
    const result = evaluateRebuild({ ...healthy, missingPageCount: 2 })
    expect(result).toMatchObject({ ok: false, reason: 'missing-pages' })
  })
})

describe('buildSettings', () => {
  test('applies custom_settings over the defaults and leaves out synonyms', () => {
    const settings = buildSettings(config)
    expect(settings.synonyms).toBeUndefined()
    expect(settings.separatorsToIndex).toBe('_')
    expect(settings.customRanking).toEqual(DEFAULT_SETTINGS.customRanking)
  })

  test('declares type as a facet, which the type:-lvl0 search filter needs', () => {
    expect(buildSettings(config).attributesForFaceting).toContain('type')
  })
})

describe('buildSynonyms', () => {
  test('turns each group into a multi-way synonym with a stable objectID', () => {
    const synonyms = buildSynonyms({
      custom_settings: { synonyms: [['set up', 'setup']] },
    })
    expect(synonyms).toEqual([
      {
        objectID: 'synonym-set_up-setup',
        type: 'synonym',
        synonyms: ['set up', 'setup'],
      },
    ])
  })

  test('gives every configured group a unique objectID', () => {
    const synonyms = buildSynonyms(config)
    expect(synonyms).toHaveLength(config.custom_settings.synonyms.length)
    expect(new Set(synonyms.map((s) => s.objectID)).size).toBe(synonyms.length)
  })
})

describe('selectPageUrls', () => {
  const sitemap = `<urlset>
    <url><loc>https://docs.cypress.io/</loc></url>
    <url><loc>https://docs.cypress.io/api/commands/intercept</loc></url>
    <url><loc>https://docs.cypress.io/search</loc></url>
    <url><loc>https://docs.cypress.io/llm/markdown/api.md</loc></url>
    <url><loc>https://elsewhere.cypress.io/page</loc></url>
  </urlset>`

  test('keeps start-URL pages that no stop URL covers', () => {
    expect(selectPageUrls(sitemap, config)).toEqual([
      'https://docs.cypress.io/',
      'https://docs.cypress.io/api/commands/intercept',
    ])
  })
})

describe('pageFileForUrl and extractSite', () => {
  const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'search-dist-'))
  afterAll(() => fs.rmSync(dist, { recursive: true, force: true }))

  const write = (file, contents) => {
    fs.mkdirSync(path.dirname(path.join(dist, file)), { recursive: true })
    fs.writeFileSync(path.join(dist, file), contents)
  }

  write(
    'api/commands/intercept/index.html',
    '<nav><a class="navbar__item navbar__link--active">API</a></nav><article><h1>intercept</h1><p>Body.</p></article>'
  )
  write('index.html', '<main>Home</main>')
  write(
    'sitemap.xml',
    `<urlset>
      <url><loc>https://docs.cypress.io/</loc></url>
      <url><loc>https://docs.cypress.io/api/commands/intercept</loc></url>
      <url><loc>https://docs.cypress.io/api/commands/gone</loc></url>
    </urlset>`
  )

  test('finds index.html pages and the site root', () => {
    expect(
      pageFileForUrl(dist, 'https://docs.cypress.io/api/commands/intercept')
    ).toBe(path.join(dist, 'api/commands/intercept/index.html'))
    expect(pageFileForUrl(dist, 'https://docs.cypress.io/')).toBe(
      path.join(dist, 'index.html')
    )
    expect(pageFileForUrl(dist, 'https://docs.cypress.io/nope')).toBeNull()
  })

  test('reports records, empty pages, and missing files', () => {
    const site = extractSite(dist, config)
    expect(site.pageCount).toBe(3)
    expect(site.records.map((r) => r.type)).toEqual(['lvl1', 'content'])
    expect(site.emptyPages).toEqual(['https://docs.cypress.io/'])
    expect(site.missing).toEqual(['https://docs.cypress.io/api/commands/gone'])
  })
})

describe('waitForCount', () => {
  const clientReading = (...counts) => ({
    findEntriesForIndex: vi.fn(async () =>
      counts.length > 1 ? counts.shift() : counts[0]
    ),
  })

  test('returns as soon as the count matches', async () => {
    const client = clientReading(10, 90, 100)
    await expect(
      waitForCount(client, 'idx', 100, { intervalMs: 0 })
    ).resolves.toBe(100)
    expect(client.findEntriesForIndex).toHaveBeenCalledTimes(3)
  })

  test('returns the last count read when time runs out', async () => {
    const client = clientReading(95)
    await expect(
      waitForCount(client, 'idx', 100, { timeoutMs: 0, intervalMs: 0 })
    ).resolves.toBe(95)
  })
})

describe('countIsClose', () => {
  test('accepts a count within 0.5% of the records uploaded', () => {
    expect(countIsClose(38782, 38782)).toBe(true)
    expect(countIsClose(38782 - 193, 38782)).toBe(true)
  })

  test('rejects a count further off, or a missing index', () => {
    expect(countIsClose(38782 - 194, 38782)).toBe(false)
    expect(countIsClose(null, 38782)).toBe(false)
  })
})

describe('numberFromEnv', () => {
  test('keeps an explicit 0', () => {
    expect(numberFromEnv('0', 1000)).toBe(0)
    expect(numberFromEnv('0.0', 0.05)).toBe(0)
  })

  test('falls back when unset or blank', () => {
    expect(numberFromEnv(undefined, 1000)).toBe(1000)
    expect(numberFromEnv('  ', 1000)).toBe(1000)
  })

  test('fails on a value that is not a number', () => {
    expect(() => numberFromEnv('ten', 1000)).toThrowError(/Expected a number/)
  })
})

describe('sitemap entities and escapes', () => {
  test('decodes the XML entities a sitemap escapes', () => {
    expect(decodeXmlEntities('a&amp;b&lt;&#39;&#x41;')).toBe("a&b<'A")
  })

  test('leaves a reference past the last code point as written', () => {
    expect(decodeXmlEntities('a&#x110000;b&#1114112;')).toBe(
      'a&#x110000;b&#1114112;'
    )
    expect(decodeXmlEntities('&#x10FFFF;')).toBe(String.fromCodePoint(0x10ffff))
  })

  test('selectPageUrls returns decoded URLs', () => {
    const sitemap =
      '<urlset><url><loc>https://docs.cypress.io/app/a&amp;b</loc></url></urlset>'
    expect(selectPageUrls(sitemap, config)).toEqual([
      'https://docs.cypress.io/app/a&b',
    ])
  })

  test('pageFileForUrl survives a malformed percent-escape', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'search-escape-'))
    try {
      fs.mkdirSync(path.join(dist, 'app/100%'), { recursive: true })
      fs.writeFileSync(path.join(dist, 'app/100%/index.html'), '')
      expect(pageFileForUrl(dist, 'https://docs.cypress.io/app/100%')).toBe(
        path.join(dist, 'app/100%/index.html')
      )
    } finally {
      fs.rmSync(dist, { recursive: true, force: true })
    }
  })
})

describe('extractSite oversized records', () => {
  test('leaves out a record past the byte limit and reports its URL', () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'search-big-'))
    try {
      // Three bytes a character: under the character caps, over 10 KB.
      const wide = '漢'.repeat(3000)
      fs.mkdirSync(path.join(dist, 'app/wide'), { recursive: true })
      fs.writeFileSync(
        path.join(dist, 'app/wide/index.html'),
        `<article><h1>${'題'.repeat(300)}</h1><p>${wide}</p><p>Short.</p></article>`
      )
      fs.writeFileSync(
        path.join(dist, 'sitemap.xml'),
        '<urlset><url><loc>https://docs.cypress.io/app/wide</loc></url></urlset>'
      )

      const site = extractSite(dist, config)
      expect(site.oversized).toEqual(['https://docs.cypress.io/app/wide'])
      expect(site.records.map((r) => r.content)).toEqual([null, 'Short'])
      for (const record of site.records) {
        expect(Buffer.byteLength(JSON.stringify(record))).toBeLessThanOrEqual(
          MAX_RECORD_BYTES
        )
      }
    } finally {
      fs.rmSync(dist, { recursive: true, force: true })
    }
  })
})
