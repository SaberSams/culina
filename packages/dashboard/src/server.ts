/**
 * Server-only facade. The application verifies the session, selects the trusted
 * installation, supplies scoped services and binds the authorized action.
 * Keep this entry outside browser bundles. It does not initialize storage.
 */
export type { DashboardConfig, DashboardHost, DashboardRoutes } from "@sabersams/culina-admin";
export {
  configureModules,
  renderModule,
  submitModule,
  recipePhoto,
  type ModuleHost,
  type ModuleQuery,
  type ModuleServices,
  type Command,
  type Dispatch,
  type ActionResult,
} from "@sabersams/culina-ui/modules";

export {
  renderDashboardPage,
  renderDashboardModule,
  renderDashboardOverview,
  type DashboardPage,
  type DashboardPageContext,
} from "./pages.js";

export { configureBusinessDashboard, type BusinessDashboardSettings } from "./configuration.js";
export type { DashboardPresentation, DashboardPresentationInput } from "@sabersams/culina-admin";

export { createNextDashboardHost, type NextDashboardHostOptions } from "./next-host.js";
