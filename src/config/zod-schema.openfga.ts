import { z } from "zod";

const OpenFgaCacheSchema = z
  .object({
    identityTtlMs: z.number().int().positive().optional(),
    checkTtlMs: z.number().int().positive().optional(),
    maxEntries: z.number().int().positive().optional(),
  })
  .strict()
  .optional();

export const OpenFgaSchema = z
  .object({
    enabled: z.boolean().optional(),
    /** OpenFGA API endpoint. Default: "http://localhost:8080". */
    endpoint: z.string().url().optional(),
    /** Existing store ID. Auto-created if empty. */
    storeId: z.string().optional(),
    /** Store name for auto-creation. Default: "openclaw". */
    storeName: z.string().optional(),
    /** Policy for senders not found in identity links. Default: "allow". */
    unknownSenderPolicy: z.enum(["allow", "deny"]).optional(),
    /** Behavior when OpenFGA is unreachable. Default: "open". */
    failPolicy: z.enum(["open", "closed"]).optional(),
    cache: OpenFgaCacheSchema,
  })
  .strict()
  .optional();
