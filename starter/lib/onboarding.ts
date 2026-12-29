import {
  applyStorefrontPreset,
  modules,
  parseBusinessSettings,
  type BusinessSettings,
} from "./business-settings.ts";
import { isStorefrontPreset } from "./public-theme.ts";

export const nextStep = Object.freeze({
  business: "theme",
  theme: "modules",
  modules: "complete",
} as const);
export type SetupStep = keyof typeof nextStep;

/** Existing installations have no checkpoint. Visiting setup must never write defaults. */
export function checkpoint(value: unknown): SetupStep | "complete" | null {
  if (value === null) return "business";
  return value === "theme" || value === "modules" || value === "complete" ? value : null;
}

const fields = {
  business: ["name", "businessType", "timeZone", "preferredUnits"],
  theme: ["preset"],
  modules: modules.filter((id) => id !== "overview"),
};

/** Every editable module has an explicit answer. A truncated form cannot disable a screen. */
export function setupChange(current: BusinessSettings, step: SetupStep, form: FormData) {
  const allowed = new Set(["revision", "proof", "confirm", ...fields[step]]);
  for (const [key, value] of form) {
    if (!allowed.delete(key) || typeof value !== "string" || !value.trim() || value.length > 128)
      throw Error("Invalid setup field");
  }
  if (allowed.size || form.get("confirm") !== "yes") throw Error("Incomplete setup form");
  if (step === "business") {
    return parseBusinessSettings({
      ...current,
      name: form.get("name"),
      businessType: form.get("businessType"),
      timeZone: form.get("timeZone"),
      preferredUnits: form.get("preferredUnits"),
    });
  }
  if (step === "theme") {
    const preset = form.get("preset");
    if (!isStorefrontPreset(preset)) throw Error("Invalid theme");
    return applyStorefrontPreset(current, preset);
  }
  const enabledModules = modules.filter((id) => {
    if (id === "overview") return true;
    const choice = form.get(id);
    if (choice !== "on" && choice !== "off") throw Error("Invalid module choice");
    return choice === "on";
  });
  return parseBusinessSettings({ ...current, enabledModules });
}
