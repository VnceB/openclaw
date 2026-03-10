export type OpenFgaCacheConfig = {
  identityTtlMs?: number;
  checkTtlMs?: number;
  maxEntries?: number;
};

export type OpenFgaConfig = {
  enabled?: boolean;
  endpoint?: string;
  storeId?: string;
  storeName?: string;
  unknownSenderPolicy?: "allow" | "deny";
  failPolicy?: "open" | "closed";
  cache?: OpenFgaCacheConfig;
};
