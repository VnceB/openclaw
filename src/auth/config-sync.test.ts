import { describe, expect, it, vi, beforeEach } from "vitest";
import type { OpenClawConfig } from "../config/config.js";
import { syncConfigToOpenFga } from "./config-sync.js";
import type { OpenFgaClientHandle } from "./index.js";

describe("syncConfigToOpenFga", () => {
  let mockClient: Partial<OpenFgaClientHandle>;

  beforeEach(() => {
    mockClient = {
      writeTuples: vi.fn().mockResolvedValue(undefined),
    };
  });

  it("syncs agent from config", async () => {
    const config: OpenClawConfig = {
      agents: {
        list: [
          {
            id: "my-agent",
            tools: {
              allow: ["send_message", "read_file"],
              deny: ["delete_file"],
            },
          },
        ],
      },
    };

    await syncConfigToOpenFga({
      config,
      client: mockClient as OpenFgaClientHandle,
      operatorUser: "user:alice",
    });

    expect(mockClient.writeTuples).toHaveBeenCalled();
    // oxlint-disable-next-line typescript/no-explicit-any
    const tuples = (mockClient.writeTuples as any).mock.calls[0][0];

    // Should include operator
    expect(tuples).toContainEqual({
      user: "user:alice",
      relation: "operator",
      object: "gateway:main",
    });

    // Should include agent
    expect(tuples).toContainEqual({
      user: "agent:my-agent",
      relation: "exists",
      object: "agent:main",
    });

    // Should include allowed tools
    expect(tuples).toContainEqual({
      user: "agent:my-agent",
      relation: "parent_agent",
      object: "tool:my-agent/send_message",
    });
    expect(tuples).toContainEqual({
      user: "agent:my-agent",
      relation: "parent_agent",
      object: "tool:my-agent/read_file",
    });

    // Should include denied tools
    expect(tuples).toContainEqual({
      user: "agent:my-agent",
      relation: "parent_agent",
      object: "tool:my-agent/delete_file",
    });
  });

  it("syncs identity links to user entries", async () => {
    const config: OpenClawConfig = {
      session: {
        identityLinks: {
          alice: ["discord:alice#0001", "telegram:alice123"],
          bob: ["signal:bob_id"],
        },
      },
    };

    await syncConfigToOpenFga({
      config,
      client: mockClient as OpenFgaClientHandle,
    });

    expect(mockClient.writeTuples).toHaveBeenCalled();
    // oxlint-disable-next-line typescript/no-explicit-any
    const tuples = (mockClient.writeTuples as any).mock.calls[0][0];

    // Should create user entries
    expect(tuples).toContainEqual({
      user: "user:alice",
      relation: "exists",
      object: "user:main",
    });
    expect(tuples).toContainEqual({
      user: "user:bob",
      relation: "exists",
      object: "user:main",
    });
  });

  it("handles empty config gracefully", async () => {
    const config: OpenClawConfig = {};

    const result = await syncConfigToOpenFga({
      config,
      client: mockClient as OpenFgaClientHandle,
    });

    expect(result.created).toBe(0);
    expect(result.deleted).toBe(0);
  });

  it("handles config with only operator", async () => {
    const config: OpenClawConfig = {};

    await syncConfigToOpenFga({
      config,
      client: mockClient as OpenFgaClientHandle,
      operatorUser: "user:admin",
    });

    expect(mockClient.writeTuples).toHaveBeenCalled();
    // oxlint-disable-next-line typescript/no-explicit-any
    const tuples = (mockClient.writeTuples as any).mock.calls[0][0];

    expect(tuples).toHaveLength(1);
    expect(tuples[0]).toEqual({
      user: "user:admin",
      relation: "operator",
      object: "gateway:main",
    });
  });

  it("returns sync counts", async () => {
    const config: OpenClawConfig = {
      agents: {
        list: [
          {
            id: "agent1",
          },
        ],
      },
    };

    const result = await syncConfigToOpenFga({
      config,
      client: mockClient as OpenFgaClientHandle,
      operatorUser: "user:alice",
    });

    expect(result.created).toBeGreaterThan(0);
    expect(result.deleted).toBe(0);
    expect(result.unchanged).toBe(0);
  });

  it("propagates write errors", async () => {
    const config: OpenClawConfig = {
      agents: {
        list: [{ id: "agent1" }],
      },
    };

    // oxlint-disable-next-line typescript/no-explicit-any
    (mockClient.writeTuples as any).mockRejectedValue(new Error("write failed"));

    await expect(
      syncConfigToOpenFga({
        config,
        client: mockClient as OpenFgaClientHandle,
      }),
    ).rejects.toThrow("write failed");
  });
});
