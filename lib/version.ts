// A framework release is independent of the dependency lockfile and migration ledgers.
export function parseFrameworkVersion(value: unknown): string {
  const part = "(?:0|[1-9][0-9]*)";
  const pattern = new RegExp(`^${part}\\.${part}\\.${part}(?:-(?:dev|preview|rc)\\.${part})?$`);
  if (typeof value !== "string" || value.length > 64 || !pattern.test(value))
    throw Error("Invalid Culina framework version");
  return value;
}

export const frameworkVersion = parseFrameworkVersion("0.0.0-dev.0");
