import type { Session } from "./index.js";
import { history } from "./history.generated.js";
import {
  installationPlan,
  checkCore,
  installedVersions,
  type Installation,
} from "./module-plan.js";
export { installationPlan, type Installation, type Store } from "./module-plan.js";
type Reader = Pick<Session, "query">;
const probes = {
  catalog: (schema: string) =>
    `SELECT id,kind,draft,approval,visible,revision,updated_at,updated_by FROM "${schema}".listings LIMIT 0`,
  costing: (schema: string) =>
    `SELECT id,ingredient_id,quantity,unit,dollars,effective,source,sequence_no,recorded_by FROM "${schema}".ingredient_prices LIMIT 0`,
  production: (schema: string) =>
    `SELECT id,market_id,product_id,state,plan,actual,result,created_by,created_at,packed_by,packed_at,completed_by,completed_at FROM "${schema}".production LIMIT 0`,
};
/** Fail before serving traffic. Only SELECT statements run with the runtime identity. */
export async function checkInstallation(session: Reader, config: Installation) {
  const { locationId, schema, required } = installationPlan(config);
  await checkCore(session, locationId);
  if (!schema || !required.length) return;
  const versions = await installedVersions(session, schema);
  for (const key of required) {
    if (versions[key] !== history[key].length) throw Error("Missing module migration: " + key);
    await session.query(probes[key](schema));
  }
}
