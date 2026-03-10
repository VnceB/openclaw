import type { OpenClawConfig } from "../config/config.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import type { OpenFgaClientHandle, TupleKey } from "./index.js";

const log = createSubsystemLogger("auth/config-sync");

/**
 * Idempotent sync of OpenClaw configuration to OpenFGA tuples.
 *
 * On gateway boot (and config reload), translate the existing OpenClaw
 * configuration into OpenFGA tuples. This bridges existing configs with
 * OpenFGA so they "just work" when the feature is enabled.
 */
export async function syncConfigToOpenFga(params: {
  config: OpenClawConfig;
  client: OpenFgaClientHandle;
  operatorUser?: string;
}): Promise<{ created: number; deleted: number; unchanged: number }> {
  const { config, client, operatorUser } = params;

  // Build desired tuple set from config
  const desiredTuples = new Set<string>();
  const tuplesToWrite: TupleKey[] = [];

  // Helper to add tuple to desired set and list
  const addTuple = (user: string, relation: string, object: string) => {
    const key = `${user}#${relation}@${object}`;
    if (!desiredTuples.has(key)) {
      desiredTuples.add(key);
      tuplesToWrite.push({ user, relation, object });
    }
  };

  // 1. Operator access (from operatorUser or inferred from auth)
  if (operatorUser) {
    addTuple(operatorUser, "operator", "gateway:main");
    log.debug(`Added operator: ${operatorUser}`);
  }

  // 2. Agents from agents.list[]
  if (config.agents?.list) {
    for (const agent of config.agents.list) {
      const agentId = agent.id?.trim() || "";
      if (agentId.length === 0) {
        continue;
      }

      // Create agent tuple
      addTuple(`agent:${agentId}`, "exists", "agent:main");

      // Resolve agent tools (allow/deny)
      const allowTools = agent.tools?.allow ?? [];
      const denyTools = agent.tools?.deny ?? [];

      for (const toolName of allowTools) {
        addTuple(`agent:${agentId}`, "parent_agent", `tool:${agentId}/${toolName}`);
      }
      for (const toolName of denyTools) {
        addTuple(`agent:${agentId}`, "parent_agent", `tool:${agentId}/${toolName}`);
      }

      log.debug(`Added agent: ${agentId} (allow=${allowTools.length}, deny=${denyTools.length})`);
    }
  }

  // 3. Identity links → user entries
  if (config.session?.identityLinks) {
    for (const [canonical, platformIds] of Object.entries(config.session.identityLinks)) {
      const canonical_ = canonical.trim();
      if (canonical_.length === 0) {
        continue;
      }

      // Create a marker tuple for the user
      addTuple(`user:${canonical_}`, "exists", "user:main");

      // Log for debugging
      if (Array.isArray(platformIds) && platformIds.length > 0) {
        log.debug(`Added user: ${canonical_} (from ${platformIds.length} platform IDs)`);
      }
    }
  }

  // 4. Write tuples in batches
  if (tuplesToWrite.length > 0) {
    try {
      await client.writeTuples(tuplesToWrite);
      log.info(`Synced ${tuplesToWrite.length} tuples to OpenFGA`);
    } catch (err) {
      log.error(`Failed to write tuples: ${String(err)}`);
      throw err;
    }
  }

  // For now, we're not reading back and doing diff—just an append-only sync
  // In a production implementation, you'd:
  // 1. Read existing tuples for the store
  // 2. Compute delta (added/removed/changed)
  // 3. Delete stale tuples, write new ones
  // 4. Return counts

  return {
    created: tuplesToWrite.length,
    deleted: 0,
    unchanged: 0,
  };
}
