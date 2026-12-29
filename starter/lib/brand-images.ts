import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { assetPath } from "./public-theme.ts";
import type { Session } from "@sabersams/culina-db";

export const maxImageBytes = 2 * 1024 * 1024;
export type ImageEdit = {
  slot: "logo" | "hero";
  upload: { id: string; alt: string; bytes: Buffer } | null;
};

export async function prepareImage(
  slot: ImageEdit["slot"],
  file: File,
  alt: string,
): Promise<ImageEdit> {
  if (!file.size || file.size > maxImageBytes || !alt.trim() || alt.length > 160)
    throw Error("Invalid image");
  const input = Buffer.from(await file.arrayBuffer());
  const jpeg =
    file.type === "image/jpeg" && input.subarray(0, 3).equals(Buffer.from([255, 216, 255]));
  const png =
    file.type === "image/png" &&
    input.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  if (!jpeg && !png) throw Error("Expected PNG or JPEG");
  // Reject animation control chunks even when the PNG decoder exposes only frame one.
  if (png) {
    for (let pos = 8; pos + 12 <= input.length; pos += input.readUInt32BE(pos) + 12) {
      const chunk = input.toString("latin1", pos + 4, pos + 8);
      if (chunk === "acTL") throw Error("Animated images are unsupported");
      if (chunk === "IDAT") break;
    }
  }
  const image = sharp(input, { failOn: "warning", limitInputPixels: 8000000 });
  const meta = await image.metadata();
  if (
    meta.format !== (jpeg ? "jpeg" : "png") ||
    (meta.pages ?? 1) !== 1 ||
    meta.width > 4096 ||
    meta.height > 4096
  )
    throw Error("Unsupported image");
  const size = slot === "logo" ? 512 : 1600;
  const bytes = await image
    .autoOrient()
    .resize(size, size, { fit: "inside", withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer();
  if (!bytes.length || bytes.length > maxImageBytes) throw Error("Encoded image too large");
  return { slot, upload: { id: randomUUID(), alt: alt.trim(), bytes } };
}

export async function replaceImage(tx: Session, { slot, upload }: ImageEdit) {
  await tx.query("DELETE FROM culina_config.brand_assets WHERE slot=$1", [slot]);
  if (upload)
    await tx.query("INSERT INTO culina_config.brand_assets(slot,id,content) VALUES ($1,$2,$3)", [
      slot,
      upload.id,
      upload.bytes,
    ]);
}

export async function publicImage(db: Pick<Session, "query">, id: string) {
  assetPath(id);
  const { rows } = await db.query(
    `SELECT i.content FROM culina_config.brand_assets i
 JOIN culina_config.business_settings b ON b.singleton
 JOIN culina_config.configuration_audit a ON a.revision=b.revision
 WHERE i.id=$1 AND a.snapshot->'branding'->i.slot->>'id'=i.id::text`,
    [id],
  );
  const bytes = rows[0]?.content;
  return bytes instanceof Uint8Array ? Uint8Array.from(bytes) : null;
}
