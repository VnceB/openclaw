/**
 * Skill trust tiers and authorization using OpenFGA.
 *
 * Skills are assigned trust levels based on their source directory:
 * - untrusted: external/third-party skills
 * - verified: user-installed/personal skills
 * - privileged: workspace-level skills (highest trust)
 *
 * A privileged skill's tools run with expanded capability and require
 * explicit authorization from the gateway operator.
 */

import type { OpenFgaClientHandle } from "./openfga-client.js";

export type SkillTrustLevel = "untrusted" | "verified" | "privileged";

export type SkillTrustContext = {
  /** Skill name (e.g., "git"). */
  skillName: string;
  /** Skill source directory (e.g., "openclaw-bundled"). */
  source: string;
  /** Canonical user string (e.g., "user:alice"). */
  fgaUser: string;
};

export type SkillTrustCheckResult = {
  allowed: boolean;
  trustLevel: SkillTrustLevel;
  reason?: "granted" | "untrusted_source" | "unverified" | "unavailable" | "disabled";
  errorMessage?: string;
};

/**
 * Map skill source to trust level.
 *
 * Trust levels:
 * - untrusted: openclaw-extra, openclaw-bundled
 * - verified: openclaw-managed, agents-skills-personal, agents-skills-project
 * - privileged: openclaw-workspace
 */
export function getTrustLevelFromSource(source: string): SkillTrustLevel {
  switch (source) {
    case "openclaw-extra":
    case "openclaw-bundled":
      return "untrusted";
    case "openclaw-managed":
    case "agents-skills-personal":
    case "agents-skills-project":
      return "verified";
    case "openclaw-workspace":
      return "privileged";
    default:
      // Unknown sources default to untrusted
      return "untrusted";
  }
}

/**
 * Check if a user can invoke a skill with a given trust level using OpenFGA.
 *
 * Untrusted skills have broad restrictions; privileged skills require explicit approval.
 * This runs AFTER tool-level authorization checks.
 *
 * @param client OpenFGA client handle
 * @param context Skill trust check context
 * @returns Trust check result with allow/deny decision
 */
export async function checkSkillTrust(
  client: OpenFgaClientHandle,
  context: SkillTrustContext,
): Promise<SkillTrustCheckResult> {
  const trustLevel = getTrustLevelFromSource(context.source);

  // Untrusted skills are blocked by default unless explicitly approved
  if (trustLevel === "untrusted") {
    try {
      const result = await client.checkAccess(
        context.fgaUser,
        "can_use",
        `skill:untrusted:${context.skillName}`,
      );

      if (result.allowed) {
        return {
          allowed: true,
          trustLevel,
          reason: "granted",
        };
      }

      return {
        allowed: false,
        trustLevel,
        reason: "untrusted_source",
        errorMessage: `The "${context.skillName}" skill is from an untrusted source. Ask an agent admin to explicitly grant access.`,
      };
    } catch {
      // OpenFGA unavailable — fail-open for untrusted
      return {
        allowed: true,
        trustLevel,
        reason: "unavailable",
        errorMessage: `Note: Authorization service temporarily unavailable; allowing untrusted skill "${context.skillName}".`,
      };
    }
  }

  // Verified skills are allowed by default
  if (trustLevel === "verified") {
    return {
      allowed: true,
      trustLevel,
      reason: "granted",
    };
  }

  // Privileged skills require explicit operator approval
  if (trustLevel === "privileged") {
    try {
      const result = await client.checkAccess(
        context.fgaUser,
        "can_use",
        `skill:privileged:${context.skillName}`,
      );

      if (result.allowed) {
        return {
          allowed: true,
          trustLevel,
          reason: "granted",
        };
      }

      return {
        allowed: false,
        trustLevel,
        reason: "unverified",
        errorMessage: `The "${context.skillName}" skill requires operator approval. Contact the gateway operator.`,
      };
    } catch {
      // OpenFGA unavailable — fail-closed for privileged
      return {
        allowed: false,
        trustLevel,
        reason: "unavailable",
        errorMessage: `Authorization service unavailable; denying privileged skill "${context.skillName}".`,
      };
    }
  }

  return {
    allowed: false,
    trustLevel,
    reason: "untrusted_source",
    errorMessage: `Unknown trust level for skill "${context.skillName}".`,
  };
}

/**
 * Grant a user access to an untrusted or privileged skill.
 *
 * Convenience helper for admin operations.
 */
export async function grantSkillAccess(
  client: OpenFgaClientHandle,
  skillName: string,
  trustLevel: SkillTrustLevel,
  fgaUser: string,
): Promise<void> {
  const relation =
    trustLevel === "untrusted" ? "can_use" : trustLevel === "privileged" ? "can_use" : "can_use";

  const tuples = [
    {
      user: fgaUser,
      relation,
      object: `skill:${trustLevel}:${skillName}`,
    },
  ];

  await client.writeTuples(tuples);
}

/**
 * Revoke a user's access to an untrusted or privileged skill.
 */
export async function revokeSkillAccess(
  client: OpenFgaClientHandle,
  skillName: string,
  trustLevel: SkillTrustLevel,
  fgaUser: string,
): Promise<void> {
  const relation =
    trustLevel === "untrusted" ? "can_use" : trustLevel === "privileged" ? "can_use" : "can_use";

  const tuples = [
    {
      user: fgaUser,
      relation,
      object: `skill:${trustLevel}:${skillName}`,
    },
  ];

  await client.deleteTuples(tuples);
}
