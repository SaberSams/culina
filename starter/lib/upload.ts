import { maxImageBytes } from "./brand-images.ts";

// Bound the entire request before parsing multipart, including chunked bodies.
export async function readOwnerForm(request: Request) {
  const limit = request.headers.get("content-type")?.startsWith("multipart/form-data")
    ? maxImageBytes + 16384
    : 32768;
  if (!request.body || Number(request.headers.get("content-length")) > limit) return null;
  const stream = request.body.getReader();
  const body = new Uint8Array(limit);
  let used = 0;
  try {
    while (true) {
      const { done, value } = await stream.read();
      if (done) break;
      if (value.length > limit - used) {
        await stream.cancel();
        return null;
      }
      body.set(value, used);
      used += value.length;
    }
    return await new Response(body.subarray(0, used), {
      headers: { "content-type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch {
    return null;
  }
}
