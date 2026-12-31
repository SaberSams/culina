/**
 * Server-only facade. The application verifies the session, selects the trusted
 * installation, supplies scoped services and binds the authorized action.
 * Keep this entry outside browser bundles. It does not initialize storage.
 */
export type { DashboardConfig, DashboardHost, DashboardRoutes } from "../admin/index.ts";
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
} from "../ui/modules.tsx";

export {
  renderDashboardPage,
  renderDashboardModule,
  renderDashboardOverview,
  type DashboardPage,
  type DashboardPageContext,
} from "./pages.tsx";

export { configureBusinessDashboard, type BusinessDashboardSettings } from "./configuration.ts";
export type { DashboardPresentation, DashboardPresentationInput } from "../admin/index.ts";

export { createNextDashboardHost, type NextDashboardHostOptions } from "./next-host.ts";
