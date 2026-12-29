// Used before workspace compilation, by the demo prebuild and by the local operator.
// Never pass a provider alias or its query string directly to the driver.
/** @returns {never} */
function invalid() {
  throw Error("Check the linked Neon database, login and direct and pooled URLs");
}

const simple = /^[a-zA-Z_][a-zA-Z0-9_-]{0,62}$/;
const compute = /^(ep-[a-z0-9-]+)\.([a-z0-9-]+(?:\.[a-z0-9-]+)*\.neon\.tech)$/;

export function neonDirect(raw, alias = "DATABASE_URL") {
  if (typeof raw !== "string" || raw.length > 4000 || /\s/.test(raw) || !URL.canParse(raw))
    return invalid();
  const url = new URL(raw);
  const host = compute.exec(url.hostname);
  if (
    !host ||
    (url.protocol !== "postgresql:" && url.protocol !== "postgres:") ||
    (url.port && url.port !== "5432") ||
    !url.password ||
    url.hash ||
    !simple.test(decodeURIComponent(url.username)) ||
    !simple.test(decodeURIComponent(url.pathname.slice(1)))
  )
    return invalid();
  const pooled = host[1].endsWith("-pooler");
  if (pooled && ["DATABASE_URL_UNPOOLED", "POSTGRES_URL_NON_POOLING"].includes(alias))
    return invalid();
  const params = url.searchParams;
  for (const [key, value] of params) {
    if (params.getAll(key).length !== 1) return invalid();
    if (key === "sslmode" && ["require", "verify-full"].includes(value)) continue;
    if (key === "channel_binding" && value === "require") continue;
    // Legacy URLs are checked for credential equality only, never used to connect.
    if (alias === "POSTGRES_PRISMA_URL" && key === "pgbouncer" && value === "true") continue;
    if (alias === "POSTGRES_URL_NO_SSL" && key === "sslmode" && value === "disable") continue;
    if (
      ["connect_timeout", "connection_limit", "pool_timeout"].includes(key) &&
      /^\d+$/.test(value)
    )
      continue;
    if (key === "application_name") continue;
    return invalid();
  }
  if (!params.has("sslmode") && !alias.startsWith("POSTGRES_")) return invalid();
  const direct = host[1].replace(/-pooler$/, "") + "." + host[2];
  const login = decodeURIComponent(url.username);
  const password = decodeURIComponent(url.password);
  const database = decodeURIComponent(url.pathname.slice(1));
  if (/\p{Cc}/u.test(password)) return invalid();
  const verified = new URL("postgresql://" + direct + "/" + database + "?sslmode=verify-full");
  verified.username = login;
  verified.password = encodeURIComponent(password);
  if (params.has("channel_binding")) verified.searchParams.set("channel_binding", "require");
  return verified;
}

export function checkNeonLogin(url) {
  if (!compute.test(url.hostname)) return;
  const login = decodeURIComponent(url.username);
  if (
    ["neondb_owner", "postgres", "neon_superuser", "food_migrator"].includes(login) ||
    login.startsWith("culina_operator_")
  )
    throw Error(
      "Neon owner credentials are for local setup only. Run npm run setup:neon and link the runtime role.",
    );
}

const aliases = [
  "DATABASE_URL_UNPOOLED",
  "POSTGRES_URL",
  "POSTGRES_URL_NON_POOLING",
  "POSTGRES_PRISMA_URL",
  "POSTGRES_URL_NO_SSL",
];

// Only a single complete integration may account for extra credentials. Never mix installations.
export function linkedNeon(env, extra) {
  const name = env.CULINA_NEON_PREFIX;
  if (
    name !== undefined &&
    (!/^[A-Z][A-Z0-9_]{0,47}$/.test(name) ||
      /^(NEXT_PUBLIC|PUBLIC|VITE|NUXT_PUBLIC|REACT_APP|MIGRATION)(_|$)/.test(name))
  )
    return invalid();
  const prefix = name ? name + "_" : "";
  const get = (key) => env[prefix + key];
  const allowed = ["DATABASE_URL", ...aliases, "PGPASSWORD", "POSTGRES_PASSWORD"].map(
    (k) => prefix + k,
  );
  if (
    extra.some((key) => !allowed.includes(key)) ||
    (prefix && env.DATABASE_URL) ||
    !get("DATABASE_URL_UNPOOLED")
  )
    throw Error("Check the Neon connection or remove unrelated credentials from Vercel");
  const direct = neonDirect(get("DATABASE_URL_UNPOOLED"), "DATABASE_URL_UNPOOLED");
  checkNeonLogin(direct);
  if (!env.CULINA_INSTALLATION_ID)
    throw Error(
      "Missing installation ID. Run npm run setup:neon locally and add the generated Production settings.",
    );
  for (const key of ["DATABASE_URL", ...aliases.slice(1)]) {
    if (key !== "DATABASE_URL" && get(key) === undefined) continue;
    const other = neonDirect(get(key), key);
    if (
      other.hostname !== direct.hostname ||
      other.pathname !== direct.pathname ||
      other.username !== direct.username ||
      other.password !== direct.password
    )
      return invalid();
  }
  const host = direct.hostname;
  const pool = host.replace(".", "-pooler.");
  for (const [key, values] of Object.entries({
    PGHOST: [host, pool],
    PGHOST_UNPOOLED: [host],
    POSTGRES_HOST: [host, pool],
    PGUSER: [direct.username],
    POSTGRES_USER: [direct.username],
    PGDATABASE: [direct.pathname.slice(1)],
    POSTGRES_DATABASE: [direct.pathname.slice(1)],
    PGPASSWORD: [decodeURIComponent(direct.password)],
    POSTGRES_PASSWORD: [decodeURIComponent(direct.password)],
    PGPORT: ["5432"],
    POSTGRES_PORT: ["5432"],
  }))
    if (get(key) !== undefined && !values.includes(get(key))) return invalid();
  return direct.href;
}
