import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  disposeOpenFgaRuntime,
  getOpenFgaHandle,
  getOpenFgaIdentityResolver,
  initOpenFgaRuntime,
  reinitOpenFgaRuntime,
} from "./openfga-runtime.js";

vi.mock("./openfga-client.js", () => ({
  createOpenFgaClientHandle: vi.fn(async () => ({
    checkAccess: vi.fn(),
    batchCheck: vi.fn(),
    writeTuples: vi.fn(),
    deleteTuples: vi.fn(),
    healthCheck: vi.fn(async () => ({ healthy: true })),
    dispose: vi.fn(),
  })),
}));

vi.mock("./config-sync.js", () => ({
  syncConfigToOpenFga: vi.fn(async () => ({ created: 0, deleted: 0, unchanged: 0 })),
}));

describe("openfga-runtime", () => {
  beforeEach(() => {
    disposeOpenFgaRuntime();
  });

  afterEach(() => {
    disposeOpenFgaRuntime();
  });

  it("returns null handle when openfga is disabled", async () => {
    await initOpenFgaRuntime({ openfga: { enabled: false } });
    expect(getOpenFgaHandle()).toBeNull();
    expect(getOpenFgaIdentityResolver()).toBeNull();
  });

  it("returns null handle when openfga config is missing", async () => {
    await initOpenFgaRuntime({});
    expect(getOpenFgaHandle()).toBeNull();
    expect(getOpenFgaIdentityResolver()).toBeNull();
  });

  it("initializes handle when openfga is enabled", async () => {
    await initOpenFgaRuntime({ openfga: { enabled: true } });
    expect(getOpenFgaHandle()).not.toBeNull();
    expect(getOpenFgaIdentityResolver()).not.toBeNull();
  });

  it("dispose sets handle and resolver to null", async () => {
    await initOpenFgaRuntime({ openfga: { enabled: true } });
    expect(getOpenFgaHandle()).not.toBeNull();

    disposeOpenFgaRuntime();
    expect(getOpenFgaHandle()).toBeNull();
    expect(getOpenFgaIdentityResolver()).toBeNull();
  });

  it("reinit disposes old and creates new", async () => {
    await initOpenFgaRuntime({ openfga: { enabled: true } });
    const firstHandle = getOpenFgaHandle();
    expect(firstHandle).not.toBeNull();

    await reinitOpenFgaRuntime({ openfga: { enabled: true } });
    const secondHandle = getOpenFgaHandle();
    expect(secondHandle).not.toBeNull();
    // New handle is a different instance
    expect(secondHandle).not.toBe(firstHandle);
    // Old handle was disposed
    // oxlint-disable-next-line typescript/unbound-method -- vi.fn() mock
    expect(firstHandle!.dispose).toHaveBeenCalled();
  });

  it("reinit with disabled config clears state", async () => {
    await initOpenFgaRuntime({ openfga: { enabled: true } });
    expect(getOpenFgaHandle()).not.toBeNull();

    await reinitOpenFgaRuntime({ openfga: { enabled: false } });
    expect(getOpenFgaHandle()).toBeNull();
    expect(getOpenFgaIdentityResolver()).toBeNull();
  });

  it("calls syncConfigToOpenFga on init", async () => {
    const { syncConfigToOpenFga } = await import("./config-sync.js");
    await initOpenFgaRuntime({ openfga: { enabled: true } });
    expect(syncConfigToOpenFga).toHaveBeenCalled();
  });
});
