import { describe, expect, it, vi, beforeEach } from "vitest";

const mockCheck = vi.fn();
const mockBatchCheck = vi.fn();
const mockWriteTuples = vi.fn();
const mockDeleteTuples = vi.fn();
const mockGetStore = vi.fn();
const mockListStores = vi.fn();
const mockCreateStore = vi.fn();
const mockReadLatestAuthorizationModel = vi.fn();
const mockWriteAuthorizationModel = vi.fn();

// Shared mutable state the mock constructor writes into
const mockInstance = {
  storeId: undefined as string | undefined,
  authorizationModelId: undefined as string | undefined,
  check: mockCheck,
  batchCheck: mockBatchCheck,
  writeTuples: mockWriteTuples,
  deleteTuples: mockDeleteTuples,
  getStore: mockGetStore,
  listStores: mockListStores,
  createStore: mockCreateStore,
  readLatestAuthorizationModel: mockReadLatestAuthorizationModel,
  writeAuthorizationModel: mockWriteAuthorizationModel,
};

vi.mock("@openfga/sdk", () => {
  // Use a real class so `new OpenFgaClient(...)` works
  class MockOpenFgaClient {
    storeId: string | undefined;
    authorizationModelId: string | undefined;
    check = mockCheck;
    batchCheck = mockBatchCheck;
    writeTuples = mockWriteTuples;
    deleteTuples = mockDeleteTuples;
    getStore = mockGetStore;
    listStores = mockListStores;
    createStore = mockCreateStore;
    readLatestAuthorizationModel = mockReadLatestAuthorizationModel;
    writeAuthorizationModel = mockWriteAuthorizationModel;

    constructor() {
      // Link to shared state so tests can read storeId/authorizationModelId
      Object.defineProperty(this, "storeId", {
        get: () => mockInstance.storeId,
        set: (v: string) => {
          mockInstance.storeId = v;
        },
      });
      Object.defineProperty(this, "authorizationModelId", {
        get: () => mockInstance.authorizationModelId,
        set: (v: string) => {
          mockInstance.authorizationModelId = v;
        },
      });
    }
  }
  return { OpenFgaClient: MockOpenFgaClient };
});

vi.mock("./openfga-model.js", () => ({
  ensureAuthorizationModel: vi.fn().mockResolvedValue({
    modelId: "model-test-id",
    created: false,
  }),
  OPENCLAW_FGA_MODEL: { schema_version: "1.1", type_definitions: [] },
  OPENCLAW_FGA_MODEL_VERSION: "test-hash",
}));

import { createOpenFgaClientHandle } from "./openfga-client.js";
import type { OpenFgaClientConfig } from "./openfga-client.js";

const baseConfig: OpenFgaClientConfig = {
  enabled: true,
  endpoint: "http://localhost:8080",
  storeId: "store-123",
  storeName: "openclaw",
  failPolicy: "open",
};

describe("createOpenFgaClientHandle", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockInstance.storeId = undefined;
    mockInstance.authorizationModelId = undefined;
    mockListStores.mockResolvedValue({ stores: [] });
    mockCreateStore.mockResolvedValue({ id: "new-store-id" });
    mockReadLatestAuthorizationModel.mockResolvedValue({
      authorization_model: { id: "model-test-id" },
    });
    mockWriteAuthorizationModel.mockResolvedValue({
      authorization_model_id: "model-test-id",
    });
  });

  describe("disabled stub", () => {
    it("returns feature_disabled without making SDK calls", async () => {
      const handle = await createOpenFgaClientHandle({ ...baseConfig, enabled: false });

      const result = await handle.checkAccess("user:alice", "can_use", "gateway:main");
      expect(result).toEqual({ allowed: true, reason: "feature_disabled" });
      expect(mockCheck).not.toHaveBeenCalled();
    });

    it("batchCheck returns feature_disabled for all items", async () => {
      const handle = await createOpenFgaClientHandle({ ...baseConfig, enabled: false });

      const results = await handle.batchCheck([
        { user: "user:alice", relation: "can_use", object: "gateway:main" },
        { user: "user:bob", relation: "can_view", object: "gateway:main" },
      ]);
      expect(results).toHaveLength(2);
      expect(results[0]).toEqual({ allowed: true, reason: "feature_disabled" });
      expect(results[1]).toEqual({ allowed: true, reason: "feature_disabled" });
    });

    it("healthCheck returns healthy for disabled stub", async () => {
      const handle = await createOpenFgaClientHandle({ ...baseConfig, enabled: false });
      const result = await handle.healthCheck();
      expect(result).toEqual({ healthy: true });
    });
  });

  describe("store discovery", () => {
    it("uses storeId directly if provided", async () => {
      await createOpenFgaClientHandle(baseConfig);
      expect(mockInstance.storeId).toBe("store-123");
      expect(mockListStores).not.toHaveBeenCalled();
    });

    it("finds store by name if storeId not provided", async () => {
      mockListStores.mockResolvedValue({
        stores: [{ id: "found-store", name: "openclaw" }],
      });

      await createOpenFgaClientHandle({ ...baseConfig, storeId: undefined });
      expect(mockInstance.storeId).toBe("found-store");
    });

    it("creates store if not found by name", async () => {
      mockListStores.mockResolvedValue({ stores: [] });
      mockCreateStore.mockResolvedValue({ id: "created-store" });

      await createOpenFgaClientHandle({ ...baseConfig, storeId: undefined });
      expect(mockCreateStore).toHaveBeenCalledWith({ name: "openclaw" });
      expect(mockInstance.storeId).toBe("created-store");
    });
  });

  describe("checkAccess", () => {
    it("delegates to client.check and returns granted", async () => {
      mockCheck.mockResolvedValue({ allowed: true });
      const handle = await createOpenFgaClientHandle(baseConfig);

      const result = await handle.checkAccess("user:alice", "can_use", "gateway:main");
      expect(result).toEqual({ allowed: true, reason: "granted" });
      expect(mockCheck).toHaveBeenCalledWith({
        user: "user:alice",
        relation: "can_use",
        object: "gateway:main",
      });
    });

    it("returns denied when check returns false", async () => {
      mockCheck.mockResolvedValue({ allowed: false });
      const handle = await createOpenFgaClientHandle(baseConfig);

      const result = await handle.checkAccess("user:alice", "can_admin", "gateway:main");
      expect(result).toEqual({ allowed: false, reason: "denied" });
    });

    it("fail-open: SDK error returns allowed with openfga_unavailable", async () => {
      mockCheck.mockRejectedValue(new Error("connection refused"));
      const handle = await createOpenFgaClientHandle({ ...baseConfig, failPolicy: "open" });

      const result = await handle.checkAccess("user:alice", "can_use", "gateway:main");
      expect(result).toEqual({ allowed: true, reason: "openfga_unavailable" });
    });

    it("fail-closed: SDK error returns denied with openfga_unavailable", async () => {
      mockCheck.mockRejectedValue(new Error("connection refused"));
      const handle = await createOpenFgaClientHandle({ ...baseConfig, failPolicy: "closed" });

      const result = await handle.checkAccess("user:alice", "can_use", "gateway:main");
      expect(result).toEqual({ allowed: false, reason: "openfga_unavailable" });
    });
  });

  describe("healthCheck", () => {
    it("returns healthy when getStore succeeds", async () => {
      mockGetStore.mockResolvedValue({ id: "store-123", name: "openclaw" });
      const handle = await createOpenFgaClientHandle(baseConfig);

      const result = await handle.healthCheck();
      expect(result).toEqual({ healthy: true });
    });

    it("returns unhealthy with error message on failure", async () => {
      mockGetStore.mockRejectedValue(new Error("timeout"));
      const handle = await createOpenFgaClientHandle(baseConfig);

      const result = await handle.healthCheck();
      expect(result).toEqual({ healthy: false, error: "timeout" });
    });
  });

  describe("writeTuples", () => {
    it("delegates to SDK writeTuples", async () => {
      mockWriteTuples.mockResolvedValue({});
      const handle = await createOpenFgaClientHandle(baseConfig);

      const tuples = [{ user: "user:alice", relation: "admin", object: "gateway:main" }];
      await handle.writeTuples(tuples);
      expect(mockWriteTuples).toHaveBeenCalledWith(tuples);
    });

    it("propagates errors from writeTuples", async () => {
      mockWriteTuples.mockRejectedValue(new Error("write failed"));
      const handle = await createOpenFgaClientHandle(baseConfig);

      await expect(
        handle.writeTuples([{ user: "user:alice", relation: "admin", object: "gateway:main" }]),
      ).rejects.toThrow("write failed");
    });
  });

  describe("deleteTuples", () => {
    it("delegates to SDK deleteTuples", async () => {
      mockDeleteTuples.mockResolvedValue({});
      const handle = await createOpenFgaClientHandle(baseConfig);

      const tuples = [{ user: "user:alice", relation: "admin", object: "gateway:main" }];
      await handle.deleteTuples(tuples);
      expect(mockDeleteTuples).toHaveBeenCalledWith(tuples);
    });

    it("propagates errors from deleteTuples", async () => {
      mockDeleteTuples.mockRejectedValue(new Error("delete failed"));
      const handle = await createOpenFgaClientHandle(baseConfig);

      await expect(
        handle.deleteTuples([{ user: "user:alice", relation: "admin", object: "gateway:main" }]),
      ).rejects.toThrow("delete failed");
    });
  });
});
