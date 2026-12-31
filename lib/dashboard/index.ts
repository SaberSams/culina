/** Presentation-only facade. No runtime import of server modules or persistence. */
export { AdminTheme, Dashboard, DashboardState, Metrics } from "../ui/index.tsx";
export type { DashboardModule } from "../admin/index.ts";
export type { Dispatch, Command, ActionResult } from "../ui/modules.tsx";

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
} from "./shell.tsx";
export type { BusinessDashboardSettings } from "./configuration.ts";
export type { DashboardPresentation, DashboardPresentationInput } from "../admin/index.ts";
