import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { canonicalizeJson } from "@lacecms/content";
import fixtureConfig from "../test-support/config.fixture.js";
import { ConfigurationError, defineConfig, normalizeTrashRetentionPolicy } from "../index.js";
import { blocks, postModel, homeModel } from "../test-support/model-fixtures.js";

test("expands both starter models to every built-in block at a new version", () => {
  const expectedBlocks = ["hero", "richText", "image", "quote", "cta"];
  expect(fixtureConfig.content).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ blocks: expectedBlocks, key: "home", version: 4 }),
      expect.objectContaining({ blocks: expectedBlocks, key: "posts", version: 4 }),
    ]),
  );
});

test("rejects model blocks missing from the root registry and separates projections", async () => {
  await expect(defineConfig({ blocks: [], content: [homeModel()] })).rejects.toThrow(
    /unregistered/u,
  );

  const config = await defineConfig({ blocks, content: [homeModel(), postModel()] });
  expect(config.public).toEqual({
    blocks: config.blocks,
    content: config.content,
    projectionHash: config.projectionHash,
    structureHash: config.structureHash,
  });
  expect(JSON.stringify(config.public)).not.toContain("validate");
  expect(config.runtime.blocks.get("hero")?.validate({ heading: "Lace" }, "publish")).toEqual({
    heading: "Lace",
  });
});

test("snapshots the architecture root fixture's canonical public projection", () => {
  const expected = JSON.parse(
    readFileSync(
      new URL("../test-support/config.projection.fixture.json", import.meta.url),
      "utf8",
    ),
  );
  expect(canonicalizeJson(JSON.parse(JSON.stringify(fixtureConfig.public)))).toBe(
    canonicalizeJson(expected),
  );
});

test.each([
  { options: {}, expected: 30 },
  { options: { trash: {} }, expected: 30 },
  { options: { trash: { retentionDays: 30 } }, expected: 30 },
  { options: { trash: { retentionDays: 7 } }, expected: 7 },
  { options: { trash: { retentionDays: null } }, expected: null },
])(
  "retention $options normalizes to $expected without changing projections",
  async ({ options, expected }) => {
    const input = { blocks, content: [homeModel(), postModel()] };
    const baseline = await defineConfig(input);
    const config = await defineConfig({ ...input, ...options });

    expect(config.runtime.trash).toEqual({ retentionDays: expected });
    expect(Object.isFrozen(config.runtime.trash)).toBe(true);
    expect(config.runtime.content).toEqual(baseline.runtime.content);
    expect(config).toMatchObject({
      content: baseline.content,
      structureHash: baseline.structureHash,
      projectionHash: baseline.projectionHash,
    });
    expect(config.public).toEqual(baseline.public);
    expect(config).not.toHaveProperty("trash");
  },
);

test.each([0, -1, 1.5, "7", true, NaN, Infinity, Number.MAX_SAFE_INTEGER, 3_000_000])(
  "rejects invalid or overflowing trash retention %s",
  async (retentionDays) => {
    const config = defineConfig({ content: [], trash: { retentionDays: retentionDays as number } });
    await expect(config).rejects.toBeInstanceOf(ConfigurationError);
    await expect(config).rejects.toThrow("config.trash.retentionDays");
  },
);

test.each([null, [], 7])("rejects malformed trash configuration %j", async (trash) => {
  await expect(
    defineConfig({ content: [], trash: trash as unknown as { retentionDays: number } }),
  ).rejects.toThrow("config.trash must be a plain object");
});

test("startup rejects a deadline outside the canonical UTC timestamp range", () => {
  const latest = Date.parse("9999-12-31T23:59:59.999Z");
  const policy = { retentionDays: 7 };
  const sevenDaysBefore = latest - 7 * 86_400_000;

  expect(normalizeTrashRetentionPolicy(policy, sevenDaysBefore)).toEqual(policy);
  expect(() => normalizeTrashRetentionPolicy(policy, sevenDaysBefore + 1)).toThrow(
    "config.trash.retentionDays",
  );
  expect(normalizeTrashRetentionPolicy({ retentionDays: null }, latest)).toEqual({
    retentionDays: null,
  });
});
