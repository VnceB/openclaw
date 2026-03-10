/**
 * Tool-level authorization checks using OpenFGA.
 *
 * This module checks if a user can invoke a specific tool on an agent,
 * running AFTER the static policy check. It's additive restriction only —
 * static policy always wins.
 */
import type { TupleKey } from "./index.js";
import type { OpenFgaClientHandle } from "./openfga-client.js";

export type ToolAuthorizationContext = {
  /** Canonical user string (e.g., "user:alice"). */
  fgaUser: string;
  /** Agent ID (e.g., "my-agent"). */
  agentId: string;
  /** Tool name (e.g., "send_message"). */
  toolName: string;
};

export type ToolAuthorizationResult = {
  allowed: boolean;
  reason?: "granted" | "denied" | "unavailable" | "disabled";
  errorMessage?: string;
};

/**
 * Check if a user can invoke a tool on an agent using OpenFGA.
 *
 * This runs AFTER static tool policy has already allowed the tool.
 * It's an additional authorization check that can deny access.
 *
 * @param client OpenFGA client handle
 * @param context Tool authorization context
 * @returns Authorization result with optional error message for the LLM
 */
export async function checkToolAuthorization(
  client: OpenFgaClientHandle,
  context: ToolAuthorizationContext,
): Promise<ToolAuthorizationResult> {
  try {
    const result = await client.checkAccess(
      context.fgaUser,
      "can_invoke",
      `tool:${context.agentId}:${context.toolName}`,
    );

    if (result.allowed) {
      return { allowed: true, reason: "granted" };
    }

    return {
      allowed: false,
      reason: "denied",
      errorMessage: `Authorization denied: you do not have permission to use the "${context.toolName}" tool on this agent. Contact an agent admin to request access.`,
    };
  } catch {
    // OpenFGA unavailable — fail-open (allow) with warning
    return {
      allowed: true,
      reason: "unavailable",
      errorMessage: `Note: Authorization service temporarily unavailable; allowing tool access.`,
    };
  }
}

/**
 * Write tuples to allow a user to invoke a tool on an agent.
 *
 * Convenience helper for admin operations that grant tool access.
 */
export async function grantToolAccess(
  client: OpenFgaClientHandle,
  context: ToolAuthorizationContext,
): Promise<void> {
  const tuples: TupleKey[] = [
    {
      user: context.fgaUser,
      relation: "allowed_user",
      object: `tool:${context.agentId}:${context.toolName}`,
    },
  ];
  await client.writeTuples(tuples);
}

/**
 * Write tuples to deny a user from invoking a tool on an agent.
 */
export async function denyToolAccess(
  client: OpenFgaClientHandle,
  context: ToolAuthorizationContext,
): Promise<void> {
  const tuples: TupleKey[] = [
    {
      user: context.fgaUser,
      relation: "denied_user",
      object: `tool:${context.agentId}:${context.toolName}`,
    },
  ];
  await client.writeTuples(tuples);
}
