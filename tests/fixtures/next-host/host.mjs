import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { cookies, headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { createNextDashboardHost } from "@sabersams/culina-dashboard/server";

const {
  CULINA_FIXTURE_SECRET: secret,
  CULINA_FIXTURE_STATE: file,
  CULINA_FIXTURE_ORIGIN: origin,
} = process.env;
if (!secret || secret.length < 32 || !file || !origin?.startsWith("http://127.0.0.1:"))
  throw Error("Disposable test host only");
const read = () => JSON.parse(readFileSync(file, "utf8"));

async function verifySession() {
  const token = (await cookies()).get("fixture-session")?.value;
  if (!token || !/^[0-9]+\.[0-9a-f]{64}$/.test(token)) return null;
  const [expiry, signature] = token.split(".");
  const expected = createHmac("sha256", secret).update(expiry).digest();
  if (!timingSafeEqual(expected, Buffer.from(signature, "hex")) || Number(expiry) <= Date.now())
    return null;
  return { provider: "github", subject: "42" };
}

const card = {
  id: "same-card",
  archived: false,
  has_photo: true,
  reference: "M-00",
  revision: 0,
  body: { name: "Fixture private recipe", yield: "1 piece", lines: [], steps: [] },
};

export const dashboard = createNextDashboardHost({
  settings: {
    name: "Fixture Kitchen",
    enabledModules: ["overview", "recipes"],
    roles: ["owner", "employee"],
  },
  services: {
    overview: { metrics: async () => [{ label: "Fixture writes", value: read().writes }] },
    recipes: {
      categories: ["Meals"],
      kitchen: {
        listCards: async () => [card],
        listIngredients: async () => [],
        readPhoto: async () => Uint8Array.of(255, 216, 255, 217),
        saveCard: async (_change, actor) => {
          if (actor !== "42") throw Error("Unexpected actor");
          const state = read();
          writeFileSync(file, JSON.stringify({ ...state, writes: state.writes + 1 }));
          return card;
        },
      },
    },
  },
  lookup: async () => ({ actorId: "42", role: read().role, active: read().active }),
  authorizeExtension: async () => false,
  verifySession,
  requestOrigin: async () => (await headers()).get("origin"),
  origin,
  revalidatePath,
  publicPaths: ["/"],
});
