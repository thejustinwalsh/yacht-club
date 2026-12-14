import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizePatchDiscoveredModels,
  validatePatchModelSettings,
} from "../src/patch-model-settings.ts";

test("settings accept only endpoint, model, network permission, and an advertised-string-shaped effort", () => {
  assert.deepEqual(
    validatePatchModelSettings({
      baseUrl: "https://models.example/v1",
      model: "provider/model-v2",
      allowPrivateHttp: false,
      reasoningEffort: "xhigh",
    }),
    {
      baseUrl: "https://models.example/v1",
      model: "provider/model-v2",
      allowPrivateHttp: false,
      reasoningEffort: "xhigh",
    },
  );
  assert.throws(
    () =>
      validatePatchModelSettings({
        baseUrl: "https://models.example/v1",
        model: "model",
        allowPrivateHttp: false,
        temperature: 0.4,
      }),
    /invalid/i,
  );
  assert.throws(
    () =>
      validatePatchModelSettings({
        baseUrl: "https://models.example/v1",
        model: "model",
        allowPrivateHttp: false,
        reasoning: true,
        contextWindow: 1_000_000,
      }),
    /invalid/i,
  );
});

test("discovery normalizes allowlisted OpenAI-compatible metadata and discards unknown fields", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "reasoner",
          supported_reasoning_efforts: ["minimal", "high", "xhigh"],
          context_length: 2_000_000,
          top_provider: { max_completion_tokens: 65_536, ignored: "x" },
          secret: "discard me",
        },
        {
          id: "basic",
          capabilities: { reasoning: false },
          context_window: 16_384,
          max_output_tokens: 4_096,
          temperature: 0.7,
        },
      ],
    }),
    [
      {
        id: "reasoner",
        reasoningEfforts: ["minimal", "high", "xhigh"],
        reasoning: true,
        contextWindow: 2_000_000,
        maxTokens: 65_536,
      },
      { id: "basic", reasoning: false, contextWindow: 16_384, maxTokens: 4_096 },
    ],
  );
});

test("discovery reads Hermes router reasoning support and only its advertised effort values", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "hermes-router",
          router: {
            capabilities: {
              reasoning: {
                supported: true,
                efforts: [{ value: "low" }, { value: "medium" }, { value: "high" }],
                description: "ignored provider metadata",
              },
            },
          },
        },
        {
          id: "root-reasoning",
          reasoning: { supported: true, efforts: [{ value: "minimal" }, { value: "xhigh" }] },
        },
        {
          id: "capability-reasoning",
          capabilities: {
            reasoning: { supported: true, efforts: [{ value: "medium" }, { value: "high" }] },
          },
        },
        {
          id: "openrouter-reasoning",
          reasoning: { supported_efforts: ["low", "high"] },
          supported_parameters: ["reasoning"],
        },
        {
          id: "lmstudio-reasoning",
          capabilities: { reasoning: { allowed_options: ["medium", "xhigh"] } },
        },
      ],
    }),
    [
      { id: "hermes-router", reasoningEfforts: ["low", "medium", "high"], reasoning: true },
      { id: "root-reasoning", reasoningEfforts: ["minimal", "xhigh"], reasoning: true },
      { id: "capability-reasoning", reasoningEfforts: ["medium", "high"], reasoning: true },
      { id: "openrouter-reasoning", reasoningEfforts: ["low", "high"], reasoning: true },
      { id: "lmstudio-reasoning", reasoningEfforts: ["medium", "xhigh"], reasoning: true },
    ],
  );
});

test("explicit unsupported reasoning overrides contradictory efforts and other positive hints", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "router-disabled",
          reasoningEfforts: ["high"],
          supported_parameters: ["reasoning_effort"],
          router: {
            capabilities: { reasoning: { supported: false, efforts: [{ value: "high" }] } },
          },
        },
        {
          id: "root-disabled",
          reasoning: false,
          capabilities: { reasoning: { supported: true, efforts: [{ value: "high" }] } },
        },
      ],
    }),
    [
      { id: "router-disabled", reasoning: false },
      { id: "root-disabled", reasoning: false },
    ],
  );
});

test("nested advertised efforts are bounded and malformed values are discarded", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "too-many",
          router: {
            capabilities: {
              reasoning: {
                supported: true,
                efforts: Array.from({ length: 33 }, (_, i) => ({ value: `e${i}` })),
              },
            },
          },
        },
        {
          id: "malformed",
          router: {
            capabilities: {
              reasoning: { supported: true, efforts: [{ value: "high" }, null] },
            },
          },
        },
        {
          id: "invalid-effort",
          router: {
            capabilities: {
              reasoning: { supported: true, efforts: [{ value: "x".repeat(65) }] },
            },
          },
        },
      ],
    }),
    [
      { id: "too-many", reasoning: true },
      { id: "malformed", reasoning: true },
      { id: "invalid-effort", reasoning: true },
    ],
  );
});

test("discovery reads only the explicitly advertised Yamadori reasoning values", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "synthetic-yamadori-model",
          x_yamadori: {
            reasoning_effort: {
              values: ["minimal", "low", "medium", "high", "xhigh", "max"],
              default: "medium",
              ceiling: "max",
              tokens_by_value: { medium: 8_192, max: 32_768 },
              unrecognized_extension_field: "discarded",
            },
            unrecognized_extension_field: { data: "discarded" },
          },
        },
      ],
    }),
    [
      {
        id: "synthetic-yamadori-model",
        reasoningEfforts: ["minimal", "low", "medium", "high", "xhigh", "max"],
        reasoning: true,
      },
    ],
  );
});

test("unsupported reasoning overrides Yamadori values and malformed Yamadori values are ignored", () => {
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [
        {
          id: "yamadori-disabled",
          reasoning: false,
          x_yamadori: { reasoning_effort: { values: ["high"] } },
        },
        {
          id: "yamadori-too-many",
          x_yamadori: {
            reasoning_effort: { values: Array.from({ length: 33 }, (_, i) => `effort${i}`) },
          },
        },
        {
          id: "yamadori-invalid-entry",
          x_yamadori: { reasoning_effort: { values: ["high", 1] } },
        },
      ],
    }),
    [
      { id: "yamadori-disabled", reasoning: false },
      { id: "yamadori-too-many" },
      { id: "yamadori-invalid-entry" },
    ],
  );
});

test("discovery rejects duplicate IDs and bounds model and effort counts", () => {
  assert.throws(
    () => normalizePatchDiscoveredModels({ data: [{ id: "same" }, { id: "same" }] }),
    /invalid/i,
  );
  assert.throws(
    () =>
      normalizePatchDiscoveredModels({
        data: Array.from({ length: 201 }, (_, i) => ({ id: `m${i}` })),
      }),
    /invalid/i,
  );
  assert.deepEqual(
    normalizePatchDiscoveredModels({
      data: [{ id: "m", reasoning_efforts: Array.from({ length: 33 }, (_, i) => `e${i}`) }],
    }),
    [{ id: "m" }],
  );
});
