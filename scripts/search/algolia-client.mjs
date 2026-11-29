/**
 * Finds the entry count for a named index within the list Algolia returns from
 * its `/1/indexes` endpoint. Kept as a standalone pure function so the
 * selection/validation logic can be unit tested without a network call.
 *
 * @param {Array<{ name: string, entries: number }>} indices
 * @param {string} indexName
 * @returns {number} number of entries for the given index name
 */
export const selectIndexEntries = (indices, indexName) => {
  if (!Array.isArray(indices)) {
    throw new Error('Expected an array of indices from Algolia')
  }
  const index = indices.find((entry) => entry.name === indexName)
  if (!index) {
    throw new Error(`Algolia index not found with name: ${indexName}`)
  }
  return index.entries
}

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
   * @param {{ retryDelayMs?: number, pollIntervalMs?: number, taskTimeoutMs?: number }} [options]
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
    this._ALGOLIA_INDEX = algoliaIndex
    this._API_KEY = apiKey
    this._APPLICATION_ID = applicationId
    this._fetch = fetchImpl
    this._retryDelayMs = options.retryDelayMs ?? 1000
    this._pollIntervalMs = options.pollIntervalMs ?? 1000
    this._taskTimeoutMs = options.taskTimeoutMs ?? 10 * 60 * 1000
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
   * Sends one REST call, moving to the next host on a network error or a 5xx,
   * and throwing at once on a 4xx, which no retry fixes.
   *
   * @param {string} method
   * @param {string} path - starts with `/1/`
   * @param {{ body?: unknown, kind?: 'read' | 'write' }} [options]
   */
  _request = async (method, path, { body, kind = 'write' } = {}) => {
    let lastError
    for (const host of this._hosts(kind)) {
      let response
      try {
        response = await this._fetch(`https://${host}${path}`, {
          method,
          headers: {
            'Content-Type': 'application/json',
            'X-Algolia-API-Key': this._API_KEY,
            'X-Algolia-Application-Id': this._APPLICATION_ID,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
        })
      } catch (error) {
        lastError = error
        await sleep(this._retryDelayMs)
        continue
      }

      const data = await response.json().catch(() => ({}))
      if (response.ok) return data

      const message = `Algolia ${method} ${path} failed with ${response.status}: ${data?.message ?? 'no message'}`
      if (response.status >= 500) {
        lastError = new AlgoliaError(message, response.status)
        await sleep(this._retryDelayMs)
        continue
      }
      throw new AlgoliaError(message, response.status)
    }
    throw lastError
  }

  _indexPath = (indexName) => `/1/indexes/${encodeURIComponent(indexName)}`

  /**
   * @param {string} indexName - Name of index to query for entries count
   * @returns number of entries for given index name
   */
  getEntriesForIndex = async (indexName) => {
    if (!indexName) {
      throw new Error('indexName is required when calling getEntriesForIndex')
    }
    const data = await this._request('GET', '/1/indexes', { kind: 'read' })
    return selectIndexEntries(data.items, indexName)
  }

  /**
   * Like getEntriesForIndex, but null when the index doesn't exist yet.
   *
   * @param {string} indexName
   * @returns {Promise<number | null>}
   */
  findEntriesForIndex = async (indexName) => {
    const data = await this._request('GET', '/1/indexes', { kind: 'read' })
    const index = (data.items ?? []).find((entry) => entry.name === indexName)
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
    const { taskID } = await this._request(
      'POST',
      `${this._indexPath(source)}/operation`,
      { body: { operation: 'move', destination } }
    )
    await this.waitForTask(source, taskID)
  }
}
