/**
 * Authorization management slash commands.
 *
 * /auth grant — Grant user/agent/skill access
 * /auth revoke — Revoke user/agent/skill access
 * /auth check — Check authorization status
 * /auth list — List all authorizations
 * /auth status — Show auth system status
 * /auth sync — Sync config to OpenFGA
 * /skill trust — Set skill trust tier
 */

import { rejectUnauthorizedCommand } from "./command-gates.js";
import type { CommandHandler } from "./commands-types.js";

type AuthCommand =
  | { action: "grant"; target: string; privilege: string }
  | { action: "revoke"; target: string; privilege: string }
  | { action: "check"; target: string }
  | { action: "list" }
  | { action: "status" }
  | { action: "sync" }
  | { action: "error"; message: string };

type SkillTrustCommand =
  | { action: "set"; skillName: string; trustLevel: "untrusted" | "verified" | "privileged" }
  | { action: "list" }
  | { action: "error"; message: string };

function parseAuthCommand(raw: string): AuthCommand | null {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("/auth")) {
    return null;
  }
  const rest = trimmed.slice("/auth".length).trim();
  if (!rest) {
    return { action: "list" };
  }

  const tokens = rest.split(/\s+/);
  const action = tokens[0]?.toLowerCase();

  switch (action) {
    case "grant":
      if (tokens.length < 3) {
        return { action: "error", message: "Usage: /auth grant <target> <privilege>" };
      }
      return { action: "grant", target: tokens[1], privilege: tokens.slice(2).join(" ") };

    case "revoke":
      if (tokens.length < 3) {
        return { action: "error", message: "Usage: /auth revoke <target> <privilege>" };
      }
      return { action: "revoke", target: tokens[1], privilege: tokens.slice(2).join(" ") };

    case "check":
      if (tokens.length < 2) {
        return { action: "error", message: "Usage: /auth check <target>" };
      }
      return { action: "check", target: tokens.slice(1).join(" ") };

    case "list":
      return { action: "list" };

    case "status":
      return { action: "status" };

    case "sync":
      return { action: "sync" };

    default:
      return { action: "error", message: `Unknown auth action: ${action}` };
  }
}

function parseSkillTrustCommand(raw: string): SkillTrustCommand | null {
  const trimmed = raw.trim();
  if (!trimmed.toLowerCase().startsWith("/skill trust")) {
    return null;
  }
  const rest = trimmed.slice("/skill trust".length).trim();
  if (!rest) {
    return { action: "list" };
  }

  const tokens = rest.split(/\s+/);
  const trustLevels = new Set(["untrusted", "verified", "privileged"]);

  if (tokens.length < 2) {
    return { action: "error", message: "Usage: /skill trust <skill-name> <level>" };
  }

  const skillName = tokens[0];
  const trustLevel = tokens[1]?.toLowerCase();

  if (!trustLevels.has(trustLevel)) {
    return {
      action: "error",
      message: `Unknown trust level: ${trustLevel}. Use: untrusted, verified, or privileged.`,
    };
  }

  return {
    action: "set",
    skillName,
    trustLevel: trustLevel as "untrusted" | "verified" | "privileged",
  };
}

/**
 * Handle /auth and /skill trust commands.
 *
 * Requires operator authorization to execute. Commands are feature-gated
 * by openfga.enabled config flag.
 */
export const handleAuthCommand: CommandHandler = async (params, allowTextCommands) => {
  if (!allowTextCommands) {
    return null;
  }

  const cfg = params.cfg;

  // Check if this is an auth command
  const authCmd = parseAuthCommand(params.command.commandBodyNormalized);
  const skillCmd = parseSkillTrustCommand(params.command.commandBodyNormalized);

  if (!authCmd && !skillCmd) {
    return null;
  }

  // Feature gate: auth commands only work if OpenFGA is enabled
  if (!cfg.openfga?.enabled) {
    return {
      shouldContinue: false,
      reply: {
        text: "Authorization commands are disabled. Set `openfga.enabled=true` to enable.",
      },
    };
  }

  // Check for operator authorization
  const unauthorized = rejectUnauthorizedCommand(params, "/auth");
  if (unauthorized) {
    return unauthorized;
  }

  // Handle /auth commands
  if (authCmd) {
    if (authCmd.action === "error") {
      return {
        shouldContinue: false,
        reply: { text: `⚠️ ${authCmd.message}` },
      };
    }

    // TODO: Implement auth commands when OpenFGA client is wired to gateway
    // For now, return placeholder responses
    let message = "";
    switch (authCmd.action) {
      case "grant":
        message = `[Auth] Would grant ${authCmd.privilege} to ${authCmd.target}`;
        break;
      case "revoke":
        message = `[Auth] Would revoke ${authCmd.privilege} from ${authCmd.target}`;
        break;
      case "check":
        message = `[Auth] Authorization check for ${authCmd.target} not yet implemented`;
        break;
      case "list":
        message = `[Auth] Authorization list not yet implemented`;
        break;
      case "status":
        message = `[Auth] Authorization service status: OpenFGA integration pending`;
        break;
      case "sync":
        message = `[Auth] Would sync config to OpenFGA`;
        break;
    }
    return { shouldContinue: false, reply: { text: message } };
  }

  // Handle /skill trust commands
  if (skillCmd) {
    if (skillCmd.action === "error") {
      return {
        shouldContinue: false,
        reply: { text: `⚠️ ${skillCmd.message}` },
      };
    }

    // TODO: Implement skill trust commands when OpenFGA client is wired
    let message = "";
    switch (skillCmd.action) {
      case "set":
        message = `[Skill] Would set ${skillCmd.skillName} to trust level: ${skillCmd.trustLevel}`;
        break;
      case "list":
        message = `[Skill] Skill trust list not yet implemented`;
        break;
    }
    return { shouldContinue: false, reply: { text: message } };
  }

  return null;
};
