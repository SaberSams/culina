/** Only pass identity claims obtained from a verified provider or signed session. */
export type Identity = Readonly<{ provider: "account" | "example"; subject: string }>;
export type Role = "owner" | "manager" | "employee";
export type Area = "overview" | "inventory" | "recipes" | "purchasing";
export type Operation = "read" | "write";

export function identity(provider: unknown, subject: unknown): Identity | null {
  if (provider !== "account" && provider !== "example") return null;
  if (typeof subject !== "string" || !subject || subject.length > 255 || /\s/.test(subject))
    return null;
  if (provider === "account" && !/^[1-9]\d*$/.test(subject)) return null;
  return Object.freeze({ provider, subject });
}

export type Account = { active: boolean; role: Role; actorId: string };
export type Principal = Readonly<Pick<Account, "role" | "actorId">>;
export type Lookup = (id: Identity) => Promise<Account | null>;

/** Scope each lookup to one business. Never take roles from tokens or client input. */
export async function resolvePrincipal(
  provider: unknown,
  subject: unknown,
  lookup: Lookup,
): Promise<Principal | null> {
  const id = identity(provider, subject);
  if (!id) return null;
  const account = await lookup(id);
  if (account?.active !== true || typeof account.actorId !== "string" || !account.actorId.trim())
    return null;
  const { actorId, role } = account;
  if (role !== "owner" && role !== "manager" && role !== "employee") return null;
  return Object.freeze({ actorId, role });
}

/** Defaults are an upper bound. An application can restrict entry to fewer roles. */
export function permits(role: Role, area: Area, operation: Operation): boolean {
  if (!["overview", "inventory", "recipes", "purchasing"].includes(area)) return false;
  if (operation === "write") return role === "owner" && area !== "overview";
  if (operation !== "read") return false;
  if (role === "owner" || role === "manager") return true;
  return role === "employee" && (area === "overview" || area === "recipes");
}
