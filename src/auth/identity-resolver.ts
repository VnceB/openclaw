import { createHash } from "node:crypto";

export type ResolvedIdentity = {
  /** OpenFGA user string, e.g. "user:alice" or "user:anon:telegram:a1b2c3d4e5f6". */
  fgaUser: string;
  /** Canonical name or anonymous hash, e.g. "alice" or "anon:telegram:a1b2c3d4e5f6". */
  canonical: string;
  isAnonymous: boolean;
  source: "identity_link" | "anonymous";
};

type CacheEntry = {
  result: ResolvedIdentity;
  expiresAt: number;
};

export type IdentityResolver = {
  resolve(params: { channel: string; senderId: string }): ResolvedIdentity;
  /** Clear cache (call on config reload). */
  invalidate(): void;
  stats(): { size: number; hits: number; misses: number };
};

function normalizeToken(value: string): string {
  return value.trim().toLowerCase();
}

export function createIdentityResolver(config: {
  identityLinks?: Record<string, string[]>;
  cacheTtlMs?: number;
  maxCacheEntries?: number;
}): IdentityResolver {
  const ttl = config.cacheTtlMs ?? 60_000;
  const maxEntries = config.maxCacheEntries ?? 1_000;
  const cache = new Map<string, CacheEntry>();
  let hits = 0;
  let misses = 0;

  function evictOldest(): void {
    // Evict the entry with the earliest expiresAt
    let oldestKey: string | undefined;
    let oldestExpiry = Infinity;
    for (const [key, entry] of cache) {
      if (entry.expiresAt < oldestExpiry) {
        oldestExpiry = entry.expiresAt;
        oldestKey = key;
      }
    }
    if (oldestKey !== undefined) {
      cache.delete(oldestKey);
    }
  }

  function resolveFromLinks(channel: string, senderId: string): string | null {
    const identityLinks = config.identityLinks;
    if (!identityLinks) {
      return null;
    }

    const normalizedSenderId = normalizeToken(senderId);
    if (!normalizedSenderId) {
      return null;
    }

    // Build candidates: raw senderId and channel:senderId
    const candidates = new Set<string>();
    candidates.add(normalizedSenderId);

    const normalizedChannel = normalizeToken(channel);
    if (normalizedChannel) {
      candidates.add(normalizeToken(`${normalizedChannel}:${normalizedSenderId}`));
    }

    for (const [canonical, ids] of Object.entries(identityLinks)) {
      const canonicalName = canonical.trim();
      if (!canonicalName) {
        continue;
      }
      if (!Array.isArray(ids)) {
        continue;
      }
      for (const id of ids) {
        const normalized = normalizeToken(id);
        if (normalized && candidates.has(normalized)) {
          return canonicalName;
        }
      }
    }

    return null;
  }

  function resolveIdentity(channel: string, senderId: string): ResolvedIdentity {
    const normalizedChannel = normalizeToken(channel);
    const normalizedSenderId = normalizeToken(senderId);

    // Try identity links first
    const linked = resolveFromLinks(normalizedChannel, normalizedSenderId);
    if (linked) {
      return {
        fgaUser: `user:${linked}`,
        canonical: linked,
        isAnonymous: false,
        source: "identity_link",
      };
    }

    // Anonymous fallback: SHA-256 hash of channel:senderId, first 12 hex chars
    const hash = createHash("sha256")
      .update(`${normalizedChannel}:${normalizedSenderId}`)
      .digest("hex")
      .slice(0, 12);
    const canonical = `anon:${normalizedChannel}:${hash}`;

    return {
      fgaUser: `user:${canonical}`,
      canonical,
      isAnonymous: true,
      source: "anonymous",
    };
  }

  return {
    resolve(params) {
      const channel = normalizeToken(params.channel);
      const senderId = normalizeToken(params.senderId);
      const cacheKey = `${channel}:${senderId}`;

      const cached = cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        hits++;
        return cached.result;
      }

      misses++;
      const result = resolveIdentity(channel, senderId);

      // Evict if at capacity
      if (cache.size >= maxEntries && !cache.has(cacheKey)) {
        evictOldest();
      }

      cache.set(cacheKey, { result, expiresAt: Date.now() + ttl });
      return result;
    },

    invalidate() {
      cache.clear();
      hits = 0;
      misses = 0;
    },

    stats() {
      return { size: cache.size, hits, misses };
    },
  };
}
