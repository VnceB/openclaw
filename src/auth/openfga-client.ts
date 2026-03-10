import { OpenFgaClient } from "@openfga/sdk";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { ensureAuthorizationModel } from "./openfga-model.js";

const log = createSubsystemLogger("auth/openfga");

export type AccessCheckResult = {
  allowed: boolean;
  reason?: "granted" | "denied" | "openfga_unavailable" | "feature_disabled";
};

export type TupleKey = { user: string; relation: string; object: string };

export type OpenFgaClientHandle = {
  checkAccess(user: string, relation: string, object: string): Promise<AccessCheckResult>;
  batchCheck(checks: TupleKey[]): Promise<AccessCheckResult[]>;
  writeTuples(tuples: TupleKey[]): Promise<void>;
  deleteTuples(tuples: TupleKey[]): Promise<void>;
  healthCheck(): Promise<{ healthy: boolean; error?: string }>;
  dispose(): void;
};

export type OpenFgaClientConfig = {
  enabled: boolean;
  endpoint: string;
  storeId?: string;
  storeName: string;
  failPolicy: "open" | "closed";
};

function createDisabledStub(): OpenFgaClientHandle {
  const disabled: AccessCheckResult = { allowed: true, reason: "feature_disabled" };
  return {
    async checkAccess() {
      return disabled;
    },
    async batchCheck(checks) {
      return checks.map(() => disabled);
    },
    async writeTuples() {},
    async deleteTuples() {},
    async healthCheck() {
      return { healthy: true };
    },
    dispose() {},
  };
}

function failResult(failPolicy: "open" | "closed"): AccessCheckResult {
  return failPolicy === "open"
    ? { allowed: true, reason: "openfga_unavailable" }
    : { allowed: false, reason: "openfga_unavailable" };
}

/**
 * Discover or create a store by name. If `storeId` is provided, uses it directly.
 * Otherwise lists stores to find one with the matching name, or creates a new one.
 */
async function resolveStoreId(client: OpenFgaClient, config: OpenFgaClientConfig): Promise<string> {
  if (config.storeId) {
    return config.storeId;
  }

  // Search existing stores by name
  const stores = await client.listStores({ name: config.storeName });
  const match = stores.stores?.find((s) => s.name === config.storeName);
  if (match?.id) {
    return match.id;
  }

  // Create new store
  const created = await client.createStore({ name: config.storeName });
  return created.id;
}

export async function createOpenFgaClientHandle(
  config: OpenFgaClientConfig,
): Promise<OpenFgaClientHandle> {
  if (!config.enabled) {
    return createDisabledStub();
  }

  const client = new OpenFgaClient({ apiUrl: config.endpoint });

  // Discover or create store
  const storeId = await resolveStoreId(client, config);
  client.storeId = storeId;
  log.info(`Using OpenFGA store: ${storeId}`);

  // Ensure the authorization model is up to date
  const { modelId, created } = await ensureAuthorizationModel(client);
  client.authorizationModelId = modelId;
  if (created) {
    log.info(`Wrote new authorization model: ${modelId}`);
  } else {
    log.debug(`Authorization model up to date: ${modelId}`);
  }

  const handle: OpenFgaClientHandle = {
    async checkAccess(user, relation, object) {
      try {
        const response = await client.check({ user, relation, object });
        return {
          allowed: response.allowed ?? false,
          reason: response.allowed ? "granted" : "denied",
        };
      } catch (err) {
        log.error(`OpenFGA check failed: ${String(err)}`);
        return failResult(config.failPolicy);
      }
    },

    async batchCheck(checks) {
      try {
        const results = await client.batchCheck({
          checks: checks.map((c, i) => ({
            user: c.user,
            relation: c.relation,
            object: c.object,
            correlationId: String(i),
          })),
        });

        // Build a map by correlationId for ordering
        const byId = new Map<string, boolean>();
        for (const r of results.result) {
          byId.set(r.correlationId, r.allowed);
        }

        return checks.map((_, i): AccessCheckResult => {
          const allowed = byId.get(String(i));
          if (allowed === undefined) {
            return failResult(config.failPolicy);
          }
          return { allowed, reason: allowed ? "granted" : "denied" };
        });
      } catch (err) {
        log.error(`OpenFGA batchCheck failed: ${String(err)}`);
        return checks.map(() => failResult(config.failPolicy));
      }
    },

    async writeTuples(tuples) {
      try {
        await client.writeTuples(tuples);
      } catch (err) {
        log.error(`OpenFGA writeTuples failed: ${String(err)}`);
        throw err;
      }
    },

    async deleteTuples(tuples) {
      try {
        await client.deleteTuples(tuples);
      } catch (err) {
        log.error(`OpenFGA deleteTuples failed: ${String(err)}`);
        throw err;
      }
    },

    async healthCheck() {
      try {
        await client.getStore();
        return { healthy: true };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return { healthy: false, error: message };
      }
    },

    dispose() {
      // No persistent connections to clean up with the HTTP-based SDK
    },
  };

  return handle;
}
