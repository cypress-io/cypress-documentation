import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import {
  AlgoliaClient,
  AlgoliaError,
  MAX_ATTEMPTS,
  MAX_RETRY_AFTER_MS,
  chunk,
  isRetryableStatus,
  retryAfterMs,
} from './algolia-client.mjs'

describe('AlgoliaClient constructor', () => {
  test('throws when the index name is missing', () => {
    expect(() => new AlgoliaClient('', 'key', 'app')).toThrowError(
      /Missing Algolia index name/
    )
  })

  test('throws when the API key is missing', () => {
    expect(() => new AlgoliaClient('idx', '', 'app')).toThrowError(
      /Missing Algolia API Key/
    )
  })

  test('throws when the application ID is missing', () => {
    expect(() => new AlgoliaClient('idx', 'key', '')).toThrowError(
      /Missing Algolia Application ID/
    )
  })

  test('constructs successfully with all credentials', () => {
    expect(() => new AlgoliaClient('idx', 'key', 'app')).not.toThrow()
  })

  test('throws when the fetch implementation is null', () => {
    expect(() => new AlgoliaClient('idx', 'key', 'app', null)).toThrowError(
      /Missing fetch implementation/
    )
  })

  test('throws when the fetch implementation is not a function', () => {
    expect(() => new AlgoliaClient('idx', 'key', 'app', 'fetch')).toThrowError(
      /Missing fetch implementation/
    )
  })

  test('throws when there is no global fetch to default to', () => {
    vi.stubGlobal('fetch', undefined)
    try {
      expect(() => new AlgoliaClient('idx', 'key', 'app')).toThrowError(
        /Missing fetch implementation/
      )
    } finally {
      vi.unstubAllGlobals()
    }
  })
})

const respond = (status, body = {}) => ({
  ok: status >= 200 && status < 300,
  status,
  json: async () => body,
})

/**
 * A fetch stub that answers each call from a list of handlers in order, and
 * reports every task as published.
 */
const scriptedFetch = (...responses) => {
  const queue = [...responses]
  return vi.fn(async (url) => {
    if (/\/task\/\d+$/.test(url)) return respond(200, { status: 'published' })
    const next = queue.shift()
    if (next instanceof Error) throw next
    return next
  })
}

const makeClient = (fetchImpl) =>
  new AlgoliaClient('cypress_docs', 'write-key', 'APP123', fetchImpl, {
    retryDelayMs: 0,
    pollIntervalMs: 0,
  })

const writeCalls = (fetchImpl) =>
  fetchImpl.mock.calls.filter(([url]) => !/\/task\/\d+$/.test(url))

describe('chunk', () => {
  test('splits into batches of the given size', () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  })
})

describe('AlgoliaClient requests', () => {
  test('moves to a fallback host after a 5xx and succeeds there', async () => {
    const fetchImpl = scriptedFetch(
      respond(503, { message: 'unavailable' }),
      respond(200, { taskID: 1 })
    )
    await makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})

    const [first, second] = writeCalls(fetchImpl).map(([url]) => url)
    expect(first).toBe(
      'https://APP123.algolia.net/1/indexes/cypress_docs_tmp/settings'
    )
    expect(second).toBe(
      'https://APP123-1.algolianet.com/1/indexes/cypress_docs_tmp/settings'
    )
  })

  test('moves to a fallback host after a network error', async () => {
    const fetchImpl = scriptedFetch(
      new Error('ECONNRESET'),
      respond(200, { taskID: 1 })
    )
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).resolves.toBeUndefined()
  })

  test('never calls fetch with the client as `this`', async () => {
    const thisValues = []
    const fetchImpl = vi.fn(async function () {
      thisValues.push(this)
      return respond(200, { taskID: 1, status: 'published' })
    })
    const client = makeClient(fetchImpl)
    await client.setSettings('cypress_docs_tmp', {})

    expect(thisValues.length).toBeGreaterThan(0)
    expect(thisValues.every((value) => value !== client)).toBe(true)
  })

  test('throws on a 4xx without retrying, naming the status and message', async () => {
    const fetchImpl = scriptedFetch(
      respond(403, { message: 'Method not allowed with this API key' })
    )
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).rejects.toThrowError(
      /failed with 403: Method not allowed with this API key/
    )
    expect(writeCalls(fetchImpl)).toHaveLength(1)
  })

  test('gives up after every attempt fails, cycling through the hosts', async () => {
    const fetchImpl = scriptedFetch(
      ...Array.from({ length: MAX_ATTEMPTS }, () => respond(500))
    )
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).rejects.toBeInstanceOf(AlgoliaError)
    const hosts = writeCalls(fetchImpl).map(
      ([url]) => url.match(/^https:\/\/([^/]+)/)[1]
    )
    expect(hosts).toEqual([
      'APP123.algolia.net',
      'APP123-1.algolianet.com',
      'APP123-2.algolianet.com',
      'APP123-3.algolianet.com',
      'APP123.algolia.net',
      'APP123-1.algolianet.com',
    ])
  })
})

describe('AlgoliaClient.waitForTask', () => {
  test('polls until the task is published', async () => {
    const statuses = ['notPublished', 'notPublished', 'published']
    const fetchImpl = vi.fn(async () =>
      respond(200, { status: statuses.shift() })
    )
    await makeClient(fetchImpl).waitForTask('cypress_docs_tmp', 7)

    expect(fetchImpl).toHaveBeenCalledTimes(3)
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://APP123-dsn.algolia.net/1/indexes/cypress_docs_tmp/task/7'
    )
  })

  test('times out when the task never publishes', async () => {
    const fetchImpl = vi.fn(async () =>
      respond(200, { status: 'notPublished' })
    )
    const client = new AlgoliaClient('idx', 'key', 'app', fetchImpl, {
      pollIntervalMs: 0,
      taskTimeoutMs: 0,
    })
    await expect(client.waitForTask('idx', 1)).rejects.toThrowError(
      /Timed out waiting for Algolia task 1/
    )
  })
})

describe('AlgoliaClient index operations', () => {
  test('deleteIndex treats a missing index as deleted', async () => {
    const fetchImpl = scriptedFetch(
      respond(404, { message: 'Index does not exist' })
    )
    await expect(
      makeClient(fetchImpl).deleteIndex('cypress_docs_tmp')
    ).resolves.toBeUndefined()
  })

  test('addObjects sends batches of addObject requests', async () => {
    const fetchImpl = scriptedFetch(
      respond(200, { taskID: 1 }),
      respond(200, { taskID: 2 })
    )
    const objects = [{ objectID: 'a' }, { objectID: 'b' }, { objectID: 'c' }]
    await makeClient(fetchImpl).addObjects('cypress_docs_tmp', objects, 2)

    const bodies = writeCalls(fetchImpl).map(([, options]) =>
      JSON.parse(options.body)
    )
    expect(bodies).toEqual([
      {
        requests: [
          { action: 'addObject', body: { objectID: 'a' } },
          { action: 'addObject', body: { objectID: 'b' } },
        ],
      },
      { requests: [{ action: 'addObject', body: { objectID: 'c' } }] },
    ])
  })

  test('replaceSynonyms and replaceRules clear what was there before', async () => {
    const fetchImpl = scriptedFetch(
      respond(200, { taskID: 1 }),
      respond(200, { taskID: 2 })
    )
    const client = makeClient(fetchImpl)
    await client.replaceSynonyms('cypress_docs_tmp', [])
    await client.replaceRules('cypress_docs_tmp', [])

    const urls = writeCalls(fetchImpl).map(([url]) => url)
    expect(urls[0]).toMatch(/\/synonyms\/batch\?replaceExistingSynonyms=true$/)
    expect(urls[1]).toMatch(/\/rules\/batch\?clearExistingRules=true$/)
  })

  test('moveIndex moves the source over the destination and waits on the source', async () => {
    const fetchImpl = scriptedFetch(respond(200, { taskID: 9 }))
    await makeClient(fetchImpl).moveIndex('cypress_docs_tmp', 'cypress_docs')

    const [[url, options]] = writeCalls(fetchImpl)
    expect(url).toBe(
      'https://APP123.algolia.net/1/indexes/cypress_docs_tmp/operation'
    )
    expect(JSON.parse(options.body)).toEqual({
      operation: 'move',
      destination: 'cypress_docs',
    })
    expect(fetchImpl.mock.calls.at(-1)[0]).toMatch(
      /\/indexes\/cypress_docs_tmp\/task\/9$/
    )
  })

  test('findEntriesForIndex returns null for an index that does not exist', async () => {
    const fetchImpl = scriptedFetch(respond(200, { items: [] }))
    await expect(
      makeClient(fetchImpl).findEntriesForIndex('cypress_docs_tmp')
    ).resolves.toBeNull()
  })
})

describe('isRetryableStatus', () => {
  test.each([408, 429, 500, 503])('retries %i', (status) => {
    expect(isRetryableStatus(status)).toBe(true)
  })

  test.each([400, 403, 404])('does not retry %i', (status) => {
    expect(isRetryableStatus(status)).toBe(false)
  })
})

describe('AlgoliaClient retries and timeouts', () => {
  test('retries a 429 rate limit on the next host', async () => {
    const fetchImpl = scriptedFetch(
      respond(429, { message: 'Too many requests' }),
      respond(200, { taskID: 1 })
    )
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).resolves.toBeUndefined()
    expect(writeCalls(fetchImpl)).toHaveLength(2)
  })

  test('doubles the wait between attempts', async () => {
    const fetchImpl = scriptedFetch(
      respond(503),
      respond(503),
      respond(503),
      respond(200, { taskID: 1 })
    )
    const client = new AlgoliaClient('idx', 'key', 'APP', fetchImpl, {
      retryDelayMs: 20,
      pollIntervalMs: 0,
    })
    const started = Date.now()
    await client.setSettings('idx', {})
    // 20 + 40 + 80 ms of backoff before the fourth attempt.
    expect(Date.now() - started).toBeGreaterThanOrEqual(135)
  })

  test('moves on from a host that never answers', async () => {
    let calls = 0
    const fetchImpl = vi.fn((url, { signal }) => {
      if (/\/task\/\d+$/.test(url)) {
        return Promise.resolve(respond(200, { status: 'published' }))
      }
      calls++
      if (calls > 1) return Promise.resolve(respond(200, { taskID: 1 }))
      return new Promise((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason))
      })
    })
    const client = new AlgoliaClient('idx', 'key', 'APP', fetchImpl, {
      retryDelayMs: 0,
      pollIntervalMs: 0,
      requestTimeoutMs: 20,
    })
    await expect(client.setSettings('idx', {})).resolves.toBeUndefined()
    expect(calls).toBe(2)
  })

  test('passes every request an abort signal', async () => {
    const fetchImpl = scriptedFetch(respond(200, { items: [] }))
    await makeClient(fetchImpl).findEntriesForIndex('idx')
    expect(fetchImpl.mock.calls[0][1].signal).toBeInstanceOf(AbortSignal)
  })
})

describe('AlgoliaClient.moveIndex after a lost response', () => {
  test('treats a 404 on the retry as the move having landed', async () => {
    const fetchImpl = scriptedFetch(
      new Error('socket hang up'),
      respond(404, { message: 'Index does not exist' })
    )
    await expect(
      makeClient(fetchImpl).moveIndex('cypress_docs_tmp', 'cypress_docs')
    ).resolves.toBeUndefined()
    // No task to wait on: the caller checks the destination's count instead.
    expect(fetchImpl.mock.calls.some(([url]) => /\/task\//.test(url))).toBe(
      false
    )
  })

  test('still fails a 404 on the first attempt, when nothing was moved', async () => {
    const fetchImpl = scriptedFetch(
      respond(404, { message: 'Index does not exist' })
    )
    await expect(
      makeClient(fetchImpl).moveIndex('cypress_docs_tmp', 'cypress_docs')
    ).rejects.toThrowError(/failed with 404/)
  })

  test('does not treat a 404 on retry as success for other writes', async () => {
    const fetchImpl = scriptedFetch(new Error('reset'), respond(404))
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).rejects.toThrowError(/failed with 404/)
  })
})

describe('AlgoliaClient with an unreadable success body', () => {
  const truncated = () => ({
    ok: true,
    status: 200,
    json: async () => {
      throw new SyntaxError('Unexpected end of JSON input')
    },
  })

  test('retries a 200 whose body is not JSON', async () => {
    const fetchImpl = scriptedFetch(
      truncated(),
      respond(200, { items: [{ name: 'cypress_docs', entries: 38782 }] })
    )
    await expect(
      makeClient(fetchImpl).findEntriesForIndex('cypress_docs')
    ).resolves.toBe(38782)
  })

  test('throws, rather than reporting no index, when every body is unreadable', async () => {
    const fetchImpl = scriptedFetch(
      ...Array.from({ length: MAX_ATTEMPTS }, truncated)
    )
    await expect(
      makeClient(fetchImpl).findEntriesForIndex('cypress_docs')
    ).rejects.toThrowError(/body that isn't JSON/)
  })

  test('throws when the index list is missing from the response', async () => {
    const fetchImpl = scriptedFetch(respond(200, { message: 'unexpected' }))
    await expect(
      makeClient(fetchImpl).findEntriesForIndex('cypress_docs')
    ).rejects.toThrowError(/no index list/)
  })
})

describe('Retry-After', () => {
  const withRetryAfter = (value) => ({
    ...respond(429, { message: 'Too many requests' }),
    headers: { get: (name) => (name === 'retry-after' ? value : null) },
  })

  const withHeaders = (headers) => ({
    ...respond(429, { message: 'Too many requests' }),
    headers: new Headers(headers),
  })

  test('reads the wait in seconds, capped', () => {
    expect(retryAfterMs(withRetryAfter('3'))).toBe(3000)
    expect(retryAfterMs(withRetryAfter(' 3 '))).toBe(3000)
    expect(retryAfterMs(withRetryAfter('3600'))).toBe(MAX_RETRY_AFTER_MS)
  })

  test('caps a number of seconds too long to fit in a number', () => {
    expect(retryAfterMs(withRetryAfter('9'.repeat(400)))).toBe(
      MAX_RETRY_AFTER_MS
    )
  })

  test('reads a header value that is not a string', () => {
    expect(retryAfterMs(withRetryAfter(3))).toBe(3000)
  })

  test('ignores seconds that are not a whole number', () => {
    for (const value of ['0x3c', '1e1', '1.5', '-3', '+3']) {
      expect(retryAfterMs(withRetryAfter(value)), value).toBe(0)
    }
  })

  describe('as an HTTP-date', () => {
    const now = new Date('2026-11-30T02:50:00Z')
    beforeEach(() => {
      vi.useFakeTimers()
      vi.setSystemTime(now)
    })
    afterEach(() => {
      vi.useRealTimers()
    })

    test('waits until the date', () => {
      expect(
        retryAfterMs(withRetryAfter('Mon, 30 Nov 2026 02:50:05 GMT'))
      ).toBe(5000)
    })

    test('caps a date far in the future', () => {
      expect(
        retryAfterMs(withRetryAfter('Mon, 30 Nov 2026 03:50:00 GMT'))
      ).toBe(MAX_RETRY_AFTER_MS)
    })

    test('ignores a date in the past', () => {
      expect(
        retryAfterMs(withRetryAfter('Mon, 30 Nov 2026 02:49:00 GMT'))
      ).toBe(0)
    })

    test('reads the RFC 850 and asctime forms as UTC', () => {
      expect(
        retryAfterMs(withRetryAfter('Monday, 30-Nov-26 02:50:05 GMT'))
      ).toBe(5000)
      expect(retryAfterMs(withRetryAfter('Mon Nov 30 02:50:05 2026'))).toBe(
        5000
      )
      expect(retryAfterMs(withRetryAfter('Thu Dec  3 02:50:05 2026'))).toBe(
        MAX_RETRY_AFTER_MS
      )
    })

    test('reads a two-digit year more than 50 years ahead as last century', () => {
      expect(
        retryAfterMs(withRetryAfter('Monday, 30-Nov-76 02:50:05 GMT'))
      ).toBe(MAX_RETRY_AFTER_MS)
      expect(
        retryAfterMs(withRetryAfter('Wednesday, 30-Nov-77 02:50:05 GMT'))
      ).toBe(0)
    })

    test('ignores text that is not an HTTP-date, even with a year in it', () => {
      for (const value of [
        'later 2030',
        'soon 2030',
        '2026-12-01 00:00:00',
        '2026-11-30T02:50:05Z',
        'Mon, 30 Nov 2026 02:50:05 UTC',
        'Mon, 30-Nov-26 02:50:05 GMT',
      ]) {
        expect(retryAfterMs(withRetryAfter(value)), value).toBe(0)
      }
    })

    test('ignores an impossible date or the wrong weekday', () => {
      for (const value of [
        // Weekdays of the dates these roll over to, so only the field check
        // can reject them.
        'Wed, 31 Feb 2027 00:00:00 GMT',
        'Tue, 30 Nov 2026 25:00:00 GMT',
        'Tue, 30 Nov 2026 02:50:05 GMT',
        'Tuesday, 30-Nov-26 02:50:05 GMT',
        'Tue Nov 30 02:50:05 2026',
      ]) {
        expect(retryAfterMs(withRetryAfter(value)), value).toBe(0)
      }
    })

    test("measures from the server's Date header, not this clock", () => {
      vi.setSystemTime(new Date('2026-11-30T02:50:30Z'))
      expect(
        retryAfterMs(
          withHeaders({
            'Retry-After': 'Mon, 30 Nov 2026 02:50:20 GMT',
            Date: 'Mon, 30 Nov 2026 02:50:00 GMT',
          })
        )
      ).toBe(20_000)
    })

    test('falls back to this clock when the Date header is unreadable', () => {
      expect(
        retryAfterMs(
          withHeaders({
            'Retry-After': 'Mon, 30 Nov 2026 02:50:05 GMT',
            Date: 'yesterday 2026',
          })
        )
      ).toBe(5000)
    })
  })

  test('ignores a missing or unreadable header', () => {
    expect(retryAfterMs(respond(429))).toBe(0)
    expect(retryAfterMs(withRetryAfter('soon'))).toBe(0)
    expect(retryAfterMs(withRetryAfter(null))).toBe(0)
  })

  test('waits at least as long as the header asks before retrying', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const fetchImpl = scriptedFetch(
        withRetryAfter('1'),
        respond(200, { taskID: 1 })
      )
      const done = makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})

      await vi.advanceTimersByTimeAsync(999)
      expect(writeCalls(fetchImpl)).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(1)
      await done
      expect(writeCalls(fetchImpl)).toHaveLength(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('AlgoliaClient.moveIndex when the source is gone before its task is read', () => {
  const fetchWithTaskStatus = (taskResponse) =>
    vi.fn(async (url) =>
      /\/task\/\d+$/.test(url) ? taskResponse : respond(200, { taskID: 9 })
    )

  test('treats a 404 on the task poll as the move having landed', async () => {
    const fetchImpl = fetchWithTaskStatus(
      respond(404, { message: 'Index does not exist' })
    )
    await expect(
      makeClient(fetchImpl).moveIndex('cypress_docs_tmp', 'cypress_docs')
    ).resolves.toBeUndefined()
  })

  test('still fails on any other error while polling the task', async () => {
    const fetchImpl = fetchWithTaskStatus(
      respond(403, { message: 'Method not allowed with this API key' })
    )
    await expect(
      makeClient(fetchImpl).moveIndex('cypress_docs_tmp', 'cypress_docs')
    ).rejects.toThrowError(/failed with 403/)
  })
})
