import { describe, expect, it } from 'vitest'
import config from './config.json' with { type: 'json' }
import { cleanText, extractRecords, truncate } from './extract-records.mjs'

const URL = 'https://docs.cypress.io/api/commands/intercept'

const page = (article) => `<!doctype html>
<html><head>
<meta name="docsearch:language" content="en">
<meta name="docsearch:version" content="current">
<meta name="docsearch:docusaurus_tag" content="docs-default-current">
</head><body>
<nav><a class="navbar__item navbar__link navbar__link--active" href="/api/table-of-contents">API</a></nav>
<article>
<nav class="theme-doc-breadcrumbs"><ul><li>API</li><li>intercept</li></ul></nav>
${article}
</article>
<div class="theme-doc-toc-desktop"><ul><li>Not indexed</li></ul></div>
</body></html>`

const heading = (tag, id, html) =>
  `<${tag} class="anchor" id="${id}">${html}<a href="#${id}" class="hash-link">​</a></${tag}>`

const extract = (article) => extractRecords(page(article), { url: URL, config })

describe('cleanText', () => {
  it('collapses whitespace and strips zero-width characters', () => {
    expect(cleanText('  Notes ​\n  more ')).toBe('Notes more')
  })

  it('trims strip_chars from both ends only', () => {
    expect(cleanText('# cy.visit() ;', ' .,;:#')).toBe('cy.visit()')
  })
})

describe('truncate', () => {
  it('leaves short text alone', () => {
    expect(truncate('short', 10)).toBe('short')
  })

  it('cuts long text at a word boundary', () => {
    expect(truncate('alpha beta gamma delta', 18)).toBe('alpha beta gamma…')
  })
})

describe('extractRecords', () => {
  it('files content under the headings above it, with the heading anchor', () => {
    const records = extract(`
      <header><h1>intercept</h1></header>
      <p>Spy and stub network requests.</p>
      ${heading('h2', 'cyintercept-and-service-worker-responses', '<code>cy.intercept()</code> and service worker responses')}
      <p>A service worker answers some requests itself.</p>
    `)

    expect(records.map((r) => r.type)).toEqual([
      'lvl1',
      'content',
      'lvl2',
      'content',
    ])

    const last = records[3]
    expect(last.hierarchy).toMatchObject({
      lvl0: 'API',
      lvl1: 'intercept',
      lvl2: 'cy.intercept() and service worker responses',
      lvl3: null,
    })
    expect(last.content).toBe('A service worker answers some requests itself')
    expect(last.url).toBe(`${URL}#cyintercept-and-service-worker-responses`)
    expect(last.url_without_anchor).toBe(URL)
    expect(last).toMatchObject({
      language: 'en',
      version: 'current',
      docusaurus_tag: 'docs-default-current',
    })
  })

  it('links the page title and its intro to the page itself', () => {
    const [title, intro] = extract('<h1>intercept</h1><p>Intro.</p>')
    expect(title.url).toBe(URL)
    expect(title.anchor).toBeNull()
    expect(intro.url).toBe(URL)
  })

  it('sets hierarchy_radio to the record’s own level only', () => {
    const [, h2] = extract(
      `<h1>intercept</h1>${heading('h2', 'Usage', 'Usage')}`
    )
    expect(h2.hierarchy_radio).toEqual({
      lvl0: null,
      lvl1: null,
      lvl2: 'Usage',
      lvl3: null,
      lvl4: null,
      lvl5: null,
      lvl6: null,
    })
    expect(h2.weight.level).toBe(80)
  })

  it('clears deeper levels when a shallower heading opens', () => {
    const records = extract(`
      <h1>intercept</h1>
      ${heading('h2', 'A', 'A')}
      ${heading('h3', 'A-1', 'A 1')}
      ${heading('h2', 'B', 'B')}
      <p>Under B.</p>
    `)
    expect(records.at(-1).hierarchy).toMatchObject({ lvl2: 'B', lvl3: null })
    expect(records.at(-1).anchor).toBe('B')
  })

  it('links a heading without an id to the nearest heading above that has one', () => {
    const records = extract(`
      <h1>x</h1>
      ${heading('h2', 'frameworks', 'Frameworks')}
      ${heading('h3', 'first', 'First')}
      <h3>Card without an id</h3>
      <p>About the card.</p>
    `)
    const card = records.find((r) => r.hierarchy.lvl3 === 'Card without an id')
    expect(card.url).toBe(`${URL}#frameworks`)
    expect(records.at(-1).url).toBe(`${URL}#frameworks`)
  })

  it('leaves screen-reader-only text out of headings and content', () => {
    const records = extract(`
      <h1>x</h1>
      <h3><a href="https://github.com">Nx<span class="srOnly_DV_h"> (opens in a new tab)</span></a></h3>
      <p>See <a href="https://npmjs.com">the package<span class="card srOnly_x1"> (opens in a new tab)</span></a>.</p>
    `)
    expect(records[1].hierarchy.lvl3).toBe('Nx')
    expect(records[2].content).toBe('See the package')
  })

  it('removes the zero-width hash-link from heading text', () => {
    const [, h2] = extract(`<h1>x</h1>${heading('h2', 'Notes', 'Notes')}`)
    expect(h2.hierarchy.lvl2).toBe('Notes')
  })

  it('scopes a table-row level to its table', () => {
    const records = extract(`
      <h1>intercept</h1>
      ${heading('h3', 'options', 'options')}
      <table><tbody>
        <tr><td>log</td><td>Displays the command in the Command log.</td></tr>
      </tbody></table>
      <p>After the table.</p>
    `)
    const row = records.find((r) => r.type === 'lvl4')
    expect(row.hierarchy.lvl4).toBe('log')
    expect(row.anchor).toBe('options')

    const cell = records.find((r) => r.content?.startsWith('Displays'))
    expect(cell.hierarchy.lvl4).toBe('log')

    const after = records.at(-1)
    expect(after.content).toBe('After the table')
    expect(after.hierarchy.lvl4).toBeNull()
  })

  it('puts back the headings a table displaced once the table ends', () => {
    const records = extract(`
      <h1>intercept</h1>
      ${heading('h3', 'opts', 'Options')}
      ${heading('h4', 'sub', 'Sub')}
      ${heading('h5', 'deeper', 'Deeper')}
      <p>Before the table.</p>
      <table><tbody>
        <tr><td>key</td><td>First row.</td></tr>
        <tr><td>other</td><td>Second row.</td></tr>
      </tbody></table>
      <p>After the table.</p>
    `)

    const second = records.find((r) => r.content === 'Second row')
    expect(second.hierarchy).toMatchObject({ lvl4: 'other', lvl5: null })

    const before = records.find((r) => r.content === 'Before the table')
    const after = records.find((r) => r.content === 'After the table')
    expect(after.hierarchy).toEqual(before.hierarchy)
    expect(after.hierarchy).toMatchObject({
      lvl3: 'Options',
      lvl4: 'Sub',
      lvl5: 'Deeper',
    })
    expect(after.url).toBe(`${URL}#deeper`)
  })

  it('lets a heading after a table replace the restored ones', () => {
    const records = extract(`
      <h1>x</h1>
      ${heading('h4', 'sub', 'Sub')}
      <table><tbody><tr><td>key</td><td>Row.</td></tr></tbody></table>
      ${heading('h3', 'next', 'Next')}
      <p>Under next.</p>
    `)
    expect(records.at(-1).hierarchy).toMatchObject({ lvl3: 'Next', lvl4: null })
  })

  it('joins inline elements to their neighbors and spaces block elements', () => {
    const records = extract(`
      <h1>x</h1>
      <p>Run <code>cypress run</code>, then <a href="/a">open</a> it.</p>
      <table><tbody><tr><td>a</td><td><span>First</span><div>Second</div></td></tr></tbody></table>
    `)
    const contents = records.map((r) => r.content).filter(Boolean)
    expect(contents).toContain('Run cypress run, then open it')
    expect(contents).toContain('First Second')
  })

  it('does not repeat nested list items in the parent item', () => {
    const records = extract(`
      <h1>x</h1>
      <ul><li>Parent item<ul><li>Child item</li></ul></li></ul>
    `)
    expect(
      records.filter((r) => r.type === 'content').map((r) => r.content)
    ).toEqual(['Parent item', 'Child item'])
  })

  it('leaves out code blocks, tab labels, breadcrumbs, and the table of contents', () => {
    const records = extract(`
      <h1>x</h1>
      <ul role="tablist"><li role="tab">npm</li></ul>
      <ul><li>Run it:<div class="theme-code-block"><pre><code>npm i</code></pre><button>Copy</button></div></li></ul>
    `)
    const contents = records.map((r) => r.content).filter(Boolean)
    expect(contents).toEqual(['Run it'])
  })

  it('skips content with no letters or digits, such as a lone checkmark', () => {
    const records = extract(`
      <h1>x</h1>
      <table><tbody><tr><td>Retries</td><td>✅</td></tr></tbody></table>
    `)
    expect(records.map((r) => r.type)).toEqual(['lvl1', 'lvl4'])
  })

  it('falls back to the default lvl0 when no navbar item is active', () => {
    const html = page('<h1>x</h1>').replace('navbar__link--active', '')
    const [record] = extractRecords(html, { url: URL, config })
    expect(record.hierarchy.lvl0).toBe('Docs')
  })

  it('gives every record a unique objectID', () => {
    const records = extract('<h1>x</h1><p>a</p><p>a</p>')
    expect(new Set(records.map((r) => r.objectID)).size).toBe(records.length)
  })

  it('indexes the only cell in a row as content, not as a heading', () => {
    const records = extract(`
      <h1>x</h1>
      ${heading('h2', 'chainers', 'Chainers')}
      <table><tbody><tr><td>Use should to chain assertions.</td></tr></tbody></table>
    `)
    const cell = records.at(-1)
    expect(cell.type).toBe('content')
    expect(cell.content).toBe('Use should to chain assertions')
    expect(cell.hierarchy).toMatchObject({ lvl2: 'Chainers', lvl4: null })
  })

  it('caps a very long heading, since every record under it repeats it', () => {
    const [title, content] = extract(
      `<h1>${'word '.repeat(200)}</h1><p>Body.</p>`
    )
    expect(title.hierarchy.lvl1.length).toBeLessThanOrEqual(301)
    expect(content.hierarchy.lvl1).toBe(title.hierarchy.lvl1)
  })

  it('caps very long content', () => {
    const [, content] = extract(`<h1>x</h1><p>${'word '.repeat(2000)}</p>`)
    expect(content.content.length).toBeLessThanOrEqual(3001)
    expect(content.content.endsWith('…')).toBe(true)
  })
})
