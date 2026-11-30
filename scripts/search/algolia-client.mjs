/**
 * Splits an array into chunks of at most `size` items.
 *
 * @template T
 * @param {T[]} items
 * @param {number} size
 * @returns {T[][]}
 */
export const chunk = (items, size) => {
  const chunks = []
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size))
  }
  return chunks
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Whether another attempt can succeed: a request timeout, rate limiting, or a
 * server error. Any other 4xx means the request itself is wrong.
 *
 * @param {number} status
 */
export const isRetryableStatus = (status) =>
  status === 408 || status === 429 || status >= 500

// Six attempts over the four hosts. With the doubling backoff, the last one
// starts about 31 seconds after the first, enough to ride out a rate limit
// that a host switch alone can't, since a 429 covers the whole application.
export const MAX_ATTEMPTS = 6

// The longest `Retry-After` honored, so a misbehaving header can't stall the
// job.
export const MAX_RETRY_AFTER_MS = 60_000

const DELAY_SECONDS = /^\d+$/

// The IMF-fixdate form of an HTTP-date, which RFC 9110 requires senders to
// use. Matching it exactly keeps `Date.parse`, which reads a date out of
// almost any text with a year in it, from turning junk into a long wait.
const IMF_FIXDATE =
  /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/

/**
 * An HTTP-date in milliseconds since the epoch, or NaN.
 *
 * @param {string | null | undefined} value
 */
const parseHttpDate = (value) =>
  IMF_FIXDATE.test(value?.trim() ?? '') ? Date.parse(value) : NaN

/**
 * The wait a `Retry-After` header asks for, in milliseconds, or 0. The header
 * holds either a whole number of seconds or an HTTP-date to wait until. A date
 * is measured against the response's `Date` header when it has a valid one,
 * since this machine's clock can disagree with the server's.
 *
 * @param {{ headers?: { get?: (name: string) => string | null } }} response
 */
export const retryAfterMs = (response) => {
  const get = (name) => response?.headers?.get?.(name)
  const value = get('retry-after')?.trim() ?? ''

  let ms = NaN
  if (DELAY_SECONDS.test(value)) {
    ms = Number(value) * 1000
  } else {
    const serverNow = parseHttpDate(get('date'))
    ms =
      parseHttpDate(value) -
      (Number.isFinite(serverNow) ? serverNow : Date.now())
  }
  if (!Number.isFinite(ms) || ms <= 0) return 0
  return Math.min(ms, MAX_RETRY_AFTER_MS)
}

export class AlgoliaError extends Error {
  constructor(message, status) {
    super(message)
    this.name = 'AlgoliaError'
    this.status = status
  }
}

export class AlgoliaClient {
  /**
   * @param {string} algoliaIndex
   * @param {string} apiKey
   * @param {string} applicationId
   * @param {typeof fetch} [fetchImpl] - injectable fetch, overridden in tests
   *   to avoid real network calls.
   * @param {{ retryDelayMs?: number, pollIntervalMs?: number, taskTimeoutMs?: number, requestTimeoutMs?: number }} [options]
   */
  constructor(
    algoliaIndex,
    apiKey,
    applicationId,
    fetchImpl = globalThis.fetch,
    options = {}
  ) {
    if (!algoliaIndex) {
      throw new Error('Missing Algolia index name!')
    }
    if (!apiKey) {
      throw new Error('Missing Algolia API Key!')
    }
    if (!applicationId) {
      throw new Error('Missing Algolia Application ID!')
    }
    // Checked here because `_request` retries anything its fetch call throws,
    // so a missing fetch would otherwise fail only after every attempt.
    if (typeof fetchImpl !== 'function') {
      throw new Error('Missing fetch implementation!')
    }
    this._ALGOLIA_INDEX = algoliaIndex
    this._API_KEY = apiKey
    this._APPLICATION_ID = applicationId
    // Called through a wrapper so the client is never `this` for the fetch,
    // which keeps an injected fetch that checks its receiver working.
    this._fetch = (url, init) => fetchImpl(url, init)
    this._retryDelayMs = options.retryDelayMs ?? 1000
    this._pollIntervalMs = options.pollIntervalMs ?? 1000
    this._taskTimeoutMs = options.taskTimeoutMs ?? 10 * 60 * 1000
    // Long enough for a 1,000-record batch upload; a host that takes longer
    // is treated as down and the next one is tried.
    this._requestTimeoutMs = options.requestTimeoutMs ?? 60 * 1000
  }

  /**
   * Algolia's documented host order: the primary host first, then the three
   * algolianet.com fallbacks, which serve both reads and writes.
   *
   * @param {'read' | 'write'} kind
   */
  _hosts = (kind) => {
    const app = this._APPLICATION_ID
    const primary =
      kind === 'read' ? `${app}-dsn.algolia.net` : `${app}.algolia.net`
    return [
      primary,
      `${app}-1.algolianet.com`,
      `${app}-2.algolianet.com`,
      `${app}-3.algolianet.com`,
    ]
  }

  /**
   * Sends one REST call. A network error, a timeout, a success whose body
   * isn't JSON, or a retryable status moves on to the next host, cycling
   * through them, after a backoff that doubles each time, or after the wait a
   * `Retry-After` header asks for when that is longer. Any other 4xx throws at
   * once.
   *
   * A write retried after a lost response may already have been applied, so
   * with `goneAfterRetry` a 404 on a retry resolves to `{ goneAfterRetry:
   * true }` instead of throwing: the first attempt removed what the retry
   * looked for.
   *
   * @param {string} method
   * @param {string} path - starts with `/1/`
   * @param {{ body?: unknown, kind?: 'read' | 'write', goneAfterRetry?: boolean }} [options]
   */
  _request = async (
    method,
    path,
    { body, kind = 'write', goneAfterRetry = false } = {}
  ) => {
    const hosts = this._hosts(kind)
    let lastError
    let minimumWaitMs = 0
    for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
      if (attempt > 0) {
        await sleep(
          Math.max(this._retryDelayMs * 2 ** (attempt - 1), minimumWaitMs)
        )
      }
      minimumWaitMs = 0

      let response
      let data
      try {
        response = await this._fetch(
          `https://${hosts[attempt % hosts.length]}${path}`,
          {
            method,
            headers: {
              'Content-Type': 'application/json',
              'X-Algolia-API-Key': this._API_KEY,
              'X-Algolia-Application-Id': this._APPLICATION_ID,
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            signal: AbortSignal.timeout(this._requestTimeoutMs),
          }
        )
        data = await response.json().catch(() => undefined)
      } catch (error) {
        lastError = error
        continue
      }

      if (response.ok) {
        if (data !== undefined) return data
        // A success whose body was cut off or isn't JSON says nothing about
        // the result, so it counts as a failed attempt rather than as `{}`.
        lastError = new AlgoliaError(
          `Algolia ${method} ${path} returned ${response.status} with a body that isn't JSON`,
          response.status
        )
        continue
      }
      if (goneAfterRetry && attempt > 0 && response.status === 404) {
        return { goneAfterRetry: true }
      }

      const error = new AlgoliaError(
        `Algolia ${method} ${path} failed with ${response.status}: ${data?.message ?? 'no message'}`,
        response.status
      )
      if (!isRetryableStatus(response.status)) throw error
      lastError = error
      minimumWaitMs = retryAfterMs(response)
    }
    throw lastError
  }

  _indexPath = (indexName) => `/1/indexes/${encodeURIComponent(indexName)}`

  /**
   * The number of records in an index, or null when the index doesn't exist.
   *
   * @param {string} indexName
   * @returns {Promise<number | null>}
   */
  findEntriesForIndex = async (indexName) => {
    const data = await this._request('GET', '/1/indexes', { kind: 'read' })
    // A null result turns off the rebuild's drop check, so it has to mean the
    // index is really absent, not that the list couldn't be read.
    if (!Array.isArray(data?.items)) {
      throw new AlgoliaError('Algolia GET /1/indexes returned no index list')
    }
    const index = data.items.find((entry) => entry.name === indexName)
    return index ? index.entries : null
  }

  /**
   * Polls until Algolia reports the task as published.
   *
   * @param {string} indexName
   * @param {number} taskID
   */
  waitForTask = async (indexName, taskID) => {
    const deadline = Date.now() + this._taskTimeoutMs
    for (;;) {
      const { status } = await this._request(
        'GET',
        `${this._indexPath(indexName)}/task/${taskID}`,
        { kind: 'read' }
      )
      if (status === 'published') return
      if (Date.now() > deadline) {
        throw new Error(
          `Timed out waiting for Algolia task ${taskID} on ${indexName}`
        )
      }
      await sleep(this._pollIntervalMs)
    }
  }

  /**
   * Deletes an index, treating one that doesn't exist as already deleted.
   *
   * @param {string} indexName
   */
  deleteIndex = async (indexName) => {
    try {
      const { taskID } = await this._request(
        'DELETE',
        this._indexPath(indexName)
      )
      await this.waitForTask(indexName, taskID)
    } catch (error) {
      if (error instanceof AlgoliaError && error.status === 404) return
      throw error
    }
  }

  /**
   * @param {string} indexName
   * @param {Record<string, unknown>} settings
   */
  setSettings = async (indexName, settings) => {
    const { taskID } = await this._request(
      'PUT',
      `${this._indexPath(indexName)}/settings`,
      { body: settings }
    )
    await this.waitForTask(indexName, taskID)
  }

  /**
   * Replaces every synonym on the index with the given ones.
   *
   * @param {string} indexName
   * @param {Array<Record<string, unknown>>} synonyms
   */
  replaceSynonyms = async (indexName, synonyms) => {
    const { taskID } = await this._request(
      'POST',
      `${this._indexPath(indexName)}/synonyms/batch?replaceExistingSynonyms=true`,
      { body: synonyms }
    )
    await this.waitForTask(indexName, taskID)
  }

  /**
   * Replaces every query rule on the index with the given ones.
   *
   * @param {string} indexName
   * @param {Array<Record<string, unknown>>} rules
   */
  replaceRules = async (indexName, rules) => {
    const { taskID } = await this._request(
      'POST',
      `${this._indexPath(indexName)}/rules/batch?clearExistingRules=true`,
      { body: rules }
    )
    await this.waitForTask(indexName, taskID)
  }

  /**
   * Adds records in batches and waits until every batch is searchable.
   *
   * @param {string} indexName
   * @param {Array<Record<string, unknown>>} objects
   * @param {number} [batchSize]
   */
  addObjects = async (indexName, objects, batchSize = 1000) => {
    const taskIDs = []
    for (const batch of chunk(objects, batchSize)) {
      const { taskID } = await this._request(
        'POST',
        `${this._indexPath(indexName)}/batch`,
        {
          body: {
            requests: batch.map((body) => ({ action: 'addObject', body })),
          },
        }
      )
      taskIDs.push(taskID)
    }
    for (const taskID of taskIDs) {
      await this.waitForTask(indexName, taskID)
    }
  }

  /**
   * Renames `source` to `destination` in one step, replacing the destination's
   * records, settings, synonyms, and rules with the source's. Searches see the
   * old index until the move lands and the new one after, never a mix.
   *
   * @param {string} source
   * @param {string} destination
   */
  moveIndex = async (source, destination) => {
    const result = await this._request(
      'POST',
      `${this._indexPath(source)}/operation`,
      { body: { operation: 'move', destination }, goneAfterRetry: true }
    )
    // A retry that finds no source means the first attempt already moved it.
    // There is no task left to wait on; the caller checks the destination.
    if (result.goneAfterRetry) return
    try {
      await this.waitForTask(source, result.taskID)
    } catch (error) {
      // The move deletes the source, so a 404 while polling its task means
      // the move has landed. The caller checks the destination either way.
      if (error instanceof AlgoliaError && error.status === 404) return
      throw error
    }
  }
}
