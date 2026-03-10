import { describe, expect, it, vi, beforeEach } from "vitest";
import type { OpenFgaClientHandle } from "./index.js";
import { checkToolAuthorization, denyToolAccess, grantToolAccess } from "./tool-authorization.js";

describe("checkToolAuthorization", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      checkAccess: vi.fn(),
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("returns allowed when access is granted", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

    const result = await checkToolAuthorization(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "my-agent",
      toolName: "send_message",
    });

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("granted");
  });

  it("returns denied when access is not granted", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

    const result = await checkToolAuthorization(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "my-agent",
      toolName: "send_message",
    });

    expect(result.allowed).toBe(false);
    expect(result.reason).toBe("denied");
    expect(result.errorMessage).toContain("send_message");
  });

  it("returns unavailable and allows when OpenFGA throws", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockRejectedValue(new Error("connection failed"));

    const result = await checkToolAuthorization(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "my-agent",
      toolName: "send_message",
    });

    expect(result.allowed).toBe(true);
    expect(result.reason).toBe("unavailable");
  });

  it("checks correct OpenFGA relation and object", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: true });

    await checkToolAuthorization(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "agent-x",
      toolName: "read_config",
    });

    expect(mockClient.checkAccess).toHaveBeenCalledWith(
      "user:alice",
      "can_invoke",
      "tool:agent-x:read_config",
    );
  });

  it("includes error message for LLM when denied", async () => {
    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.checkAccess as any).mockResolvedValue({ allowed: false });

    const result = await checkToolAuthorization(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:bob",
      agentId: "main",
      toolName: "delete_user",
    });

    expect(result.errorMessage).toContain("delete_user");
    expect(result.errorMessage?.toLowerCase()).toContain("agent admin");
  });
});

describe("grantToolAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("writes grant tuple", async () => {
    await grantToolAccess(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "my-agent",
      toolName: "send_message",
    });

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "allowed_user",
        object: "tool:my-agent:send_message",
      },
    ]);
  });
});

describe("denyToolAccess", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("writes deny tuple", async () => {
    await denyToolAccess(mockClient as OpenFgaClientHandle, {
      fgaUser: "user:alice",
      agentId: "my-agent",
      toolName: "send_message",
    });

    expect(mockClient.writeTuples).toHaveBeenCalledWith([
      {
        user: "user:alice",
        relation: "denied_user",
        object: "tool:my-agent:send_message",
      },
    ]);
  });
});
