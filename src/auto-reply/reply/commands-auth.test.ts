import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import * as commandGatesModule from "./command-gates.js";
import { handleAuthCommand } from "./commands-auth.js";
import type { HandleCommandsParams } from "./commands-types.js";

// Mock the runtime module at the top level so dynamic imports resolve it
const mockHandle = {
  checkAccess: vi.fn(),
  batchCheck: vi.fn(),
  writeTuples: vi.fn(),
  deleteTuples: vi.fn(),
  healthCheck: vi.fn(),
  dispose: vi.fn(),
};

const mockResolver = {
  resolve: vi.fn(() => ({
    fgaUser: "user:operator",
    canonical: "operator",
    isAnonymous: false,
    source: "identity_link" as const,
  })),
  invalidate: vi.fn(),
  stats: vi.fn(() => ({ size: 0, hits: 0, misses: 0 })),
};

vi.mock("../../auth/openfga-runtime.js", () => ({
  getOpenFgaHandle: vi.fn(() => mockHandle),
  getOpenFgaIdentityResolver: vi.fn(() => mockResolver),
}));

vi.mock("../../auth/config-sync.js", () => ({
  syncConfigToOpenFga: vi.fn(async () => ({ created: 5, deleted: 0, unchanged: 0 })),
}));

vi.mock("../../auth/skill-trust.js", () => ({
  grantSkillAccess: vi.fn(),
}));

describe("handleAuthCommand", () => {
  let mockParams: HandleCommandsParams;

  beforeEach(() => {
    // oxlint-disable-next-line typescript/no-explicit-any
    mockParams = {
      // oxlint-disable-next-line typescript/no-explicit-any
      cfg: { openfga: { enabled: true } } as any,
      // oxlint-disable-next-line typescript/no-explicit-any
      ctx: {} as any,
      command: {
        surface: "chat",
        channel: "test",
        isAuthorizedSender: true,
        commandBodyNormalized: "",
        rawBodyNormalized: "",
        // oxlint-disable-next-line typescript/no-explicit-any
      } as any,
      // oxlint-disable-next-line typescript/no-explicit-any
      directives: {} as any,
      elevated: { enabled: false, allowed: false, failures: [] },
      sessionKey: "session:test",
      workspaceDir: "/tmp",
      defaultGroupActivation: () => "mention",
      resolvedVerboseLevel: "off",
      resolvedReasoningLevel: "off",
      resolveDefaultThinkingLevel: async () => undefined,
      provider: "test",
      model: "test",
      contextTokens: 0,
      isGroup: false,
    };

    vi.spyOn(commandGatesModule, "rejectUnauthorizedCommand").mockReturnValue(null);
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe("command recognition", () => {
    it("returns null for non-auth commands", async () => {
      mockParams.command.commandBodyNormalized = "/other";
      const result = await handleAuthCommand(mockParams, true);

      expect(result).toBeNull();
    });

    it("recognizes /auth commands", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result).not.toBeNull();
    });

    it("recognizes /skill trust commands", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust git verified";
      const result = await handleAuthCommand(mockParams, true);

      expect(result).not.toBeNull();
    });

    it("returns null when allowTextCommands is false", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, false);

      expect(result).toBeNull();
    });
  });

  describe("feature gating", () => {
    it("rejects when openfga.enabled is false", async () => {
      mockParams.cfg = { openfga: { enabled: false } };
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("disabled");
    });

    it("allows when openfga.enabled is true", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toBeDefined();
      expect(result?.reply?.text).not.toContain("disabled");
    });
  });

  describe("operator authorization", () => {
    it("rejects unauthorized users", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const mockReject = { shouldContinue: false };
      // oxlint-disable-next-line typescript/no-explicit-any
      vi.spyOn(commandGatesModule, "rejectUnauthorizedCommand").mockReturnValue(mockReject as any);

      const result = await handleAuthCommand(mockParams, true);

      expect(result).toEqual(mockReject);
    });

    it("checks for operator authorization", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";

      await handleAuthCommand(mockParams, true);

      expect(commandGatesModule.rejectUnauthorizedCommand).toHaveBeenCalledWith(
        mockParams,
        "/auth",
      );
    });
  });

  describe("/auth grant", () => {
    it("writes tuple to OpenFGA", async () => {
      mockParams.command.commandBodyNormalized = "/auth grant user:alice operator";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Granted");
      expect(result?.reply?.text).toContain("operator");
      expect(result?.reply?.text).toContain("user:alice");
      expect(mockHandle.writeTuples).toHaveBeenCalledWith([
        { user: "user:alice", relation: "operator", object: "gateway:main" },
      ]);
    });

    it("rejects grant with insufficient args", async () => {
      mockParams.command.commandBodyNormalized = "/auth grant user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth revoke", () => {
    it("deletes tuple from OpenFGA", async () => {
      mockParams.command.commandBodyNormalized = "/auth revoke user:alice operator";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Revoked");
      expect(result?.reply?.text).toContain("operator");
      expect(result?.reply?.text).toContain("user:alice");
      expect(mockHandle.deleteTuples).toHaveBeenCalledWith([
        { user: "user:alice", relation: "operator", object: "gateway:main" },
      ]);
    });

    it("rejects revoke with insufficient args", async () => {
      mockParams.command.commandBodyNormalized = "/auth revoke user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth check", () => {
    it("runs batch check against OpenFGA", async () => {
      mockHandle.batchCheck.mockResolvedValue([
        { allowed: true, reason: "granted" },
        { allowed: true, reason: "granted" },
        { allowed: false, reason: "denied" },
      ]);
      mockParams.command.commandBodyNormalized = "/auth check user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Permissions for user:alice");
      expect(result?.reply?.text).toContain("operator: yes");
      expect(result?.reply?.text).toContain("can_use: yes");
      expect(result?.reply?.text).toContain("can_view: no");
    });

    it("rejects check with no target", async () => {
      mockParams.command.commandBodyNormalized = "/auth check";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth list", () => {
    it("returns not-supported message", async () => {
      mockParams.command.commandBodyNormalized = "/auth list";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("not supported");
    });

    it("handles /auth with no args as list", async () => {
      mockParams.command.commandBodyNormalized = "/auth";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("not supported");
    });
  });

  describe("/auth status", () => {
    it("returns healthy status from OpenFGA", async () => {
      mockHandle.healthCheck.mockResolvedValue({ healthy: true });
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("connected and healthy");
    });

    it("returns unhealthy status from OpenFGA", async () => {
      mockHandle.healthCheck.mockResolvedValue({ healthy: false, error: "connection refused" });
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("unhealthy");
      expect(result?.reply?.text).toContain("connection refused");
    });
  });

  describe("/auth sync", () => {
    it("calls syncConfigToOpenFga and reports count", async () => {
      mockParams.command.commandBodyNormalized = "/auth sync";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Synced");
      expect(result?.reply?.text).toContain("5");
    });
  });

  describe("/skill trust", () => {
    it("grants skill access via OpenFGA", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust git verified";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("git");
      expect(result?.reply?.text).toContain("verified");
      const { grantSkillAccess } = await import("../../auth/skill-trust.js");
      expect(grantSkillAccess).toHaveBeenCalledWith(mockHandle, "git", "verified", "user:operator");
    });

    it("rejects invalid trust level", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust git invalid";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Unknown trust level");
    });

    it("accepts all valid trust levels", async () => {
      for (const level of ["untrusted", "verified", "privileged"]) {
        mockParams.command.commandBodyNormalized = `/skill trust git ${level}`;
        const result = await handleAuthCommand(mockParams, true);

        expect(result?.reply?.text).toContain(level);
      }
    });

    it("rejects set with insufficient args", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust git";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });

    it("lists trust level sources", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("untrusted");
      expect(result?.reply?.text).toContain("verified");
      expect(result?.reply?.text).toContain("privileged");
      expect(result?.reply?.text).toContain("openclaw-bundled");
      expect(result?.reply?.text).toContain("openclaw-workspace");
    });
  });

  describe("response format", () => {
    it("sets shouldContinue to false for auth commands", async () => {
      mockHandle.healthCheck.mockResolvedValue({ healthy: true });
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.shouldContinue).toBe(false);
    });

    it("includes reply text in response", async () => {
      mockHandle.healthCheck.mockResolvedValue({ healthy: true });
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toBeDefined();
    });
  });

  describe("error handling", () => {
    it("catches errors from OpenFGA operations", async () => {
      mockHandle.writeTuples.mockRejectedValue(new Error("connection failed"));
      mockParams.command.commandBodyNormalized = "/auth grant user:alice operator";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Command failed");
      expect(result?.reply?.text).toContain("connection failed");
    });
  });
});
