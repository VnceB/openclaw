# OpenFGA Authorization Layer

Proof-of-concept fine-grained authorization for OpenClaw using [OpenFGA](https://openfga.dev), a Zanzibar-based relationship authorization system.

## Overview

Adds relationship-based access control covering three use cases:

1. **Multi-user gateway access** — per-user privilege levels (operator > admin > user > viewer)
2. **Skill trust tiers** — marketplace governance for community-contributed skills
3. **Cross-agent delegation** — policy-controlled agent-to-agent tool invocation

Feature-flagged off by default (`openfga.enabled: false` in `openclaw.json`).

## Configuration

```json
{
  "openfga": {
    "enabled": true,
    "endpoint": "http://localhost:8080",
    "storeName": "openclaw",
    "failPolicy": "open"
  }
}
```

| Field        | Description                                                                           |
| ------------ | ------------------------------------------------------------------------------------- |
| `enabled`    | Feature flag. `false` means the gateway behaves exactly like before.                  |
| `endpoint`   | OpenFGA API URL. Local binary or remote instance.                                     |
| `storeName`  | Store name. Auto-created if it doesn't exist.                                         |
| `failPolicy` | `"open"` = allow everything if OpenFGA is down. `"closed"` = deny everything if down. |

On gateway boot, the runtime:

1. Connects to OpenFGA and discovers/creates the store
2. Writes the authorization model (idempotent — skips if unchanged)
3. Syncs existing config to tuples (operator grants, agent definitions, identity links)
4. Initializes the identity resolver for mapping platform senders to canonical users

If OpenFGA isn't reachable at boot, the gateway logs a warning and falls back to static policy.

## Running OpenFGA locally

Grab the binary directly (no Docker needed):

```bash
# Download (arm64 example, change arch as needed)
curl -L -o /tmp/openfga.tar.gz \
  https://github.com/openfga/openfga/releases/latest/download/openfga_1.11.6_linux_arm64.tar.gz
tar xzf /tmp/openfga.tar.gz -C /tmp/ openfga

# Start with in-memory storage (no persistence)
/tmp/openfga run &

# Check it's up
curl http://localhost:8080/healthz
# {"status":"SERVING"}
```

For persistent storage, point it at PostgreSQL or MySQL. See the [OpenFGA docs](https://openfga.dev/docs/getting-started).

## What's enforced vs. what's modeled

Not everything in the authorization model is enforced at the code level today.

### Enforced (code-level, can't be bypassed by prompt injection)

- **Agent delegation.** The gateway checks OpenFGA before allowing `sessions_send` or `sessions_spawn`. The LLM can be tricked into wanting to delegate, but the TypeScript code blocks it before execution happens.
- **Identity resolution.** User identity comes from the platform (Slack user ID, Discord user ID), not from the message content. You can't prompt-inject your way into being someone else.

### Modeled but not yet enforced

- **Per-user tool invocation (`can_invoke`).** The check function exists in `tool-authorization.ts`, the model is correct, the tuples sync. But the tool execution path doesn't call it yet.
- **Gateway privilege levels (`can_use`, `can_view`).** The hierarchy works in OpenFGA, but there's no gate in the message handling path.
- **Skill trust tiers.** The auth logic works in isolation and passes tests, but it's not called during skill loading.

### Soft boundaries (can't be code-enforced)

- **Information disclosure through conversation.** A viewer can ask the agent about tool results that are already in the conversation context, and the agent will answer. This is the LLM talking, not a tool executing.
- **`failPolicy: "open"`** means if OpenFGA goes down, everything is allowed. Deliberate, but it's an attack surface.

## What's left to do

- Wire `checkToolInvocation()` into the actual tool execution path
- Add gateway-level `can_use`/`can_view` middleware to the message handling path
- Wire skill trust checks into the skill loading pipeline
- Expand `/auth` command beyond grant/revoke/check (listing, bulk operations, audit trails)
- Add per-tool allow-lists to `can_invoke` (currently deny-list only): change `can_invoke: can_use from parent_agent but not denied_user` to `can_invoke: (can_use from parent_agent or allowed_user) but not denied_user`
- Caching and batching for high-volume gateways
- Operational guidance for running OpenFGA in production (persistence, monitoring, alerting)
- Review the authorization model against OpenClaw's actual threat model

## File layout

| File                    | Purpose                                                     |
| ----------------------- | ----------------------------------------------------------- |
| `openfga-model.ts`      | Authorization model definition (schema 1.1)                 |
| `openfga-client.ts`     | OpenFGA SDK wrapper with health checks and batch operations |
| `openfga-runtime.ts`    | Gateway lifecycle singleton (init/dispose/reload)           |
| `config-sync.ts`        | Syncs `openclaw.json` config to OpenFGA tuples on boot      |
| `identity-resolver.ts`  | Maps platform sender IDs to canonical `user:X` identities   |
| `tool-authorization.ts` | Per-user tool invocation checks                             |
| `skill-trust.ts`        | Skill marketplace trust tier governance                     |
| `agent-delegation.ts`   | Cross-agent delegation authorization                        |
| `index.ts`              | Barrel exports                                              |

## Tests

```bash
# Unit tests (125 tests, no OpenFGA required)
pnpm test -- --run src/auth/ src/auto-reply/reply/commands-auth.test.ts

# E2E tests against live OpenFGA (16 tests, requires OpenFGA at localhost:8080)
pnpm test -- --run test/openfga-integration.e2e.test.ts
```
