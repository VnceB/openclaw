import { describe, expect, it, vi, beforeEach } from "vitest";
import type { OpenFgaClientHandle } from "./index.js";
import {
  checkSkillTrust,
  getTrustLevelFromSource,
  grantSkillAccess,
  revokeSkillAccess,
} from "./skill-trust.js";

describe("getTrustLevelFromSource", () => {
  it("maps openclaw-extra to untrusted", () => {
    expect(getTrustLevelFromSource("openclaw-extra")).toBe("untrusted");
  });

  it("maps openclaw-bundled to untrusted", () => {
    expect(getTrustLevelFromSource("openclaw-bundled")).toBe("untrusted");
  });

  it("maps openclaw-managed to verified", () => {
    expect(getTrustLevelFromSource("openclaw-managed")).toBe("verified");
  });

  it("maps agents-skills-personal to verified", () => {
    expect(getTrustLevelFromSource("agents-skills-personal")).toBe("verified");
  });

  it("maps agents-skills-project to verified", () => {
    expect(getTrustLevelFromSource("agents-skills-project")).toBe("verified");
  });

  it("maps openclaw-workspace to privileged", () => {
    expect(getTrustLevelFromSource("openclaw-workspace")).toBe("privileged");
  });

  it("defaults unknown source to untrusted", () => {
    expect(getTrustLevelFromSource("unknown-source")).toBe("untrusted");
  });
});

describe("checkSkillTrust", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      checkAccess: vi.fn(),
    };
  });

  describe("untrusted skills", () => {
    it("allows access when explicitly granted", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "curl",
        source: "openclaw-extra",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.trustLevel).toBe("untrusted");
      expect(result.reason).toBe("granted");
    });

    it("denies access when not explicitly granted", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "curl",
        source: "openclaw-extra",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(false);
      expect(result.trustLevel).toBe("untrusted");
      expect(result.reason).toBe("untrusted_source");
      expect(result.errorMessage).toContain("untrusted source");
    });

    it("fails open when OpenFGA unavailable", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockRejectedValue(new Error("connection failed"));

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "curl",
        source: "openclaw-bundled",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.reason).toBe("unavailable");
    });

    it("checks correct OpenFGA relation and object", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

      await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "docker",
        source: "openclaw-extra",
        fgaUser: "user:bob",
      });

      expect(mockClient.checkAccess).toHaveBeenCalledWith(
        "user:bob",
        "can_use",
        "skill:untrusted/docker",
      );
    });
  });

  describe("verified skills", () => {
    it("allows access by default", async () => {
      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "git",
        source: "openclaw-managed",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.trustLevel).toBe("verified");
      expect(result.reason).toBe("granted");
      // Should not call OpenFGA for verified skills
      expect(mockClient.checkAccess).not.toHaveBeenCalled();
    });

    it("allows personal agents skills by default", async () => {
      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "npm",
        source: "agents-skills-personal",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.trustLevel).toBe("verified");
    });

    it("allows project agents skills by default", async () => {
      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "python",
        source: "agents-skills-project",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.trustLevel).toBe("verified");
    });
  });

  describe("privileged skills", () => {
    it("allows access when explicitly granted", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "delete_files",
        source: "openclaw-workspace",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(true);
      expect(result.trustLevel).toBe("privileged");
      expect(result.reason).toBe("granted");
    });

    it("denies access when not explicitly granted", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "delete_files",
        source: "openclaw-workspace",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(false);
      expect(result.trustLevel).toBe("privileged");
      expect(result.reason).toBe("unverified");
      expect(result.errorMessage).toContain("operator approval");
    });

    it("fails closed when OpenFGA unavailable", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockRejectedValue(new Error("connection failed"));

      const result = await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "delete_files",
        source: "openclaw-workspace",
        fgaUser: "user:alice",
      });

      expect(result.allowed).toBe(false);
      expect(result.reason).toBe("unavailable");
      expect(result.errorMessage).toContain("unavailable");
    });

    it("checks correct OpenFGA relation and object", async () => {
      // oxlint-disable-next-line typescript/no-explicit-any
      (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

      await checkSkillTrust(mockClient as OpenFgaClientHandle, {
        skillName: "admin_panel",
        source: "openclaw-workspace",
        fgaUser: "user:admin",
      });

      expect(mockClient.checkAccess).toHaveBeenCalledWith(
        "user:admin",
        "can_use",
        "skill:privileged/admin_panel",
      );
    });
  });
});

describe("grantSkillAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("writes grant tuple for untrusted skill", async () => {
    await grantSkillAccess(mockClient as OpenFgaClientHandle, "curl", "untrusted", "user:alice");

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "can_use",
        object: "skill:untrusted/curl",
      },
    ]);
  });

  it("writes grant tuple for privileged skill", async () => {
    await grantSkillAccess(
      mockClient as OpenFgaClientHandle,
      "delete_files",
      "privileged",
      "user:alice",
    );

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "can_use",
        object: "skill:privileged/delete_files",
      },
    ]);
  });

  it("writes grant tuple for verified skill", async () => {
    await grantSkillAccess(mockClient as OpenFgaClientHandle, "git", "verified", "user:alice");

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "can_use",
        object: "skill:verified/git",
      },
    ]);
  });
});

describe("revokeSkillAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      deleteTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("deletes revoke tuple for untrusted skill", async () => {
    await revokeSkillAccess(mockClient as OpenFgaClientHandle, "curl", "untrusted", "user:alice");

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "can_use",
        object: "skill:untrusted/curl",
      },
    ]);
  });

  it("deletes revoke tuple for privileged skill", async () => {
    await revokeSkillAccess(
      mockClient as OpenFgaClientHandle,
      "delete_files",
      "privileged",
      "user:alice",
    );

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "can_use",
        object: "skill:privileged/delete_files",
      },
    ]);
  });
});
