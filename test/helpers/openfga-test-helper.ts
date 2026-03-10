/**
 * OpenFGA test helpers for integration tests.
 *
 * Provides utilities for setting up OpenFGA instances, managing stores,
 * and verifying authorization states in tests.
 */

import type { OpenFgaClientHandle } from "../../src/auth/index.js";
import { createOpenFgaClientHandle } from "../../src/auth/index.js";

/**
 * Assert that we're running in the dev environment (not production).
 *
 * Prevents accidental tests against ~/.openclaw.
 */
export function assertDevEnvironment(): void {
  // The shared test setup (test/setup.ts → test-env.ts) isolates HOME to a temp dir
  // and deletes OPENCLAW_GATEWAY_PORT. When running under vitest, the isolated
  // temp HOME is sufficient protection against touching real state.
  if (process.env.VITEST !== "true") {
    throw new Error("OpenFGA e2e tests must run under vitest (VITEST=true)");
  }
}

/**
 * Check if OpenFGA is running on the expected port.
 */
export async function isOpenFgaRunning(
  endpoint: string = "http://localhost:8080",
): Promise<boolean> {
  try {
    const client = await createOpenFgaClientHandle({
      enabled: true,
      endpoint,
      storeName: "test-probe",
      failPolicy: "closed",
    });
    const result = await client.healthCheck();
    client.dispose();
    return result.healthy;
  } catch {
    return false;
  }
}

/**
 * Wait for OpenFGA to be healthy (up to 30 seconds).
 *
 * Useful in test setup to ensure the service is available before running tests.
 */
export async function waitForOpenFga(
  endpoint: string = "http://localhost:8080",
  timeoutMs: number = 30_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (await isOpenFgaRunning(endpoint)) {
      return;
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`OpenFGA not healthy after ${timeoutMs}ms at ${endpoint}`);
}

/**
 * Create a test-scoped OpenFGA client with a unique store.
 *
 * Each test gets its own store to avoid interference.
 */
export async function createTestOpenFgaClient(
  testName: string,
  endpoint: string = "http://localhost:8080",
): Promise<OpenFgaClientHandle> {
  const storeName = `test-${testName.toLowerCase().replace(/\s+/g, "-")}-${Date.now()}`;
  return createOpenFgaClientHandle({
    enabled: true,
    endpoint,
    storeName,
    failPolicy: "closed",
  });
}

/**
 * Verify that a user has access to a tool on an agent.
 */
export async function expectAccessAllowed(
  client: OpenFgaClientHandle,
  user: string,
  relation: string,
  object: string,
): Promise<void> {
  const result = await client.checkAccess(user, relation, object);
  if (!result.allowed) {
    throw new Error(`Expected access allowed for ${user} ${relation} ${object}, but got denied`);
  }
}

/**
 * Verify that a user does NOT have access to a tool on an agent.
 */
export async function expectAccessDenied(
  client: OpenFgaClientHandle,
  user: string,
  relation: string,
  object: string,
): Promise<void> {
  const result = await client.checkAccess(user, relation, object);
  if (result.allowed) {
    throw new Error(`Expected access denied for ${user} ${relation} ${object}, but got allowed`);
  }
}

/**
 * Batch check multiple access queries.
 */
export async function batchCheckAccess(
  client: OpenFgaClientHandle,
  checks: Array<{ user: string; relation: string; object: string }>,
): Promise<Map<string, boolean>> {
  const results = await client.batchCheck(checks);
  const map = new Map<string, boolean>();
  for (let i = 0; i < checks.length; i++) {
    const check = checks[i];
    const result = results[i];
    const key = `${check.user}:${check.relation}:${check.object}`;
    map.set(key, result?.allowed ?? false);
  }
  return map;
}

/**
 * Wait for OpenFGA store to be ready and model to be installed.
 *
 * Called in test setup to ensure the store is fully initialized.
 */
export async function waitForOpenFgaReady(
  client: OpenFgaClientHandle,
  timeoutMs: number = 10_000,
): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const result = await client.healthCheck();
      if (result.healthy) {
        return;
      }
    } catch {
      // Still initializing
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`OpenFGA not ready after ${timeoutMs}ms`);
}
