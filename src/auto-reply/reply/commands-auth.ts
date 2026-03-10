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

    let message = "";
    try {
      const { getOpenFgaHandle } = await import("../../auth/openfga-runtime.js");
      const handle = getOpenFgaHandle();

      switch (authCmd.action) {
        case "status": {
          if (!handle) {
            message = "[Auth] OpenFGA client not initialized. Check gateway logs.";
          } else {
            const health = await handle.healthCheck();
            message = health.healthy
              ? "[Auth] OpenFGA: connected and healthy"
              : `[Auth] OpenFGA: unhealthy — ${health.error ?? "unknown error"}`;
          }
          break;
        }
        case "sync": {
          if (!handle) {
            message = "[Auth] OpenFGA client not initialized. Check gateway logs.";
          } else {
            const { syncConfigToOpenFga } = await import("../../auth/config-sync.js");
            const result = await syncConfigToOpenFga({ config: cfg, client: handle });
            message = `[Auth] Synced ${result.created} tuples to OpenFGA`;
          }
          break;
        }
        case "grant": {
          if (!handle) {
            message = "[Auth] OpenFGA client not initialized. Check gateway logs.";
          } else {
            await handle.writeTuples([
              { user: authCmd.target, relation: authCmd.privilege, object: "gateway:main" },
            ]);
            message = `[Auth] Granted ${authCmd.privilege} to ${authCmd.target}`;
          }
          break;
        }
        case "revoke": {
          if (!handle) {
            message = "[Auth] OpenFGA client not initialized. Check gateway logs.";
          } else {
            await handle.deleteTuples([
              { user: authCmd.target, relation: authCmd.privilege, object: "gateway:main" },
            ]);
            message = `[Auth] Revoked ${authCmd.privilege} from ${authCmd.target}`;
          }
          break;
        }
        case "check": {
          if (!handle) {
            message = "[Auth] OpenFGA client not initialized. Check gateway logs.";
          } else {
            const checks = ["operator", "can_use", "can_view"];
            const results = await handle.batchCheck(
              checks.map((r) => ({ user: authCmd.target, relation: r, object: "gateway:main" })),
            );
            const lines = checks.map((r, i) => `  ${r}: ${results[i].allowed ? "yes" : "no"}`);
            message = `[Auth] Permissions for ${authCmd.target}:\n${lines.join("\n")}`;
          }
          break;
        }
        case "list": {
          message =
            "[Auth] Listing tuples not supported by OpenFGA SDK batch API. Use /auth check <user> to inspect specific users.";
          break;
        }
      }
    } catch (err) {
      message = `[Auth] Command failed: ${err instanceof Error ? err.message : String(err)}`;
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

    let message = "";
    try {
      switch (skillCmd.action) {
        case "set": {
          const { getOpenFgaHandle, getOpenFgaIdentityResolver } =
            await import("../../auth/openfga-runtime.js");
          const handle = getOpenFgaHandle();
          if (!handle) {
            message = "[Skill] OpenFGA client not initialized. Check gateway logs.";
          } else {
            const resolver = getOpenFgaIdentityResolver();
            const fgaUser =
              resolver?.resolve({
                channel: params.command.channel,
                senderId: params.command.isAuthorizedSender ? "operator" : "unknown",
              })?.fgaUser ?? "user:operator";
            const { grantSkillAccess } = await import("../../auth/skill-trust.js");
            await grantSkillAccess(handle, skillCmd.skillName, skillCmd.trustLevel, fgaUser);
            message = `[Skill] Set ${skillCmd.skillName} to trust level: ${skillCmd.trustLevel}`;
          }
          break;
        }
        case "list": {
          message =
            "[Skill] Skill trust levels are derived from source directories:\n" +
            "  untrusted: openclaw-extra, openclaw-bundled\n" +
            "  verified: openclaw-managed, agents-skills-personal, agents-skills-project\n" +
            "  privileged: openclaw-workspace";
          break;
        }
      }
    } catch (err) {
      message = `[Skill] Command failed: ${err instanceof Error ? err.message : String(err)}`;
    }

    return { shouldContinue: false, reply: { text: message } };
  }

  return null;
};
