/**
 * Cross-agent delegation authorization using OpenFGA.
 *
 * Controls when agent A can invoke tools on behalf of agent B (or in agent B's session).
 * This includes:
 * - sessions_send: agent A sends a message into agent B's session
 * - sessions_spawn: agent A spawns agent B as a subagent
 *
 * Delegation requires explicit approval from a gateway operator via OpenFGA tuples.
 */

import type { OpenFgaClientHandle } from "./openfga-client.js";

export type AgentDelegationContext = {
  /** Source agent ID (the agent initiating the delegation). */
  sourceAgentId: string;
  /** Target agent ID (the agent whose session/tools are being invoked). */
  targetAgentId: string;
  /** Canonical user string (e.g., "user:alice") — optional, for audit trail. */
  fgaUser?: string;
  /** Tool names being delegated, if any (e.g., ["send_message", "read_file"]). */
  toolNames?: string[];
};

export type AgentDelegationCheckResult = {
  allowed: boolean;
  reason?: "granted" | "denied" | "no_approval" | "unavailable" | "disabled";
  errorMessage?: string;
};

/**
 * Check if agent A can delegate to agent B using OpenFGA.
 *
 * This runs AFTER static agent-to-agent policy checks. It adds an additional
 * layer of fine-grained authorization that requires explicit approval.
 *
 * @param client OpenFGA client handle
 * @param context Delegation context
 * @returns Delegation check result
 */
export async function checkAgentDelegation(
  client: OpenFgaClientHandle,
  context: AgentDelegationContext,
): Promise<AgentDelegationCheckResult> {
  try {
    // Check if source agent can delegate to target agent
    const result = await client.checkAccess(
      `agent:${context.sourceAgentId}`,
      "can_delegate",
      `agent:${context.targetAgentId}`,
    );

    if (result.allowed) {
      return { allowed: true, reason: "granted" };
    }

    return {
      allowed: false,
      reason: "no_approval",
      errorMessage: `Agent "${context.sourceAgentId}" is not approved to delegate to agent "${context.targetAgentId}". Request approval from a gateway operator.`,
    };
  } catch {
    // OpenFGA unavailable — fail-open (allow delegation but warn)
    return {
      allowed: true,
      reason: "unavailable",
      errorMessage: `Note: Authorization service temporarily unavailable; allowing delegation from "${context.sourceAgentId}" to "${context.targetAgentId}".`,
    };
  }
}

/**
 * Grant an agent the ability to delegate to another agent.
 *
 * Convenience helper for admin operations.
 */
export async function grantAgentDelegation(
  client: OpenFgaClientHandle,
  sourceAgentId: string,
  targetAgentId: string,
): Promise<void> {
  const tuples = [
    {
      user: `agent:${sourceAgentId}`,
      relation: "can_delegate",
      object: `agent:${targetAgentId}`,
    },
  ];

  await client.writeTuples(tuples);
}

/**
 * Revoke an agent's ability to delegate to another agent.
 */
export async function revokeAgentDelegation(
  client: OpenFgaClientHandle,
  sourceAgentId: string,
  targetAgentId: string,
): Promise<void> {
  const tuples = [
    {
      user: `agent:${sourceAgentId}`,
      relation: "can_delegate",
      object: `agent:${targetAgentId}`,
    },
  ];

  await client.deleteTuples(tuples);
}

/**
 * Grant an agent permission to invoke a tool in the context of cross-agent delegation.
 *
 * This restricts which tools a delegating agent can invoke on the target agent.
 */
export async function grantDelegatedToolAccess(
  client: OpenFgaClientHandle,
  sourceAgentId: string,
  targetAgentId: string,
  toolName: string,
): Promise<void> {
  const tuples = [
    {
      user: `tool:${sourceAgentId}/${toolName}`,
      relation: "allowed_tool",
      object: `agent_delegation:${sourceAgentId}/${targetAgentId}/${toolName}`,
    },
  ];

  await client.writeTuples(tuples);
}

/**
 * Revoke an agent's permission to invoke a tool in cross-agent delegation.
 */
export async function revokeDelegatedToolAccess(
  client: OpenFgaClientHandle,
  sourceAgentId: string,
  targetAgentId: string,
  toolName: string,
): Promise<void> {
  const tuples = [
    {
      user: `tool:${sourceAgentId}/${toolName}`,
      relation: "allowed_tool",
      object: `agent_delegation:${sourceAgentId}/${targetAgentId}/${toolName}`,
    },
  ];

  await client.deleteTuples(tuples);
}
