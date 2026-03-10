import { describe, expect, it } from "vitest";
import { OPENCLAW_FGA_MODEL, OPENCLAW_FGA_MODEL_VERSION } from "./openfga-model.js";

describe("OPENCLAW_FGA_MODEL", () => {
  it("uses schema_version 1.1", () => {
    expect(OPENCLAW_FGA_MODEL.schema_version).toBe("1.1");
  });

  it("defines all expected types", () => {
    const typeNames = OPENCLAW_FGA_MODEL.type_definitions.map((t) => t.type);
    expect(typeNames).toEqual(
      expect.arrayContaining([
        "user",
        "team",
        "gateway",
        "agent",
        "tool",
        "skill",
        "session",
        "agent_delegation",
      ]),
    );
    expect(typeNames).toHaveLength(8);
  });

  it("user type has exists marker relation", () => {
    const user = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "user");
    expect(user).toBeDefined();
    expect(user!.relations).toHaveProperty("exists");
  });

  it("team type has member relation", () => {
    const team = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "team");
    expect(team!.relations).toHaveProperty("member");
    expect(team!.metadata?.relations?.member?.directly_related_user_types).toEqual([
      { type: "user" },
    ]);
  });

  it("gateway type has hierarchical privilege relations", () => {
    const gw = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "gateway");
    const relations = Object.keys(gw!.relations!);
    expect(relations).toEqual(
      expect.arrayContaining([
        "operator",
        "admin",
        "user",
        "viewer",
        "can_admin",
        "can_use",
        "can_view",
      ]),
    );
  });

  it("agent type has parent_gateway and can_use relations", () => {
    const agent = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "agent");
    const relations = Object.keys(agent!.relations!);
    expect(relations).toEqual(
      expect.arrayContaining(["parent_gateway", "operator", "allowed_user", "can_use"]),
    );
  });

  it("tool type uses difference for can_invoke", () => {
    const tool = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "tool");
    expect(tool!.relations!.can_invoke).toHaveProperty("difference");
  });

  it("skill type has marketplace governance relations", () => {
    const skill = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "skill");
    const relations = Object.keys(skill!.relations!);
    expect(relations).toEqual(
      expect.arrayContaining(["publisher", "allowed_gateway", "trusted", "can_install"]),
    );
  });

  it("session type has owner/participant with can_read/can_write", () => {
    const session = OPENCLAW_FGA_MODEL.type_definitions.find((t) => t.type === "session");
    const relations = Object.keys(session!.relations!);
    expect(relations).toEqual(
      expect.arrayContaining(["owner", "participant", "parent_agent", "can_read", "can_write"]),
    );
  });

  it("agent_delegation type has delegation relations", () => {
    const delegation = OPENCLAW_FGA_MODEL.type_definitions.find(
      (t) => t.type === "agent_delegation",
    );
    const relations = Object.keys(delegation!.relations!);
    expect(relations).toEqual(
      expect.arrayContaining([
        "source_agent",
        "target_agent",
        "approver",
        "allowed_tool",
        "can_delegate",
      ]),
    );
  });

  it("all direct-only relations have directly_related_user_types in metadata", () => {
    for (const typeDef of OPENCLAW_FGA_MODEL.type_definitions) {
      if (!typeDef.relations || !typeDef.metadata?.relations) {
        continue;
      }
      for (const [relName, relDef] of Object.entries(typeDef.relations)) {
        // Only check relations with direct assignment (this: {})
        if ("this" in relDef) {
          const meta = typeDef.metadata.relations[relName];
          expect(
            meta?.directly_related_user_types,
            `${typeDef.type}#${relName} should have directly_related_user_types`,
          ).toBeDefined();
          expect(meta.directly_related_user_types?.length).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe("OPENCLAW_FGA_MODEL_VERSION", () => {
  it("is a 64-character hex string (SHA-256)", () => {
    expect(OPENCLAW_FGA_MODEL_VERSION).toMatch(/^[0-9a-f]{64}$/);
  });

  it("is stable across repeated imports", async () => {
    // Re-import to verify determinism
    const { OPENCLAW_FGA_MODEL_VERSION: v2 } = await import("./openfga-model.js");
    expect(v2).toBe(OPENCLAW_FGA_MODEL_VERSION);
  });
});
