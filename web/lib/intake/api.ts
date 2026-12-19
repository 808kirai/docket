// Request handling shared by the intake routes. Bodies are read with a size limit and checked by
// zod before anything else looks at them. Errors are stable codes, never the text the person typed.
import { z } from "zod";
import { helpFormSchema } from "./schema";

export const MAX_BODY_BYTES = 64 * 1024;

export const turnRequestSchema = z.object({
  /** The intake session. Part of the LLM cache key, so answers never cross sessions. */
  scope: z.string().min(1).max(64),
  personText: z.string().trim().min(1).max(2000),
  form: helpFormSchema,
});

export const pdfRequestSchema = helpFormSchema;

export type ReadResult = { ok: true; value: unknown } | { ok: false; status: 400 | 413 };

/** Reads the body as JSON, refusing anything over the limit or not JSON. The bytes are counted as they arrive,
 * so a body sent in chunks, or with a false Content-Length, is stopped at the limit instead of read whole. */
export async function readJson(request: Request): Promise<ReadResult> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return { ok: false, status: 413 };
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (request.body) {
    const reader = request.body.getReader();
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.byteLength;
        if (size > MAX_BODY_BYTES) {
          await reader.cancel().catch(() => undefined);
          return { ok: false, status: 413 };
        }
        chunks.push(value);
      }
    } catch {
      return { ok: false, status: 400 };
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return { ok: true, value: JSON.parse(new TextDecoder().decode(bytes)) };
  } catch {
    return { ok: false, status: 400 };
  }
}
