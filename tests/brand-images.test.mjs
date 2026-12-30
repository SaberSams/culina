import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { maxImageBytes, prepareImage, publicImage } from "../starter/lib/brand-images.ts";
import { readOwnerForm } from "../starter/lib/upload.ts";
import { assetPath } from "../starter/lib/public-theme.ts";
const create = (width, height) =>
  sharp({ create: { width, height, channels: 3, background: "#474424" } });
const file = (bytes, type = "image/png") => new File([bytes], "../../private.png", { type });
const alt = "Gold wheat on a dark green field";

test("images are decoded, resized, stripped and published under independent keys", async () => {
  for (const format of ["png", "jpeg"]) {
    const bytes = await create(2100, 100).withMetadata().toFormat(format).toBuffer();
    const ids = new Set();
    for (const slot of ["logo", "hero"]) {
      const { upload } = await prepareImage(slot, file(bytes, "image/" + format), alt);
      const meta = await sharp(upload.bytes).metadata();
      assert.equal(meta.width, slot === "logo" ? 512 : 1600);
      assert.equal(meta.format, "webp");
      assert.equal(meta.exif, undefined);
      assert.equal(upload.alt, alt);
      assert.match(assetPath(upload.id), /^\/brand\/[a-f0-9-]{36}$/);
      ids.add(upload.id);
    }
    assert.equal(ids.size, 2);
  }
});

test("reject malformed, oversized and mismatched files and untrusted asset paths", async () => {
  const valid = await create(200, 200).png().toBuffer();
  for (const input of [
    file(""),
    file("<svg/>", "image/svg+xml"),
    file("<svg/>"),
    file(valid, "image/jpeg"),
    file(valid.subarray(0, 60)),
    file(await create(4097, 1).png().toBuffer()),
    file(await create(3000, 3000).png().toBuffer()),
    file(Buffer.alloc(maxImageBytes + 1)),
  ]) {
    await assert.rejects(prepareImage("logo", input, alt));
  }
  for (const id of ["../admin/recipes/photo", "//example.test", "sample-recipe", "%2f", null]) {
    await assert.rejects(publicImage({ query: assert.fail }, id), /identifier/);
  }
  const request = new Request("https://a.test", {
    method: "POST",
    body: new Uint8Array(maxImageBytes + 20000),
    headers: { "content-type": "application/x-www-form-urlencoded" },
  });
  assert.equal(await readOwnerForm(request), null);
});
