import { describe, expect, it } from "vitest";
import { OpenFgaSchema } from "./zod-schema.openfga.js";

describe("OpenFgaSchema", () => {
  it("accepts a valid full config", () => {
    const result = OpenFgaSchema.safeParse({
      enabled: true,
      endpoint: "http://localhost:8080",
      storeId: "abc123",
      storeName: "openclaw",
      unknownSenderPolicy: "allow",
      failPolicy: "open",
      cache: {
        identityTtlMs: 60000,
        checkTtlMs: 5000,
        maxEntries: 500,
      },
    });
    expect(result.success).toBe(true);
  });

  it("accepts undefined (optional top-level)", () => {
    const result = OpenFgaSchema.safeParse(undefined);
    expect(result.success).toBe(true);
  });

  it("accepts an empty object", () => {
    const result = OpenFgaSchema.safeParse({});
    expect(result.success).toBe(true);
  });

  it("accepts minimal config with only enabled", () => {
    const result = OpenFgaSchema.safeParse({ enabled: false });
    expect(result.success).toBe(true);
  });

  it("rejects unknown keys (strict mode)", () => {
    const result = OpenFgaSchema.safeParse({ bogus: true });
    expect(result.success).toBe(false);
  });

  it("rejects unknown keys in cache (strict mode)", () => {
    const result = OpenFgaSchema.safeParse({
      cache: { bogus: 42 },
    });
    expect(result.success).toBe(false);
  });

  it("validates endpoint as URL", () => {
    const result = OpenFgaSchema.safeParse({ endpoint: "not-a-url" });
    expect(result.success).toBe(false);
  });

  it("accepts valid URL for endpoint", () => {
    const result = OpenFgaSchema.safeParse({
      endpoint: "https://fga.example.com:8080",
    });
    expect(result.success).toBe(true);
  });

  it("validates unknownSenderPolicy enum", () => {
    const valid = OpenFgaSchema.safeParse({ unknownSenderPolicy: "deny" });
    expect(valid.success).toBe(true);

    const invalid = OpenFgaSchema.safeParse({ unknownSenderPolicy: "block" });
    expect(invalid.success).toBe(false);
  });

  it("validates failPolicy enum", () => {
    const valid = OpenFgaSchema.safeParse({ failPolicy: "closed" });
    expect(valid.success).toBe(true);

    const invalid = OpenFgaSchema.safeParse({ failPolicy: "maybe" });
    expect(invalid.success).toBe(false);
  });

  it("rejects non-positive cache values", () => {
    const zero = OpenFgaSchema.safeParse({ cache: { identityTtlMs: 0 } });
    expect(zero.success).toBe(false);

    const negative = OpenFgaSchema.safeParse({ cache: { checkTtlMs: -1 } });
    expect(negative.success).toBe(false);
  });

  it("rejects non-integer cache values", () => {
    const result = OpenFgaSchema.safeParse({ cache: { maxEntries: 1.5 } });
    expect(result.success).toBe(false);
  });
});
