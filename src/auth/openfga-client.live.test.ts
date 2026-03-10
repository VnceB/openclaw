import { OpenFgaClient } from "@openfga/sdk";
/**
 * Live integration test for OpenFGA client.
 *
 * Run manually:
 *   OPENFGA_ENDPOINT=http://localhost:8080 OPENCLAW_HOME=/tmp/openclaw-openfga-dev \
 *     OPENCLAW_GATEWAY_PORT=18899 pnpm vitest run src/auth/openfga-client.live.test.ts
 *
 * Requires a running OpenFGA instance. Skipped if unreachable.
 */
import { describe, expect, it, afterAll, beforeAll } from "vitest";
import { createOpenFgaClientHandle } from "./openfga-client.js";
import { OPENCLAW_FGA_MODEL } from "./openfga-model.js";

const endpoint = process.env.OPENFGA_ENDPOINT ?? "http://localhost:8080";

// Safety: refuse to run against anything that looks like production
const isDevEnv =
  process.env.OPENCLAW_HOME?.startsWith("/tmp/") ||
  process.env.OPENCLAW_HOME?.includes("openfga-dev");

async function isOpenFgaReachable(): Promise<boolean> {
  try {
    const response = await fetch(`${endpoint}/healthz`, { signal: AbortSignal.timeout(2000) });
    return response.ok;
  } catch {
    return false;
  }
}

const canConnect = await isOpenFgaReachable();
const shouldSkip = !canConnect || !isDevEnv;

describe.skipIf(shouldSkip)("OpenFGA live integration", () => {
  let storeId: string;
  const rawClient = new OpenFgaClient({ apiUrl: endpoint });

  beforeAll(async () => {
    // Create a test store
    const store = await rawClient.createStore({
      name: `openclaw-live-test-${Date.now()}`,
    });
    storeId = store.id!;
    rawClient.storeId = storeId;

    // Write the authorization model
    const modelResult = await rawClient.writeAuthorizationModel(OPENCLAW_FGA_MODEL);
    rawClient.authorizationModelId = modelResult.authorization_model_id!;
  });

  afterAll(async () => {
    // Cleanup: delete test store
    if (storeId) {
      try {
        await rawClient.deleteStore();
      } catch {
        // Best-effort cleanup
      }
    }
  });

  it("creates a client handle with existing store", async () => {
    const handle = await createOpenFgaClientHandle({
      enabled: true,
      endpoint,
      storeId,
      storeName: "unused",
      failPolicy: "closed",
    });

    const health = await handle.healthCheck();
    expect(health.healthy).toBe(true);
    handle.dispose();
  });

  it("multi-user gateway access: operator can_admin, viewer cannot", async () => {
    // Write: alice is operator, bob is viewer
    await rawClient.writeTuples([
      { user: "user:alice", relation: "operator", object: `gateway:${storeId}` },
      { user: "user:bob", relation: "viewer", object: `gateway:${storeId}` },
    ]);

    const handle = await createOpenFgaClientHandle({
      enabled: true,
      endpoint,
      storeId,
      storeName: "openclaw",
      failPolicy: "closed",
    });

    // alice can_admin (operator ⊆ can_admin)
    const aliceAdmin = await handle.checkAccess("user:alice", "can_admin", `gateway:${storeId}`);
    expect(aliceAdmin.allowed).toBe(true);

    // bob can_view (viewer ⊆ can_view)
    const bobView = await handle.checkAccess("user:bob", "can_view", `gateway:${storeId}`);
    expect(bobView.allowed).toBe(true);

    // bob cannot can_admin
    const bobAdmin = await handle.checkAccess("user:bob", "can_admin", `gateway:${storeId}`);
    expect(bobAdmin.allowed).toBe(false);

    handle.dispose();
  });

  it("skill trust: gateway allows skill installation", async () => {
    await rawClient.writeTuples([
      {
        user: `gateway:${storeId}`,
        relation: "allowed_gateway",
        object: "skill:weather-plugin",
      },
    ]);

    const handle = await createOpenFgaClientHandle({
      enabled: true,
      endpoint,
      storeId,
      storeName: "openclaw",
      failPolicy: "closed",
    });

    const result = await handle.checkAccess(
      `gateway:${storeId}`,
      "can_install",
      "skill:weather-plugin",
    );
    expect(result.allowed).toBe(true);

    handle.dispose();
  });

  it("cross-agent delegation: approver can_delegate", async () => {
    await rawClient.writeTuples([
      {
        user: "user:admin-user",
        relation: "approver",
        object: "agent_delegation:delegation-1",
      },
    ]);

    const handle = await createOpenFgaClientHandle({
      enabled: true,
      endpoint,
      storeId,
      storeName: "openclaw",
      failPolicy: "closed",
    });

    const result = await handle.checkAccess(
      "user:admin-user",
      "can_delegate",
      "agent_delegation:delegation-1",
    );
    expect(result.allowed).toBe(true);

    // Non-approver cannot delegate
    const denied = await handle.checkAccess(
      "user:random-user",
      "can_delegate",
      "agent_delegation:delegation-1",
    );
    expect(denied.allowed).toBe(false);

    handle.dispose();
  });
});
