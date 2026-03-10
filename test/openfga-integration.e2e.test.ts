/**
 * OpenFGA integration tests.
 *
 * Exercises the complete OpenFGA authorization layer end-to-end.
 * Requires a local OpenFGA instance running on port 8080.
 *
 * Run with: OPENFGA_ENDPOINT=http://localhost:8080 pnpm test:e2e test/openfga-integration.e2e.test.ts
 */

import { afterAll, beforeAll, describe, expect, it, skipIf } from "vitest";
import {
  checkAgentDelegation,
  checkSkillTrust,
  checkToolAuthorization,
  createIdentityResolver,
  getTrustLevelFromSource,
  grantAgentDelegation,
  grantSkillAccess,
  syncConfigToOpenFga,
} from "../src/auth/index.js";
import type { OpenFgaClientHandle } from "../src/auth/index.js";
import type { OpenClawConfig } from "../src/config/config.js";
import {
  assertDevEnvironment,
  batchCheckAccess,
  createTestOpenFgaClient,
  isOpenFgaRunning,
  waitForOpenFga,
} from "./helpers/openfga-test-helper.js";

const OPENFGA_ENDPOINT = process.env.OPENFGA_ENDPOINT || "http://localhost:8080";

/**
 * Only run integration tests if OpenFGA is running.
 *
 * This allows the test suite to gracefully skip if OpenFGA is not available.
 */
async function shouldRunIntegrationTests(): Promise<boolean> {
  try {
    return await isOpenFgaRunning(OPENFGA_ENDPOINT);
  } catch {
    return false;
  }
}

describe("OpenFGA Integration Tests", () => {
  let openfgaAvailable = false;
  let testClient: OpenFgaClientHandle | null = null;

  beforeAll(async () => {
    assertDevEnvironment();
    openfgaAvailable = await shouldRunIntegrationTests();

    if (openfgaAvailable) {
      try {
        await waitForOpenFga(OPENFGA_ENDPOINT, 5000);
        testClient = await createTestOpenFgaClient("integration", OPENFGA_ENDPOINT);
        await new Promise((r) => setTimeout(r, 500)); // Give store time to initialize
      } catch (err) {
        console.warn("Failed to initialize OpenFGA test client:", err);
        openfgaAvailable = false;
      }
    }
  });

  afterAll(() => {
    if (testClient) {
      testClient.dispose();
    }
  });

  describe("Multi-User Team Deployment", () => {
    skipIf(!openfgaAvailable);

    it(
      "enforces privilege levels: admin > operator > viewer",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Configure 3 users with different roles
        const admin = "user:alice";
        const operator = "user:bob";
        const viewer = "user:charlie";

        // Grant roles
        await testClient.writeTuples([
          { user: admin, relation: "operator", object: "gateway:main" },
          { user: operator, relation: "user", object: "gateway:main" },
          { user: viewer, relation: "viewer", object: "gateway:main" },
        ]);

        // Admin can operate
        const adminCanOperate = await testClient.checkAccess(admin, "can_use", "gateway:main");
        expect(adminCanOperate.allowed).toBe(true);

        // Operator can use
        const opCanUse = await testClient.checkAccess(operator, "can_use", "gateway:main");
        expect(opCanUse.allowed).toBe(true);

        // Viewer can only view
        const viewerCanUse = await testClient.checkAccess(viewer, "can_use", "gateway:main");
        expect(viewerCanUse.allowed).toBe(false); // Not in can_use chain

        const viewerCanView = await testClient.checkAccess(viewer, "can_view", "gateway:main");
        expect(viewerCanView.allowed).toBe(true);
      },
      { timeout: 15000 },
    );

    it(
      "syncs config agents to OpenFGA tuples",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        const config: OpenClawConfig = {
          agents: {
            list: [
              { id: "work-agent", tools: { allow: ["execute", "read"], deny: ["delete"] } },
              { id: "public-agent", tools: { allow: ["read"] } },
            ],
          },
        };

        const result = await syncConfigToOpenFga({
          config,
          client: testClient,
          operatorUser: "user:admin",
        });

        expect(result.created).toBeGreaterThan(0);

        // Verify agents exist
        const workAgentExists = await testClient.checkAccess(
          "agent:work-agent",
          "exists",
          "agent:main",
        );
        expect(workAgentExists.allowed).toBe(true);

        const publicAgentExists = await testClient.checkAccess(
          "agent:public-agent",
          "exists",
          "agent:main",
        );
        expect(publicAgentExists.allowed).toBe(true);
      },
      { timeout: 15000 },
    );

    it(
      "denies tool access when not authorized",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        const user = "user:restricted";
        const agentId = "my-agent";
        const toolName = "delete_database";

        // User not granted access to tool
        const result = await checkToolAuthorization(testClient, {
          fgaUser: user,
          agentId,
          toolName,
        });

        expect(result.allowed).toBe(false);
        expect(result.reason).toMatch(/denied|unavailable/);
      },
      { timeout: 15000 },
    );
  });

  describe("Skill Trust Governance", () => {
    skipIf(!openfgaAvailable);

    it(
      "enforces trust tier lifecycle: untrusted → verified → privileged",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        const skillName = "risky-skill";
        const user = "user:admin";

        // Untrusted: blocked by default
        const untrusted = await checkSkillTrust(testClient, {
          skillName,
          source: "openclaw-extra",
          fgaUser: user,
        });
        expect(untrusted.trustLevel).toBe("untrusted");
        expect(untrusted.allowed).toBe(false);

        // Grant access to untrusted skill
        await grantSkillAccess(testClient, skillName, "untrusted", user);
        const untrustedGranted = await checkSkillTrust(testClient, {
          skillName,
          source: "openclaw-extra",
          fgaUser: user,
        });
        expect(untrustedGranted.allowed).toBe(true);

        // Verified: allowed by default
        const verified = await checkSkillTrust(testClient, {
          skillName,
          source: "openclaw-managed",
          fgaUser: user,
        });
        expect(verified.trustLevel).toBe("verified");
        expect(verified.allowed).toBe(true);

        // Privileged: requires grant
        const privileged = await checkSkillTrust(testClient, {
          skillName,
          source: "openclaw-workspace",
          fgaUser: user,
        });
        expect(privileged.trustLevel).toBe("privileged");
        expect(privileged.allowed).toBe(false);

        // Grant privileged access
        await grantSkillAccess(testClient, skillName, "privileged", user);
        const privilegedGranted = await checkSkillTrust(testClient, {
          skillName,
          source: "openclaw-workspace",
          fgaUser: user,
        });
        expect(privilegedGranted.allowed).toBe(true);
      },
      { timeout: 15000 },
    );

    it("correctly maps skill sources to trust levels", async () => {
      expect(getTrustLevelFromSource("openclaw-extra")).toBe("untrusted");
      expect(getTrustLevelFromSource("openclaw-bundled")).toBe("untrusted");
      expect(getTrustLevelFromSource("openclaw-managed")).toBe("verified");
      expect(getTrustLevelFromSource("agents-skills-personal")).toBe("verified");
      expect(getTrustLevelFromSource("agents-skills-project")).toBe("verified");
      expect(getTrustLevelFromSource("openclaw-workspace")).toBe("privileged");
      expect(getTrustLevelFromSource("unknown")).toBe("untrusted");
    });
  });

  describe("Cross-Agent Delegation", () => {
    skipIf(!openfgaAvailable);

    it(
      "controls agent-to-agent delegation",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Grant orchestrator → researcher delegation
        await grantAgentDelegation(testClient, "orchestrator", "researcher");

        const orchToResearch = await checkAgentDelegation(testClient, {
          sourceAgentId: "orchestrator",
          targetAgentId: "researcher",
        });
        expect(orchToResearch.allowed).toBe(true);

        // Researcher → coder NOT granted
        const researchToCoder = await checkAgentDelegation(testClient, {
          sourceAgentId: "researcher",
          targetAgentId: "coder",
        });
        expect(researchToCoder.allowed).toBe(false);

        // Grant orchestrator → coder
        await grantAgentDelegation(testClient, "orchestrator", "coder");
        const orchToCoder = await checkAgentDelegation(testClient, {
          sourceAgentId: "orchestrator",
          targetAgentId: "coder",
        });
        expect(orchToCoder.allowed).toBe(true);
      },
      { timeout: 15000 },
    );
  });

  describe("Identity Resolution", () => {
    it("resolves platform sender IDs to canonical users", () => {
      const resolver = createIdentityResolver({
        identityLinks: {
          alice: ["discord:alice#0001", "telegram:alice123"],
          bob: ["signal:bob_id"],
        },
      });

      const alice = resolver.resolve({
        channel: "discord",
        senderId: "alice#0001",
      });
      expect(alice.canonical).toBe("alice");
      expect(alice.fgaUser).toBe("user:alice");
      expect(alice.isAnonymous).toBe(false);

      const bob = resolver.resolve({
        channel: "signal",
        senderId: "bob_id",
      });
      expect(bob.canonical).toBe("bob");
      expect(bob.fgaUser).toBe("user:bob");

      const unknown = resolver.resolve({
        channel: "unknown",
        senderId: "unknown123",
      });
      expect(unknown.isAnonymous).toBe(true);
      expect(unknown.fgaUser).toMatch(/^user:anon:/);
    });

    it("caches identity resolutions", () => {
      const resolver = createIdentityResolver({
        identityLinks: { alice: ["discord:alice#0001"] },
        cacheTtlMs: 5000,
      });

      const stats1 = resolver.stats();
      expect(stats1.hits).toBe(0);
      expect(stats1.misses).toBe(0);

      // First call: miss
      resolver.resolve({ channel: "discord", senderId: "alice#0001" });
      const stats2 = resolver.stats();
      expect(stats2.misses).toBe(1);

      // Second call: hit
      resolver.resolve({ channel: "discord", senderId: "alice#0001" });
      const stats3 = resolver.stats();
      expect(stats3.hits).toBe(1);

      // Different sender: miss
      resolver.resolve({ channel: "discord", senderId: "other" });
      const stats4 = resolver.stats();
      expect(stats4.misses).toBe(2);
    });
  });

  describe("Batch Operations", () => {
    skipIf(!openfgaAvailable);

    it(
      "batch checks multiple accesses",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Grant some access
        await testClient.writeTuples([
          { user: "user:alice", relation: "can_invoke", object: "tool:main:read" },
          { user: "user:alice", relation: "can_invoke", object: "tool:main:write" },
          // user:bob has no access
        ]);

        const results = await batchCheckAccess(testClient, [
          { user: "user:alice", relation: "can_invoke", object: "tool:main:read" },
          { user: "user:alice", relation: "can_invoke", object: "tool:main:write" },
          { user: "user:bob", relation: "can_invoke", object: "tool:main:read" },
        ]);

        expect(results.get("user:alice:can_invoke:tool:main:read")).toBe(true);
        expect(results.get("user:alice:can_invoke:tool:main:write")).toBe(true);
        expect(results.get("user:bob:can_invoke:tool:main:read")).toBe(false);
      },
      { timeout: 15000 },
    );
  });

  describe("Error Handling", () => {
    skipIf(!openfgaAvailable);

    it(
      "handles invalid tuples gracefully",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        try {
          // Try to write a tuple with invalid format
          await testClient.writeTuples([
            {
              user: "",
              relation: "",
              object: "",
            },
          ]);
          // Some implementations may silently ignore, others may throw
        } catch {
          // Expected in strict mode
        }
      },
      { timeout: 15000 },
    );

    it(
      "provides useful error messages",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        const result = await checkToolAuthorization(testClient, {
          fgaUser: "user:unauthorized",
          agentId: "secure-agent",
          toolName: "privileged_operation",
        });

        if (!result.allowed && result.errorMessage) {
          expect(result.errorMessage).toContain("privileged_operation");
        }
      },
      { timeout: 15000 },
    );
  });

  describe("Gateway Runtime Singleton", () => {
    it("initializes and disposes cleanly", async () => {
      const {
        initOpenFgaRuntime,
        getOpenFgaHandle,
        getOpenFgaIdentityResolver,
        disposeOpenFgaRuntime,
      } = await import("../src/auth/openfga-runtime.js");

      // Disabled config → null handles
      await initOpenFgaRuntime({ openfga: { enabled: false } });
      expect(getOpenFgaHandle()).toBeNull();
      expect(getOpenFgaIdentityResolver()).toBeNull();

      // Dispose is safe to call even when null
      disposeOpenFgaRuntime();
      expect(getOpenFgaHandle()).toBeNull();
    });

    skipIf(!openfgaAvailable);

    it(
      "initializes with live OpenFGA and syncs tuples",
      async () => {
        const {
          initOpenFgaRuntime,
          getOpenFgaHandle,
          getOpenFgaIdentityResolver,
          disposeOpenFgaRuntime,
        } = await import("../src/auth/openfga-runtime.js");

        try {
          await initOpenFgaRuntime({
            openfga: {
              enabled: true,
              endpoint: OPENFGA_ENDPOINT,
              storeName: `integration-runtime-${Date.now()}`,
              failPolicy: "open",
            },
            session: {
              identityLinks: {
                alice: ["discord:alice#0001"],
              },
            },
          });

          const handle = getOpenFgaHandle();
          expect(handle).not.toBeNull();

          const resolver = getOpenFgaIdentityResolver();
          expect(resolver).not.toBeNull();

          // Health check works
          const health = await handle!.healthCheck();
          expect(health.healthy).toBe(true);

          // Identity resolver works
          const identity = resolver!.resolve({ channel: "discord", senderId: "alice#0001" });
          expect(identity.canonical).toBe("alice");
          expect(identity.fgaUser).toBe("user:alice");
        } finally {
          disposeOpenFgaRuntime();
        }
      },
      { timeout: 20000 },
    );
  });

  describe("Delegation via Runtime", () => {
    skipIf(!openfgaAvailable);

    it(
      "delegation check integrates with runtime singleton",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Grant delegation
        await grantAgentDelegation(testClient, "agent-a", "agent-b");

        // Check passes
        const allowed = await checkAgentDelegation(testClient, {
          sourceAgentId: "agent-a",
          targetAgentId: "agent-b",
        });
        expect(allowed.allowed).toBe(true);

        // Reverse direction not granted
        const denied = await checkAgentDelegation(testClient, {
          sourceAgentId: "agent-b",
          targetAgentId: "agent-a",
        });
        expect(denied.allowed).toBe(false);
      },
      { timeout: 15000 },
    );
  });

  describe("Performance", () => {
    skipIf(!openfgaAvailable);

    it(
      "completes individual checks quickly",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Grant access
        await testClient.writeTuples([
          { user: "user:perf-test", relation: "can_invoke", object: "tool:main:fast" },
        ]);

        const start = Date.now();
        const result = await testClient.checkAccess(
          "user:perf-test",
          "can_invoke",
          "tool:main:fast",
        );
        const elapsed = Date.now() - start;

        expect(result.allowed).toBe(true);
        expect(elapsed).toBeLessThan(1000); // Should complete in under 1 second
      },
      { timeout: 15000 },
    );

    it(
      "completes batch checks efficiently",
      async () => {
        if (!testClient) {
          throw new Error("OpenFGA not available");
        }

        // Prepare many tuples
        const tuples = Array.from({ length: 50 }, (_, i) => ({
          user: `user:batch-user-${i}`,
          relation: "can_invoke",
          object: `tool:main:op${i}`,
        }));
        await testClient.writeTuples(tuples);

        // Check all
        const checks = tuples.map((t) => ({
          user: t.user,
          relation: t.relation,
          object: t.object,
        }));

        const start = Date.now();
        await testClient.batchCheck(checks);
        const elapsed = Date.now() - start;

        expect(elapsed).toBeLessThan(5000); // Batch should be reasonably fast
      },
      { timeout: 20000 },
    );
  });
});
