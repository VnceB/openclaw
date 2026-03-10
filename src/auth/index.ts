export type { AccessCheckResult, TupleKey, OpenFgaClientHandle } from "./openfga-client.js";
export { createOpenFgaClientHandle } from "./openfga-client.js";
export {
  OPENCLAW_FGA_MODEL,
  OPENCLAW_FGA_MODEL_VERSION,
  ensureAuthorizationModel,
} from "./openfga-model.js";
export type { ResolvedIdentity, IdentityResolver } from "./identity-resolver.js";
export { createIdentityResolver } from "./identity-resolver.js";
export { syncConfigToOpenFga } from "./config-sync.js";
export type { ToolAuthorizationContext, ToolAuthorizationResult } from "./tool-authorization.js";
export { checkToolAuthorization, grantToolAccess, denyToolAccess } from "./tool-authorization.js";
export type { SkillTrustLevel, SkillTrustContext, SkillTrustCheckResult } from "./skill-trust.js";
export {
  checkSkillTrust,
  getTrustLevelFromSource,
  grantSkillAccess,
  revokeSkillAccess,
} from "./skill-trust.js";
export type { AgentDelegationContext, AgentDelegationCheckResult } from "./agent-delegation.js";
export {
  checkAgentDelegation,
  grantAgentDelegation,
  revokeAgentDelegation,
  grantDelegatedToolAccess,
  revokeDelegatedToolAccess,
} from "./agent-delegation.js";
export {
  initOpenFgaRuntime,
  getOpenFgaHandle,
  getOpenFgaIdentityResolver,
  reinitOpenFgaRuntime,
  disposeOpenFgaRuntime,
} from "./openfga-runtime.js";
