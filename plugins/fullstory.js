// Only production builds with FULLSTORY_ORG_ID get the snippet, so dev-server
// visits stay out of Fullstory and a build without an org ID, such as a CI
// build, doesn't load fs.js for an org that doesn't exist.
//
// The snippet is SnippetSrc from @fullstory/snippet@2.1.0, copied verbatim. To
// upgrade, replace it with the new version's SnippetSrc rather than editing the
// minified code. JSON.stringify fills its $FS_*$ placeholders so each value
// lands as a quoted, escaped string literal.

const FULLSTORY_HOST = 'fullstory.com'
const FULLSTORY_SCRIPT = 'edge.fullstory.com/s/fs.js'
const FULLSTORY_NAMESPACE = 'FS'
// Dispatched on window when the consent gate restarts capture. Keep in step
// with RESTART_EVENT in fullstory-client.js.
const RESTART_EVENT = 'fullstory:restarted'

// Capture follows the visitor's Osano Analytics choice, including a change
// mid-session: Osano's own script blocking only takes effect on the next page
// load, so without this, fs.js keeps recording after a visitor declines. When
// osano.js is blocked (by an ad blocker, for example) there's no consent to
// read, so capture never starts.
//
// Cypress Cloud sets a cy_impersonating cookie (cy_impersonating_<env> outside
// production) on the shared .cypress.io domain while staff impersonate a
// customer, and nothing is captured while it's present.
const consentGate = `
(function () {
  var fs = window[${JSON.stringify(FULLSTORY_NAMESPACE)}];
  // _v is only set when the snippet installed itself rather than backing off
  // from another script's global of the same name.
  if (!fs || !fs._v) return;
  fs('init', { env: { captureOnStartup: false } });
  var cm = window.Osano && window.Osano.cm;
  if (!cm || !cm.addEventListener || !cm.getConsent) return;
  var state = 'waiting';
  function impersonating() {
    var cookie = (window.document && window.document.cookie) || '';
    return /(?:^|;\\s*)cy_impersonating[^=;]*=/.test(cookie);
  }
  function apply(consent) {
    var granted =
      !!consent && consent.ANALYTICS === 'ACCEPT' && !impersonating();
    if (granted && state === 'waiting') {
      fs('start');
      state = 'capturing';
    } else if (granted && state === 'stopped') {
      fs('restart');
      state = 'capturing';
      // A restart begins a new session without the page properties sent on
      // load. fullstory-client.js listens and sends them again.
      if (window.dispatchEvent && window.CustomEvent) {
        window.dispatchEvent(new window.CustomEvent(${JSON.stringify(RESTART_EVENT)}));
      }
    } else if (!granted && state === 'capturing') {
      fs('shutdown');
      state = 'stopped';
    }
  }
  cm.addEventListener('osano-cm-consent-saved', apply);
  apply(cm.getConsent());
  // Impersonation starts in Cloud, in another tab, so it never fires an Osano
  // event here. Rechecking when this tab is shown or focused again shuts
  // capture down as soon as the staff member comes back to it.
  function recheck() {
    apply(cm.getConsent());
  }
  if (window.document && window.document.addEventListener) {
    window.document.addEventListener('visibilitychange', recheck);
  }
  if (window.addEventListener) window.addEventListener('focus', recheck);
})();
`

module.exports = async function fullStory({ context, options }) {
  const isProd = process.env.NODE_ENV === 'production'
  const orgId = process.env.FULLSTORY_ORG_ID
  return {
    name: 'docusaurus-plugin-fullstory',
    // Registered with or without an org ID so the CI build can test it with a
    // stubbed window.FS. Without window.FS it does nothing.
    getClientModules() {
      return isProd ? [require.resolve('./fullstory-client.js')] : []
    },
    injectHtmlTags({ content }) {
      if (!isProd || !orgId) {
        return {}
      }
      return {
        headTags: [
          {
            tagName: 'script',
            innerHTML: `
!function(m,n,e,t,l,o,g,y){var u,a,f=function(h){
return!(h in m)||(m.console&&m.console.log&&m.console.log("FullStory namespace conflict. Please use a different namespace."),!1)}(l)
;f&&(g=m[l]=function(){var b=function(b,d,j,r){r=r||2;var i,c=/Async$/;return c.test(b)&&(b=b.replace(c,""),
"function"==typeof Promise)?new Promise((function(i,c){h(b,d,j,i,c,r)})):h(b,d,j,i,i,r)};function h(h,d,j,r,i,c){
return b._api?b._api(h,d,j,r,i,c):(b.q&&b.q.push([h,d,j,r,i,c]),null)}return b.q=[],b}(),y=function(b){function h(h){
"function"==typeof h[4]&&h[4](new Error(b))}var d=g.q;if(d){for(var j=0;j<d.length;j++)h(d[j]);d.length=0,d.push=h}},function(){
var b="script",d=n.createElement(b);d.async=!0,d.crossOrigin="anonymous",d.src="https://"+t+"?org="+o,d.setAttribute("data-fs-namespace",l),
d.onerror=function(){y("Error loading "+t)};var c=n.getElementsByTagName(b)[0]
;c&&c.parentNode?c.parentNode.insertBefore(d,c):n.head.appendChild(d)}(),function(){function b(){}function h(b,h,d){g(b,h,d,1)}function d(b,d,j){
h("setProperties",{type:b,properties:d},j)}function j(b,h){d("user",b,h)}function r(b,h,d){j({uid:b},d),h&&j(h,d)}g.identify=r,g.setUserVars=j,
g.identifyAccount=b,g.clearUserCookie=b,g.setVars=d,g.event=function(b,d,j){h("trackEvent",{name:b,properties:d},j)},g.anonymize=function(){r(!1)
},g.shutdown=function(){h("shutdown")},g.restart=function(){h("restart")},g.log=function(b,d){h("log",{level:b,msg:d})},g.consent=function(b){
h("setIdentity",{consent:!arguments.length||b})}}(),u="fetch",a="XMLHttpRequest",g._w={},g._w[a]=m[a],g._w[u]=m[u],m[u]&&(m[u]=function(){
return g._w[u].apply(this,arguments)}),g("init",{env:{orgId:o,host:e,script:t}}),g._v="2.1.0")
}(window,document,${JSON.stringify(FULLSTORY_HOST)},${JSON.stringify(FULLSTORY_SCRIPT)},${JSON.stringify(FULLSTORY_NAMESPACE)},${JSON.stringify(orgId)});
`,
          },
          {
            tagName: 'script',
            innerHTML: consentGate,
          },
        ],
      }
    },
  }
}

// Exported for standalone testing.
module.exports.consentGate = consentGate
