import { describe, expect, it, vi } from "vitest";
import { createIdentityResolver } from "./identity-resolver.js";

describe("createIdentityResolver", () => {
  const links = {
    alice: ["telegram:alice123", "discord:alice#0001"],
    bob: ["bob_signal_id"],
  };

  describe("identity link resolution", () => {
    it("resolves known identity by channel:senderId", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const result = resolver.resolve({ channel: "telegram", senderId: "alice123" });
      expect(result).toEqual({
        fgaUser: "user:alice",
        canonical: "alice",
        isAnonymous: false,
        source: "identity_link",
      });
    });

    it("resolves known identity by raw senderId", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const result = resolver.resolve({ channel: "signal", senderId: "bob_signal_id" });
      expect(result).toEqual({
        fgaUser: "user:bob",
        canonical: "bob",
        isAnonymous: false,
        source: "identity_link",
      });
    });

    it("normalizes input to lowercase", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const result = resolver.resolve({ channel: "TELEGRAM", senderId: "Alice123" });
      expect(result.canonical).toBe("alice");
      expect(result.isAnonymous).toBe(false);
    });

    it("trims whitespace", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const result = resolver.resolve({ channel: "  telegram ", senderId: " alice123 " });
      expect(result.canonical).toBe("alice");
    });
  });

  describe("anonymous fallback", () => {
    it("returns deterministic anonymous identity for unknown senders", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const r1 = resolver.resolve({ channel: "whatsapp", senderId: "unknown_user" });
      const r2 = resolver.resolve({ channel: "whatsapp", senderId: "unknown_user" });

      expect(r1.isAnonymous).toBe(true);
      expect(r1.source).toBe("anonymous");
      expect(r1.fgaUser).toMatch(/^user:anon:whatsapp:[0-9a-f]{12}$/);
      expect(r1).toEqual(r2);
    });

    it("produces different hashes for different senders", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const r1 = resolver.resolve({ channel: "telegram", senderId: "user_a" });
      const r2 = resolver.resolve({ channel: "telegram", senderId: "user_b" });
      expect(r1.fgaUser).not.toBe(r2.fgaUser);
    });

    it("produces different hashes for different channels with same senderId", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      const r1 = resolver.resolve({ channel: "telegram", senderId: "shared_id" });
      const r2 = resolver.resolve({ channel: "discord", senderId: "shared_id" });
      expect(r1.fgaUser).not.toBe(r2.fgaUser);
    });

    it("works with no identity links configured", () => {
      const resolver = createIdentityResolver({});
      const result = resolver.resolve({ channel: "telegram", senderId: "someone" });
      expect(result.isAnonymous).toBe(true);
      expect(result.source).toBe("anonymous");
    });
  });

  describe("cache behavior", () => {
    it("returns same result on repeated calls (cache hit)", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      resolver.resolve({ channel: "telegram", senderId: "alice123" });
      resolver.resolve({ channel: "telegram", senderId: "alice123" });

      const stats = resolver.stats();
      expect(stats.hits).toBe(1);
      expect(stats.misses).toBe(1);
    });

    it("invalidation clears cache and resets stats", () => {
      const resolver = createIdentityResolver({ identityLinks: links });
      resolver.resolve({ channel: "telegram", senderId: "alice123" });
      expect(resolver.stats().size).toBe(1);

      resolver.invalidate();
      expect(resolver.stats()).toEqual({ size: 0, hits: 0, misses: 0 });
    });

    it("respects TTL expiry", () => {
      vi.useFakeTimers();
      try {
        const resolver = createIdentityResolver({
          identityLinks: links,
          cacheTtlMs: 100,
        });

        resolver.resolve({ channel: "telegram", senderId: "alice123" });
        expect(resolver.stats()).toEqual({ size: 1, hits: 0, misses: 1 });

        // Within TTL: cache hit
        vi.advanceTimersByTime(50);
        resolver.resolve({ channel: "telegram", senderId: "alice123" });
        expect(resolver.stats().hits).toBe(1);

        // Past TTL: cache miss (re-resolved)
        vi.advanceTimersByTime(60);
        resolver.resolve({ channel: "telegram", senderId: "alice123" });
        expect(resolver.stats().misses).toBe(2);
      } finally {
        vi.useRealTimers();
      }
    });

    it("evicts oldest entry when maxEntries exceeded", () => {
      const resolver = createIdentityResolver({
        identityLinks: links,
        maxCacheEntries: 2,
      });

      resolver.resolve({ channel: "a", senderId: "1" });
      resolver.resolve({ channel: "b", senderId: "2" });
      expect(resolver.stats().size).toBe(2);

      // Adding a third should evict one
      resolver.resolve({ channel: "c", senderId: "3" });
      expect(resolver.stats().size).toBe(2);
    });

    it("tracks hits and misses correctly", () => {
      const resolver = createIdentityResolver({ identityLinks: links });

      // First call: miss
      resolver.resolve({ channel: "telegram", senderId: "alice123" });
      // Second call same key: hit
      resolver.resolve({ channel: "telegram", senderId: "alice123" });
      // Third call different key: miss
      resolver.resolve({ channel: "discord", senderId: "alice#0001" });

      expect(resolver.stats()).toEqual({ size: 2, hits: 1, misses: 2 });
    });
  });
});
