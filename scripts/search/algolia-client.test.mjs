import { describe, expect, test, vi } from 'vitest'
import {
  AlgoliaClient,
  AlgoliaError,
  chunk,
  isRetryableStatus,
  selectIndexEntries,
} from './algolia-client.mjs'

describe('selectIndexEntries', () => {
  const indices = [
    { name: 'cypress_docs', entries: 4200 },
    { name: 'cypress_docs_tmp', entries: 10 },
  ]

  test('returns the entry count for the matching index', () => {
    expect(selectIndexEntries(indices, 'cypress_docs')).toBe(4200)
  })

  test('throws a helpful error naming the missing index', () => {
    // Regression guard: the message must interpolate the requested name, not
    // the (undefined) not-found result.
    expect(() => selectIndexEntries(indices, 'nope')).toThrowError(
      'Algolia index not found with name: nope'
    )
  })

  test('throws when the indices payload is not an array', () => {
    expect(() => selectIndexEntries(undefined, 'cypress_docs')).toThrowError(
      /Expected an array of indices/
    )
  })
})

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
})

describe('getEntriesForIndex', () => {
  const makeFetch = (items) =>
    vi.fn(async () => ({
      ok: true,
      status: 200,
      json: async () => ({ items }),
    }))

  test('requires an index name', async () => {
    const client = new AlgoliaClient('idx', 'key', 'app', vi.fn())
    await expect(client.getEntriesForIndex()).rejects.toThrowError(
      /indexName is required/
    )
  })

  test('fetches indices and returns the entry count for the named index', async () => {
    const fetchImpl = makeFetch([
      { name: 'cypress_docs', entries: 4321 },
      { name: 'other', entries: 1 },
    ])
    const client = new AlgoliaClient(
      'cypress_docs',
      'search-key',
      'APP123',
      fetchImpl
    )

    await expect(client.getEntriesForIndex('cypress_docs')).resolves.toBe(4321)
  })

  test('calls the correct DSN URL with the auth headers', async () => {
    const fetchImpl = makeFetch([{ name: 'cypress_docs', entries: 1 }])
    const client = new AlgoliaClient(
      'cypress_docs',
      'search-key',
      'APP123',
      fetchImpl
    )

    await client.getEntriesForIndex('cypress_docs')

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    const [url, options] = fetchImpl.mock.calls[0]
    expect(url).toBe('https://APP123-dsn.algolia.net/1/indexes')
    expect(options.headers).toMatchObject({
      'X-Algolia-API-Key': 'search-key',
      'X-Algolia-Application-Id': 'APP123',
    })
  })

  test('propagates the not-found error from selectIndexEntries', async () => {
    const fetchImpl = makeFetch([{ name: 'something_else', entries: 1 }])
    const client = new AlgoliaClient('cypress_docs', 'key', 'app', fetchImpl)

    await expect(
      client.getEntriesForIndex('cypress_docs')
    ).rejects.toThrowError('Algolia index not found with name: cypress_docs')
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

  test('gives up after every host fails', async () => {
    const fetchImpl = scriptedFetch(
      respond(500),
      respond(500),
      respond(500),
      respond(500)
    )
    await expect(
      makeClient(fetchImpl).setSettings('cypress_docs_tmp', {})
    ).rejects.toBeInstanceOf(AlgoliaError)
    expect(writeCalls(fetchImpl)).toHaveLength(4)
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
      truncated(),
      truncated(),
      truncated(),
      truncated()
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
