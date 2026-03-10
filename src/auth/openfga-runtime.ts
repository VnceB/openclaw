/**
 * Module-level singleton for gateway-scoped OpenFGA state.
 *
 * Follows the subagent registry pattern: shared state via direct imports,
 * avoiding the need to thread handles through GatewayRequestContext.
 */

import type { OpenClawConfig } from "../config/config.js";
import { createSubsystemLogger } from "../logging/subsystem.js";
import { syncConfigToOpenFga } from "./config-sync.js";
import type { IdentityResolver } from "./identity-resolver.js";
import { createIdentityResolver } from "./identity-resolver.js";
import type { OpenFgaClientHandle } from "./openfga-client.js";
import { createOpenFgaClientHandle } from "./openfga-client.js";

const log = createSubsystemLogger("auth/openfga");

let activeHandle: OpenFgaClientHandle | null = null;
let activeIdentityResolver: IdentityResolver | null = null;

export async function initOpenFgaRuntime(cfg: OpenClawConfig): Promise<void> {
  if (cfg.openfga?.enabled !== true) {
    activeHandle = null;
    activeIdentityResolver = null;
    return;
  }

  const openfga = cfg.openfga;

  const handle = await createOpenFgaClientHandle({
    enabled: true,
    endpoint: openfga.endpoint ?? "http://localhost:8080",
    storeId: openfga.storeId,
    storeName: openfga.storeName ?? "openclaw",
    failPolicy: openfga.failPolicy ?? "open",
  });
  activeHandle = handle;

  activeIdentityResolver = createIdentityResolver({
    identityLinks: cfg.session?.identityLinks,
    cacheTtlMs: openfga.cache?.identityTtlMs,
  });

  // Initial tuple sync from config
  await syncConfigToOpenFga({ config: cfg, client: handle });
  log.info("OpenFGA runtime initialized");
}

export function getOpenFgaHandle(): OpenFgaClientHandle | null {
  return activeHandle;
}

export function getOpenFgaIdentityResolver(): IdentityResolver | null {
  return activeIdentityResolver;
}

export async function reinitOpenFgaRuntime(cfg: OpenClawConfig): Promise<void> {
  disposeOpenFgaRuntime();
  await initOpenFgaRuntime(cfg);
}

export function disposeOpenFgaRuntime(): void {
  activeHandle?.dispose();
  activeHandle = null;
  activeIdentityResolver = null;
}
