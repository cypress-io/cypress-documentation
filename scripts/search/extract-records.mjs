import crypto from 'node:crypto'
import * as cheerio from 'cheerio'

export const HEADING_LEVELS = ['lvl1', 'lvl2', 'lvl3', 'lvl4', 'lvl5', 'lvl6']
const ALL_LEVELS = ['lvl0', ...HEADING_LEVELS]

// The DocSearch frontend ranks by `weight.level` after relevance, so a heading
// match outranks body text that mentions the same words.
export const LEVEL_WEIGHT = {
  lvl0: 100,
  lvl1: 90,
  lvl2: 80,
  lvl3: 70,
  lvl4: 60,
  lvl5: 50,
  lvl6: 40,
  content: 0,
}

// Algolia rejects records over 10 KB. Content this long is a code-heavy list
// item or table cell, where the opening is what a reader recognizes anyway.
export const MAX_CONTENT_LENGTH = 3000

// A heading is copied into every record under it, so a long one, such as a
// reference-table cell holding a paragraph, would repeat in each.
export const MAX_HEADING_LENGTH = 300

// Removed before extraction, on top of `selectors_exclude` in config.json.
// `.hash-link` is the zero-width "#" Docusaurus appends to every heading, and
// code blocks are left out of the body text that list items and table cells
// would otherwise swallow whole. Tab labels and breadcrumbs are `li` elements
// inside the article that read as one-word junk results ("npm", "API").
// Screen-reader-only text, such as "(opens in a new tab)" on every external
// link, isn't on screen, so it would show up in results as noise; the site's
// components hide it with a CSS-module class named `srOnly`.
const ALWAYS_EXCLUDE = [
  '.hash-link',
  '[class^="srOnly_"]',
  '[class*=" srOnly_"]',
  '[role="tablist"]',
  '.theme-doc-breadcrumbs',
  'script',
  'style',
  'noscript',
  'svg',
  'pre',
  '.theme-code-block',
  'button',
]

const HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])

// Elements that break a line when rendered, so their text needs a space
// between it and its neighbors. Inline elements such as `code` and `a` join
// their neighbors as written ("`cypress run`," stays "cypress run,").
const BLOCK_TAGS = new Set([
  ...HEADING_TAGS,
  'address',
  'blockquote',
  'br',
  'dd',
  'details',
  'div',
  'dl',
  'dt',
  'figcaption',
  'figure',
  'hr',
  'li',
  'ol',
  'p',
  'section',
  'summary',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
])

/**
 * Collapses whitespace, drops zero-width characters, and trims any of the
 * characters in `stripChars` from both ends, leaving them alone in between.
 *
 * @param {string} text
 * @param {string} [stripChars]
 * @returns {string}
 */
export const cleanText = (text, stripChars = ' ') => {
  let result = String(text ?? '')
    .replace(/[\u200b\u200c\u200d\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const chars = new Set(stripChars)
  let start = 0
  let end = result.length
  while (start < end && chars.has(result[start])) start++
  while (end > start && chars.has(result[end - 1])) end--
  return result.slice(start, end)
}

/**
 * Truncates at a word boundary and marks the cut with an ellipsis.
 *
 * @param {string} text
 * @param {number} max
 * @returns {string}
 */
export const truncate = (text, max = MAX_CONTENT_LENGTH) => {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const lastSpace = cut.lastIndexOf(' ')
  return `${lastSpace > max * 0.8 ? cut.slice(0, lastSpace) : cut}…`
}

/**
 * Text of an element, leaving out any descendant that was matched as a record
 * of its own, so a list item doesn't repeat the nested list items under it.
 *
 * @param {import('domhandler').AnyNode} node
 * @param {Map<import('domhandler').AnyNode, string>} matched
 * @returns {string}
 */
const ownText = (node, matched) => {
  let text = ''
  for (const child of node.children ?? []) {
    if (child.type === 'text') {
      text += child.data
    } else if (child.type === 'tag' && !matched.has(child)) {
      const inner = ownText(child, matched)
      text += BLOCK_TAGS.has(child.name) ? ` ${inner} ` : inner
    }
  }
  return text
}

/**
 * Turns one built HTML page into DocSearch v3 records.
 *
 * Every element matched by a `selectors` entry becomes a record, walked in
 * document order: a heading level opens a new section (clearing the deeper
 * levels), and a `text` match becomes a `content` record filed under the
 * headings above it. A level set by something other than a heading, such as
 * the first cell of a reference-table row, lasts only until the walk leaves
 * that table. The headings the table's rows displaced then come back, so prose
 * after the table is filed under the same headings as prose before it.
 *
 * @param {string} html
 * @param {{ url: string, config: { selectors: Record<string, any>, selectors_exclude?: string[], strip_chars?: string } }} options
 * @returns {Array<Record<string, any>>}
 */
export const extractRecords = (html, { url, config }) => {
  const $ = cheerio.load(html)
  const stripChars = config.strip_chars ?? ' '
  const clean = (text) => cleanText(text, stripChars)

  const meta = (name) =>
    $(`meta[name="docsearch:${name}"]`).attr('content') ?? undefined

  // lvl0 is read before exclusions run, since it lives in the navbar.
  const lvl0Selector = config.selectors.lvl0
  const lvl0 =
    clean($(lvl0Selector.selector).first().text()) ||
    lvl0Selector.default_value ||
    null

  for (const selector of [
    ...ALWAYS_EXCLUDE,
    ...(config.selectors_exclude ?? []),
  ]) {
    $(selector).remove()
  }

  // The first level an element matches wins, so `article td:first-child`
  // (listed under both lvl4 and lvl5) is always lvl4.
  const matched = new Map()
  for (const level of [...HEADING_LEVELS, 'text']) {
    const selector = config.selectors[level]
    if (!selector) continue
    $(typeof selector === 'string' ? selector : selector.selector).each(
      (_, el) => {
        if (!matched.has(el)) matched.set(el, level)
      }
    )
  }

  // A row's only cell matches both `td:first-child` and `td:last-child`. It is
  // the row's content, not a label for content after it.
  for (const [el, level] of matched) {
    if (el.name === 'td' && level !== 'text' && $(el).siblings().length === 0) {
      matched.set(el, 'text')
    }
  }

  const hierarchy = Object.fromEntries(ALL_LEVELS.map((lvl) => [lvl, null]))
  hierarchy.lvl0 = lvl0
  // While the walk is inside a table whose cells set heading levels: that
  // table, and the levels as they were before its first such cell.
  let tableScope = null
  let anchor = null
  // The id of the heading currently open at each level, or null when that
  // heading has none.
  const anchors = {}
  let position = 0
  const records = []

  const urlWithoutAnchor = url
  const base = {
    url_without_anchor: urlWithoutAnchor,
    language: meta('language'),
    version: meta('version'),
    docusaurus_tag: meta('docusaurus_tag'),
  }

  const emit = (type, content) => {
    const radio = Object.fromEntries(ALL_LEVELS.map((lvl) => [lvl, null]))
    if (type !== 'content') radio[type] = hierarchy[type]
    const recordUrl = anchor
      ? `${urlWithoutAnchor}#${anchor}`
      : urlWithoutAnchor
    records.push({
      objectID: crypto
        .createHash('sha1')
        .update(`${urlWithoutAnchor}\u0000${position}`)
        .digest('hex'),
      type,
      hierarchy: { ...hierarchy },
      hierarchy_radio: radio,
      content,
      url: recordUrl,
      anchor,
      weight: { level: LEVEL_WEIGHT[type], page_rank: 0, position },
      ...base,
    })
    position++
  }

  const isInside = (node, container) => {
    for (let p = node.parent; p; p = p.parent) {
      if (p === container) return true
    }
    return false
  }

  $('*').each((_, node) => {
    const level = matched.get(node)
    if (!level) return

    if (tableScope && !isInside(node, tableScope.table)) {
      Object.assign(hierarchy, tableScope.saved)
      tableScope = null
    }

    if (level === 'text') {
      const content = truncate(clean(ownText(node, matched)))
      // A cell holding only "✅" or "—" matches nothing a reader types.
      if (/[\p{L}\p{N}]/u.test(content)) emit('content', content)
      return
    }

    const text = truncate(clean($(node).text()), MAX_HEADING_LENGTH)
    if (!text) return

    const depth = HEADING_LEVELS.indexOf(level)
    const displaced = HEADING_LEVELS.slice(depth)

    if (HEADING_TAGS.has(node.name)) {
      anchors[level] = node.attribs?.id ?? null
      for (const deeper of displaced.slice(1)) delete anchors[deeper]
      // A heading without an id, such as a plugin card's, links to the nearest
      // heading above it that has one. The page title has none, so the intro
      // links to the page itself.
      anchor =
        HEADING_LEVELS.slice(0, depth + 1)
          .reverse()
          .map((lvl) => anchors[lvl])
          .find(Boolean) ?? null
    } else if (!tableScope) {
      const table = $(node).closest('table').get(0)
      if (table) {
        tableScope = {
          table,
          saved: Object.fromEntries(
            displaced.map((lvl) => [lvl, hierarchy[lvl]])
          ),
        }
      }
    }

    hierarchy[level] = text
    for (const deeper of displaced.slice(1)) {
      hierarchy[deeper] = null
    }

    emit(level, null)
  })

  return records
}
