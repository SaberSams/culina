/** Presentation-only facade. No runtime import of server modules or persistence. */
export { AdminTheme, Dashboard, DashboardState, Metrics } from "@sabersams/culina-ui";
export type { DashboardModule } from "@sabersams/culina-admin";
export type { Dispatch, Command, ActionResult } from "@sabersams/culina-ui/modules";

export {
  DashboardShell,
  DashboardPageState,
  DashboardPanel,
  DashboardOverview,
  type DashboardShellProps,
  type DashboardLink,
  type DashboardMetric,
  type DashboardPageStatus,
  type DashboardOverviewModule,
} from "./shell.js";
export type { BusinessDashboardSettings } from "./configuration.js";
export type { DashboardPresentation, DashboardPresentationInput } from "@sabersams/culina-admin";
