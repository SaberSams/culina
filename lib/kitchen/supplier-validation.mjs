/** Normalizes supplier form fields and validates contact and ingredient data. */
// Shared validation for the supplier form; does not accept raw SQL or HTML.
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function validateSupplier(raw) {
  const fields = {
    name: "",
    contact_name: "",
    email: "",
    phone: "",
    website: "",
    delivery_notes: "",
    notes: "",
  };
  for (const [key, max] of Object.entries({
    name: 120,
    contact_name: 120,
    email: 254,
    phone: 40,
    website: 300,
    delivery_notes: 500,
    notes: 1000,
  })) {
    const value = String(raw[key] ?? "").trim();
    if (value.length > max) throw new Error(key + " is too long.");
    fields[key] = value;
  }
  if (!fields.name) throw new Error("Supplier name is required.");
  if (fields.email && !emailPattern.test(fields.email))
    throw new Error("Enter a valid email address.");
  if (fields.website) {
    let url;
    try {
      url = new URL(fields.website);
    } catch {
      throw new Error("Website must be a full https:// URL.");
    }
    if (url.protocol !== "https:" || !url.hostname || url.username || url.password)
      throw new Error("Website must be a valid https:// URL.");
  }
  return fields;
}
export function parseSupplierId(value) {
  const id = String(value ?? "").trim();
  if (!/^[a-f\d]{8}-[a-f\d]{4}-[1-8][a-f\d]{3}-[89ab][a-f\d]{3}-[a-f\d]{12}$/i.test(id))
    throw new Error("Invalid supplier identifier.");
  return id;
}
