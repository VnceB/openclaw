import { describe, expect, it, vi, beforeEach } from "vitest";
import * as commandGatesModule from "./command-gates.js";
import { handleAuthCommand } from "./commands-auth.js";
import type { HandleCommandsParams } from "./commands-types.js";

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
    it("parses grant command", async () => {
      mockParams.command.commandBodyNormalized = "/auth grant user:alice admin";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("grant");
      expect(result?.reply?.text).toContain("user:alice");
      expect(result?.reply?.text).toContain("admin");
    });

    it("rejects grant with insufficient args", async () => {
      mockParams.command.commandBodyNormalized = "/auth grant user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth revoke", () => {
    it("parses revoke command", async () => {
      mockParams.command.commandBodyNormalized = "/auth revoke user:alice admin";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("revoke");
      expect(result?.reply?.text).toContain("user:alice");
      expect(result?.reply?.text).toContain("admin");
    });

    it("rejects revoke with insufficient args", async () => {
      mockParams.command.commandBodyNormalized = "/auth revoke user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth check", () => {
    it("parses check command", async () => {
      mockParams.command.commandBodyNormalized = "/auth check user:alice";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("check");
      expect(result?.reply?.text).toContain("user:alice");
    });

    it("rejects check with no target", async () => {
      mockParams.command.commandBodyNormalized = "/auth check";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("Usage");
    });
  });

  describe("/auth list", () => {
    it("handles list command", async () => {
      mockParams.command.commandBodyNormalized = "/auth list";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("list");
    });

    it("handles /auth with no args as list", async () => {
      mockParams.command.commandBodyNormalized = "/auth";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("list");
    });
  });

  describe("/auth status", () => {
    it("handles status command", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("status");
    });
  });

  describe("/auth sync", () => {
    it("handles sync command", async () => {
      mockParams.command.commandBodyNormalized = "/auth sync";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("sync");
    });
  });

  describe("/skill trust", () => {
    it("parses set command", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust git verified";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("git");
      expect(result?.reply?.text).toContain("verified");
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

    it("handles /skill trust with no args as list", async () => {
      mockParams.command.commandBodyNormalized = "/skill trust";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toContain("list");
    });
  });

  describe("response format", () => {
    it("sets shouldContinue to false for auth commands", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.shouldContinue).toBe(false);
    });

    it("includes reply text in response", async () => {
      mockParams.command.commandBodyNormalized = "/auth status";
      const result = await handleAuthCommand(mockParams, true);

      expect(result?.reply?.text).toBeDefined();
    });
  });
});
