import globalData from '@generated/globalData'
import sectionTitles from '@site/src/sectionTitles'

const {
  DEFAULT_SECTION_NAME,
  SECTION_NAME,
  productForDocId,
  titleSuffixForUrl,
} = sectionTitles

const withoutTrailingSlash = (path) => path.replace(/(.)\/$/, '$1')

// The docs plugin's global data, already in every page's bundle, pairs each
// doc's URL with its id, which keeps the source folder the product comes from.
const docIdByPath = new Map(
  Object.values(globalData['docusaurus-plugin-content-docs'] || {})
    .flatMap((plugin) => plugin.versions)
    .flatMap((version) => version.docs)
    .map((doc) => [withoutTrailingSlash(doc.path), doc.id])
)

function productForPath(pathname) {
  const docId = docIdByPath.get(withoutTrailingSlash(pathname))
  return docId === undefined ? undefined : productForDocId(docId)
}

function pageProperties(pathname) {
  const section = pathname.replace(/^\//, '').split('/')[0]
  const suffix = ` | ${titleSuffixForUrl(pathname)}`
  const title = document.title
  const docTitle = title.endsWith(suffix)
    ? title.slice(0, -suffix.length)
    : title
  // The section prefix keeps pages that share a title, in different
  // sections, apart as separate Fullstory Pages.
  const sectionName = SECTION_NAME[section] || DEFAULT_SECTION_NAME
  const product = productForPath(pathname)
  return {
    pageName: `${sectionName}: ${docTitle}`,
    section: section || '(none)',
    docTitle,
    // www.cypress.io sends the same two properties, so one funnel can follow a
    // reader across both sites and into Cypress Cloud.
    pageType: 'docs',
    ...(product && { product }),
  }
}

// onRouteDidUpdate runs in a layout effect, before react-helmet-async writes
// the new <title> in a requestAnimationFrame of its own, so reading it straight
// away gives the previous page's title. Helmet cancels and re-requests that
// frame whenever the head changes again, and the second frame leaves room for
// a change that lands after this one was requested.
function afterTitleUpdate(callback) {
  requestAnimationFrame(() => requestAnimationFrame(callback))
}

function sendPageProperties(pathname) {
  afterTitleUpdate(() => {
    // A second navigation before the frames ran sends its own properties.
    if (window.location.pathname !== pathname) return
    if (typeof window.FS !== 'function') return
    window.FS('setProperties', {
      type: 'page',
      properties: pageProperties(pathname),
    })
  })
}

export function onRouteDidUpdate({ location, previousLocation }) {
  if (typeof window.FS !== 'function') return
  if (previousLocation && previousLocation.pathname === location.pathname) {
    return
  }
  sendPageProperties(location.pathname)
}

// The consent gate in fullstory.js restarts capture after a visitor withdraws
// and renews Analytics consent. The new session has no page properties until
// the next navigation, so send the current page's again. Keep the event name
// in step with RESTART_EVENT in fullstory.js.
const RESTART_EVENT = 'fullstory:restarted'
if (typeof window !== 'undefined') {
  window.addEventListener(RESTART_EVENT, () =>
    sendPageProperties(window.location.pathname)
  )
}
