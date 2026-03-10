import { createHash } from "node:crypto";
import type { OpenFgaClient } from "@openfga/sdk";
import type { TypeDefinition, WriteAuthorizationModelRequest } from "@openfga/sdk";

// Helper to create a "this" (direct) relation userset
const direct = (): { this: object } => ({ this: {} });

// Helper for computedUserset
const computed = (relation: string) => ({ computedUserset: { relation } });

// Helper for union
const union = (...children: ReturnType<typeof direct | typeof computed>[]) => ({
  union: { child: children },
});

// Helper for tupleToUserset
const tupleToUserset = (tupleset: string, computedRelation: string) => ({
  tupleToUserset: {
    tupleset: { relation: tupleset },
    computedUserset: { relation: computedRelation },
  },
});

// Helper for difference
const difference = (base: object, subtract: object) => ({
  difference: { base, subtract },
});

// Shorthand for RelationReference entries
const ref = (type: string, relation?: string) => (relation ? { type, relation } : { type });

/**
 * OpenClaw authorization model for OpenFGA (schema_version 1.1).
 *
 * Covers three use cases:
 * 1. Multi-user gateway access — per-user privilege levels
 * 2. Skill trust tiers — marketplace governance
 * 3. Cross-agent delegation — policy-controlled agent-to-agent tool invocation
 */
const typeDefinitions: TypeDefinition[] = [
  // Base user type
  {
    type: "user",
    relations: {
      exists: direct(),
    },
    metadata: {
      relations: {
        exists: { directly_related_user_types: [ref("user")] },
      },
    },
  },

  // Team grouping
  {
    type: "team",
    relations: {
      member: direct(),
    },
    metadata: {
      relations: {
        member: {
          directly_related_user_types: [ref("user")],
        },
      },
    },
  },

  // Gateway with hierarchical privilege levels
  {
    type: "gateway",
    relations: {
      operator: direct(),
      admin: direct(),
      user: direct(),
      viewer: direct(),
      can_admin: union(computed("operator"), computed("admin")),
      can_use: union(computed("can_admin"), computed("user")),
      can_view: union(computed("can_use"), computed("viewer")),
    },
    metadata: {
      relations: {
        operator: {
          directly_related_user_types: [ref("user")],
        },
        admin: {
          directly_related_user_types: [ref("user")],
        },
        user: {
          directly_related_user_types: [ref("user")],
        },
        viewer: {
          directly_related_user_types: [ref("user")],
        },
        can_admin: { directly_related_user_types: [] },
        can_use: { directly_related_user_types: [] },
        can_view: { directly_related_user_types: [] },
      },
    },
  },

  // Agent with parent gateway inheritance
  {
    type: "agent",
    relations: {
      exists: direct(),
      parent_gateway: direct(),
      operator: tupleToUserset("parent_gateway", "operator"),
      allowed_user: direct(),
      can_delegate: direct(),
      can_use: union(computed("operator"), computed("allowed_user")),
    },
    metadata: {
      relations: {
        exists: { directly_related_user_types: [ref("agent")] },
        parent_gateway: {
          directly_related_user_types: [ref("gateway")],
        },
        operator: { directly_related_user_types: [] },
        allowed_user: {
          directly_related_user_types: [ref("user"), ref("team", "member")],
        },
        can_delegate: {
          directly_related_user_types: [ref("agent")],
        },
        can_use: { directly_related_user_types: [] },
      },
    },
  },

  // Tool with deny-list support (difference userset)
  {
    type: "tool",
    relations: {
      parent_agent: direct(),
      allowed_user: direct(),
      denied_user: direct(),
      can_invoke: difference(tupleToUserset("parent_agent", "can_use"), computed("denied_user")),
    },
    metadata: {
      relations: {
        parent_agent: {
          directly_related_user_types: [ref("agent")],
        },
        allowed_user: {
          directly_related_user_types: [ref("user"), ref("team", "member")],
        },
        denied_user: {
          directly_related_user_types: [ref("user"), ref("team", "member")],
        },
        can_invoke: { directly_related_user_types: [] },
      },
    },
  },

  // Skill marketplace governance
  {
    type: "skill",
    relations: {
      publisher: direct(),
      allowed_gateway: direct(),
      trusted: direct(),
      can_use: direct(),
      can_install: computed("allowed_gateway"),
    },
    metadata: {
      relations: {
        publisher: {
          directly_related_user_types: [ref("user")],
        },
        allowed_gateway: {
          directly_related_user_types: [ref("gateway")],
        },
        trusted: {
          directly_related_user_types: [ref("user")],
        },
        can_use: {
          directly_related_user_types: [ref("user")],
        },
        can_install: { directly_related_user_types: [] },
      },
    },
  },

  // Session with owner/participant access
  {
    type: "session",
    relations: {
      owner: direct(),
      participant: direct(),
      parent_agent: direct(),
      can_read: union(computed("owner"), computed("participant")),
      can_write: union(computed("owner"), computed("participant")),
    },
    metadata: {
      relations: {
        owner: {
          directly_related_user_types: [ref("user")],
        },
        participant: {
          directly_related_user_types: [ref("user")],
        },
        parent_agent: {
          directly_related_user_types: [ref("agent")],
        },
        can_read: { directly_related_user_types: [] },
        can_write: { directly_related_user_types: [] },
      },
    },
  },

  // Cross-agent delegation
  {
    type: "agent_delegation",
    relations: {
      source_agent: direct(),
      target_agent: direct(),
      approver: direct(),
      allowed_tool: direct(),
      can_delegate: computed("approver"),
    },
    metadata: {
      relations: {
        source_agent: {
          directly_related_user_types: [ref("agent")],
        },
        target_agent: {
          directly_related_user_types: [ref("agent")],
        },
        approver: {
          directly_related_user_types: [ref("user")],
        },
        allowed_tool: {
          directly_related_user_types: [ref("tool")],
        },
        can_delegate: { directly_related_user_types: [] },
      },
    },
  },
];

export const OPENCLAW_FGA_MODEL: WriteAuthorizationModelRequest = {
  schema_version: "1.1",
  type_definitions: typeDefinitions,
};

/** Stable SHA-256 fingerprint of the serialized model (deterministic across runs). */
export const OPENCLAW_FGA_MODEL_VERSION: string = createHash("sha256")
  .update(JSON.stringify(OPENCLAW_FGA_MODEL))
  .digest("hex");

/**
 * Idempotent model write: reads the latest model, compares its fingerprint,
 * and only writes if changed.
 */
export async function ensureAuthorizationModel(
  client: OpenFgaClient,
): Promise<{ modelId: string; created: boolean }> {
  // Check if a model already exists
  const existing = await client.readLatestAuthorizationModel();
  if (existing.authorization_model?.id) {
    const existingDefs = existing.authorization_model.type_definitions ?? [];
    const existingFingerprint = createHash("sha256")
      .update(
        JSON.stringify({
          schema_version: "1.1",
          type_definitions: existingDefs,
        }),
      )
      .digest("hex");

    if (existingFingerprint === OPENCLAW_FGA_MODEL_VERSION) {
      return { modelId: existing.authorization_model.id, created: false };
    }
  }

  const result = await client.writeAuthorizationModel(OPENCLAW_FGA_MODEL);
  return {
    modelId: result.authorization_model_id,
    created: true,
  };
}
