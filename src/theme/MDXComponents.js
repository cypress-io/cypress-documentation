// Import the original mapper
import MDXComponents from '@theme-original/MDXComponents'
import AnatomyOfAnError from '@site/docs/partials/_anatomy-of-an-error.mdx'
import AccessibilityPremiumNote from '@site/docs/partials/_accessibility-premium-note.mdx'
import AttributeFilters from '@site/docs/partials/_attributefilters.mdx'
import AutoCancellationBenefits from '@site/docs/partials/_auto-cancellation-benefits.mdx'
import Badge from '@site/src/components/badge'
import Btn from '@site/src/components/button'
import ComponentOnlyBadge from '@site/src/components/component-only-badge'
import ComponentTestingErrorStates from '@site/docs/partials/_component-testing-error-states.mdx'
import CopyPrompt from '@site/src/components/copy-prompt'
import TestReplayInfo from '@site/docs/partials/_test-replay-info.mdx'
import CookieDefaultDomain from '@site/docs/partials/_cookie-default-domain.mdx'
import CypressConfigFileTabs from '@site/src/components/cypress-config-file-tabs'
import CypressLangTabs from '@site/src/components/cypress-lang-tabs'
import CypressInstallCommands from '@site/docs/partials/_cypress-install-commands.mdx'
import CypressCacheClearCommands from '@site/docs/partials/_cypress-cache-clear-commands.mdx'
import CypressInstallBinaryCommands from '@site/docs/partials/_cypress-install-binary-commands.mdx'
import CypressEnvVsCypressExpose from '@site/docs/partials/_cy-env-vs-cypress-expose.mdx'
import CypressEnvYieldedValueCaution from '@site/docs/partials/_cy-env-yielded-value-caution.mdx'
import CypressEnvAssertDerivedValue from '@site/docs/partials/_cy-env-assert-derived-value.mdx'
import CypressOpenCommands from '@site/docs/partials/_cypress-open-commands.mdx'
import CypressRunCommands from '@site/docs/partials/_cypress-run-commands.mdx'
import CypressCommandTabs from '@site/src/components/cypress-command-tabs'
import PackageManagerTabs from '@site/src/components/package-manager-tabs'
import DefaultSelectorPriority from '@site/docs/partials/_default-selector-priority.mdx'
import DocsImage from '@site/src/components/docs-image'
import DocsVideo from '@site/src/components/docs-video'
import DocumentDomainWorkaround from '@site/docs/partials/_document-domain-workaround.mdx'
import ForceHttp1Deprecation from '@site/docs/partials/_force-http1-deprecation.mdx'
import E2EOnlyBadge from '@site/src/components/e2e-only-badge'
import E2EOrCtTabs from '@site/src/components/e2e-or-ct-tabs'
import VueSyntaxTabs from '@site/src/components/vue-syntax-tabs'
import AssertionRetryBoundaries from '@site/docs/partials/_assertion-retry-boundaries.mdx'
import HeaderAssertions from '@site/docs/partials/_header-assertions.mdx'
import InterceptAliasIndex from '@site/docs/partials/_intercept-alias-index.mdx'
import HeaderRequirements from '@site/docs/partials/_header-requirements.mdx'
import HeaderTimeouts from '@site/docs/partials/_header-timeouts.mdx'
import HeaderYields from '@site/docs/partials/_header-yields.mdx'
import Icon from '@site/src/components/icon'
import IntellisenseCodeCompletion from '@site/docs/partials/_intellisense-code-completion.mdx'
import InvertedContainsSelection from '@site/docs/partials/_inverted-contains-selection.mdx'
import NativeBrowserNetworkBrowsers from '@site/docs/partials/_native-browser-network-browsers.mdx'
import ProductHeading from '@site/src/components/product-heading'
import AppQualityConfigEditing from '@site/docs/partials/_app-quality-config-editing.mdx'
import AppQualityConfigWhoCanEdit from '@site/docs/partials/_app-quality-config-who-can-edit.mdx'
import AppQualityRuntimeConfigNote from '@site/docs/partials/_app-quality-runtime-config-note.mdx'
import Profiles from '@site/docs/partials/_profiles.mdx'
import ReportRunChecksGithub from '@site/docs/partials/_report-run-checks-github.mdx'
import RecordKeyEnvVar from '@site/docs/partials/_record-key-env-var.mdx'
import AppQualityConfigSourceMessages from '@site/docs/partials/_app-quality-config-source-messages.mdx'
import ScrollToVsScrollIntoView from '@site/docs/partials/_scrollto-vs-scrollintoview.mdx'
import SignificantAttributesValidation from '@site/docs/partials/_significantattributes-validation.mdx'
import SitemapScanExample from '@site/docs/partials/_sitemap-scan-example.mdx'
import SourceMaps from '@site/docs/partials/_source-maps.mdx'
import SpyVsStub from '@site/docs/partials/_spy-vs-stub.mdx'
import SupportFileConfiguration from '@site/docs/partials/_support-file-configuration.mdx'
import Tabs from '@site/src/components/tabs'
import TabItem from '@theme/TabItem'
import ThenShouldAndDifference from '@site/docs/partials/_then-should-and-difference.mdx'
import WarningSetupNodeEvents from '@site/docs/partials/_warning-setup-node-events.mdx'
import ViewFiltersSyntax from '@site/docs/partials/_viewfilters-syntax.mdx'
import ViewFiltersOptions from '@site/docs/partials/_viewfilters-options.mdx'
import ViewFiltersMatchingAndValidation from '@site/docs/partials/_viewfilters-matching-and-validation.mdx'
import ViewFiltersExampleThirdParty from '@site/docs/partials/_viewfilters-example-third-party.mdx'
import ViewFiltersSharedExamples from '@site/docs/partials/_viewfilters-shared-examples.mdx'
import ViewFiltersTroubleshootingValidationErrors from '@site/docs/partials/_viewfilters-troubleshooting-validation-errors.mdx'
import Views from '@site/docs/partials/_views.mdx'
import LineBreak from '@site/src/components/line-break'
import OsTabs from '@site/src/components/os-tabs'
import Logo from '@site/src/components/logo'
import ScrollableTable from '@site/src/components/scrollable-table'
import CalloutLabel from '@site/src/components/callout-label'
import AccordionBlock from '@site/src/components/accordion-block'
import CloudFreePlan from '@site/docs/partials/_cloud_free_plan.mdx'
import CiProviderCloudSteps from '@site/docs/partials/_ci_provider_cloud_steps.mdx'
import UrlAllowList from '@site/docs/partials/_url_allowlist.mdx'
import UICovPremiumNote from '@site/docs/partials/_ui-coverage-premium-note.mdx'
import ResultsApiEnvVars from '@site/docs/partials/_results-api-env-vars.mdx'
import FixtureVsReadFile from '@site/docs/partials/_fixture-vs-readfile.mdx'
import UrlPartsDiagram from '@site/docs/partials/_url-parts-diagram.mdx'
import KeyboardKeysTable from '@site/docs/partials/_keyboard-keys-table.mdx'
import CookieProperties from '@site/docs/partials/_cookie-properties.mdx'
import FileEncodings from '@site/docs/partials/_file-encodings.mdx'
import ClickModifierKeys from '@site/docs/partials/_click-modifier-keys.mdx'
import ActionPositionDiagram from '@site/docs/partials/_action-position-diagram.mdx'
import SpecObjectProperties from '@site/docs/partials/_spec-object-properties.mdx'
import CtDevServerConfigLink from '@site/docs/partials/_ct-dev-server-config-link.mdx'

// Font Awesome
import { library } from '@fortawesome/fontawesome-svg-core'
import { fab } from '@fortawesome/free-brands-svg-icons'
import {
  faAngleRight,
  faBan,
  faBook,
  faBug,
  faCamera,
  faCheck,
  faCheckCircle,
  faCheckSquare,
  faChevronLeft,
  faChevronRight,
  faCode,
  faCog,
  faCogs,
  faCopy,
  faCrosshairs,
  faDownload,
  faExclamationTriangle,
  faExternalLinkAlt,
  faFileCode,
  faFolderOpen,
  faGlobe,
  faGraduationCap,
  faHeart,
  faHistory,
  faImage,
  faLongArrowAltUp,
  faMagic,
  faMousePointer,
  faPlayCircle,
  faPlus,
  faQuestionCircle,
  faSearch,
  faShieldHalved,
  faLaptopCode,
  faStar,
  faSyncAlt,
  faTerminal,
  faTimes,
  faTree,
  faVideo,
  faMagnifyingGlassChart,
  faComputer,
  faBugSlash,
  faChartLine,
  faClock,
  faBookOpenReader,
  faUserShield,
  faCircleHalfStroke,
  faCheckDouble,
  faLinkSlash,
  faListCheck,
  faClipboardCheck,
  faFilter,
  faChartDiagram,
  faHexagonNodes,
  faHexagonNodesBolt,
  faUniversalAccess,
} from '@fortawesome/free-solid-svg-icons'

library.add(
  fab,
  faAngleRight,
  faBan,
  faBook,
  faBug,
  faCamera,
  faCheck,
  faCheckCircle,
  faCheckSquare,
  faChevronLeft,
  faChevronRight,
  faCode,
  faCog,
  faCogs,
  faCopy,
  faCrosshairs,
  faDownload,
  faExclamationTriangle,
  faExternalLinkAlt,
  faFileCode,
  faFolderOpen,
  faGlobe,
  faGraduationCap,
  faHeart,
  faHistory,
  faImage,
  faLongArrowAltUp,
  faMagic,
  faMousePointer,
  faPlayCircle,
  faPlus,
  faQuestionCircle,
  faSearch,
  faLaptopCode,
  faShieldHalved,
  faStar,
  faSyncAlt,
  faTerminal,
  faTimes,
  faTree,
  faVideo,
  faMagnifyingGlassChart,
  faComputer,
  faBugSlash,
  faChartLine,
  faClock,
  faBookOpenReader,
  faUserShield,
  faCircleHalfStroke,
  faCheckDouble,
  faLinkSlash,
  faListCheck,
  faClipboardCheck,
  faFilter,
  faChartDiagram,
  faHexagonNodes,
  faHexagonNodesBolt,
  faUniversalAccess
)

export default {
  // Re-use the default mapping
  ...MDXComponents,
  // Make horizontally scrollable tables keyboard-focusable (a11y:
  // scrollable-region-focusable)
  table: ScrollableTable,
  CalloutLabel,
  AnatomyOfAnError,
  AccessibilityPremiumNote,
  AttributeFilters,
  AutoCancellationBenefits,
  Badge,
  Btn,
  ComponentOnlyBadge,
  ComponentTestingErrorStates,
  CookieDefaultDomain,
  CopyPrompt,
  CypressConfigFileTabs,
  CypressLangTabs,
  CypressInstallCommands,
  CypressCacheClearCommands,
  CypressInstallBinaryCommands,
  CypressEnvVsCypressExpose,
  CypressEnvYieldedValueCaution,
  CypressEnvAssertDerivedValue,
  CypressOpenCommands,
  CypressRunCommands,
  CypressCommandTabs,
  PackageManagerTabs,
  DefaultSelectorPriority,
  DocsImage,
  DocsVideo,
  DocumentDomainWorkaround,
  ForceHttp1Deprecation,
  E2EOnlyBadge,
  E2EOrCtTabs,
  VueSyntaxTabs,
  AssertionRetryBoundaries,
  HeaderAssertions,
  InterceptAliasIndex,
  HeaderRequirements,
  HeaderTimeouts,
  HeaderYields,
  Icon,
  IntellisenseCodeCompletion,
  InvertedContainsSelection,
  NativeBrowserNetworkBrowsers,
  ProductHeading,
  AppQualityConfigEditing,
  AppQualityConfigWhoCanEdit,
  AppQualityRuntimeConfigNote,
  Profiles,
  ReportRunChecksGithub,
  RecordKeyEnvVar,
  AppQualityConfigSourceMessages,
  ScrollToVsScrollIntoView,
  SignificantAttributesValidation,
  SitemapScanExample,
  SourceMaps,
  SpyVsStub,
  SupportFileConfiguration,
  Tabs,
  TabItem,
  TestReplayInfo,
  ThenShouldAndDifference,
  WarningSetupNodeEvents,
  ViewFiltersSyntax,
  ViewFiltersOptions,
  ViewFiltersMatchingAndValidation,
  ViewFiltersExampleThirdParty,
  ViewFiltersSharedExamples,
  ViewFiltersTroubleshootingValidationErrors,
  Views,
  Logo,
  LineBreak,
  OsTabs,
  AccordionBlock,
  CloudFreePlan,
  CiProviderCloudSteps,
  UrlAllowList,
  UICovPremiumNote,
  ResultsApiEnvVars,
  FixtureVsReadFile,
  UrlPartsDiagram,
  KeyboardKeysTable,
  CookieProperties,
  FileEncodings,
  ClickModifierKeys,
  ActionPositionDiagram,
  SpecObjectProperties,
  CtDevServerConfigLink,
}
