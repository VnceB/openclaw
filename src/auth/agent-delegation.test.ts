import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  checkAgentDelegation,
  grantAgentDelegation,
  revokeAgentDelegation,
  grantDelegatedToolAccess,
  revokeDelegatedToolAccess,
} from "./agent-delegation.js";
import type { OpenFgaClientHandle } from "./index.js";

describe("checkAgentDelegation", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      checkAccess: vi.fn(),
    };
  });

  it("allows delegation when approved", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

    const result = await checkAgentDelegation(mockClient as OpenFgaClientHandle, {
      sourceAgentId: "agent-a",
      targetAgentId: "agent-b",
    });

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("granted");
  });

  it("denies delegation when not approved", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

    const result = await checkAgentDelegation(mockClient as OpenFgaClientHandle, {
      sourceAgentId: "agent-a",
      targetAgentId: "agent-b",
    });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("no_approval");
    expect(result.errorMessage).toContain("agent-a");
    expect(result.errorMessage).toContain("agent-b");
  });

  it("fails open when OpenFGA unavailable", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockRejectedValue(new Error("connection failed"));

    const result = await checkAgentDelegation(mockClient as OpenFgaClientHandle, {
      sourceAgentId: "agent-a",
      targetAgentId: "agent-b",
    });

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("unavailable");
  });

  it("checks correct OpenFGA relation and object", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

    await checkAgentDelegation(mockClient as OpenFgaClientHandle, {
      sourceAgentId: "worker",
      targetAgentId: "manager",
    });

    expect(mockClient.checkAccess).toHaveBeenCalledWith(
      "agent:worker",
      "can_delegate",
      "agent:manager",
    );
  });

  it("includes source and target agent IDs in error message", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

    const result = await checkAgentDelegation(mockClient as OpenFgaClientHandle, {
      sourceAgentId: "child-agent",
      targetAgentId: "parent-agent",
    });

    expect(result.errorMessage).toContain("child-agent");
    expect(result.errorMessage).toContain("parent-agent");
  });
});

describe("grantAgentDelegation", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("writes grant tuple", async () => {
    await grantAgentDelegation(mockClient as OpenFgaClientHandle, "agent-a", "agent-b");

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "agent:agent-a",
        relation: "can_delegate",
        object: "agent:agent-b",
      },
    ]);
  });

  it("grants delegation with agent prefixes", async () => {
    await grantAgentDelegation(mockClient as OpenFgaClientHandle, "worker", "manager");

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "agent:worker",
        relation: "can_delegate",
        object: "agent:manager",
      },
    ]);
  });
});

describe("revokeAgentDelegation", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      deleteTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("deletes revoke tuple", async () => {
    await revokeAgentDelegation(mockClient as OpenFgaClientHandle, "agent-a", "agent-b");

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "agent:agent-a",
        relation: "can_delegate",
        object: "agent:agent-b",
      },
    ]);
  });

  it("revokes delegation with agent prefixes", async () => {
    await revokeAgentDelegation(mockClient as OpenFgaClientHandle, "worker", "manager");

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "agent:worker",
        relation: "can_delegate",
        object: "agent:manager",
      },
    ]);
  });
});

describe("grantDelegatedToolAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("grants tool access for delegation", async () => {
    await grantDelegatedToolAccess(
      mockClient as OpenFgaClientHandle,
      "agent-a",
      "agent-b",
      "send_message",
    );

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "tool:agent-a/send_message",
        relation: "allowed_tool",
        object: "agent_delegation:agent-a/agent-b/send_message",
      },
    ]);
  });

  it("grants tool access with different tool names", async () => {
    await grantDelegatedToolAccess(
      mockClient as OpenFgaClientHandle,
      "worker",
      "manager",
      "read_file",
    );

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "tool:worker/read_file",
        relation: "allowed_tool",
        object: "agent_delegation:worker/manager/read_file",
      },
    ]);
  });
});

describe("revokeDelegatedToolAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      deleteTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("revokes tool access for delegation", async () => {
    await revokeDelegatedToolAccess(
      mockClient as OpenFgaClientHandle,
      "agent-a",
      "agent-b",
      "send_message",
    );

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "tool:agent-a/send_message",
        relation: "allowed_tool",
        object: "agent_delegation:agent-a/agent-b/send_message",
      },
    ]);
  });

  it("revokes tool access with different tool names", async () => {
    await revokeDelegatedToolAccess(
      mockClient as OpenFgaClientHandle,
      "worker",
      "manager",
      "delete_file",
    );

    expect(mockClient.deleteTuples).toHaveBeenCalledWith([
      {
        user: "tool:worker/delete_file",
        relation: "allowed_tool",
        object: "agent_delegation:worker/manager/delete_file",
      },
    ]);
  });
});
