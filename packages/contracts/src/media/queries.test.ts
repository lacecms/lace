import { unixMilliseconds } from "@lacecms/domain";
import * as v from "valibot";
import { describe, expect, test } from "vitest";
import { toMediaDetailDto } from "./mappers.js";
import { mediaDetailSchema, mediaMetadataSchema } from "./metadata.js";
import {
  mediaDeleteQuerySchema,
  mediaDetachProgressSchema,
  mediaListQuerySchema,
  normalizeMediaTag,
} from "./queries.js";

describe("admin entry list contracts", () => {
  test("validates media list queries, uploader summaries, and bounded usage details", () => {
    expect(
      v.parse(mediaListQuerySchema, { q: "  Cover ", sort: "-size", type: "image/png", x: "1" }),
    ).toMatchObject({ q: "Cover", sort: "-size", type: "image/png" });
    expect(v.parse(mediaListQuerySchema, { type: "image/gif" })).toMatchObject({
      type: "image/gif",
    });
    for (const invalid of [
      { q: "x".repeat(201) },
      { type: "image/svg+xml" },
      { sort: "width" },
      { limit: "0" },
    ]) {
      expect(v.safeParse(mediaListQuerySchema, invalid).success).toBe(false);
    }
    expect(v.parse(mediaDeleteQuerySchema, { detach: "drafts" })).toEqual({ detach: "drafts" });
    expect(v.parse(mediaDeleteQuerySchema, {})).toEqual({});
    for (const invalid of [{ detach: "all" }, { detach: ["drafts", "drafts"] }, { detach: "" }]) {
      expect(v.safeParse(mediaDeleteQuerySchema, invalid).success).toBe(false);
    }

    const source = {
      createdAt: unixMilliseconds(Date.UTC(2026, 0, 1)),
      createdBy: { displayName: "Ada", id: "editor-1" },
      filename: "cover.png",
      height: 400,
      id: "media-1",
      mimeType: "image/png",
      size: 42,
      status: "active" as const,
      tags: [],
      updatedAt: unixMilliseconds(Date.UTC(2026, 0, 1)),
      usage: [
        {
          entryId: "post-1",
          locations: [
            {
              field: "cover",
              source: "field" as const,
              states: ["draft", "published"] as ("draft" | "published")[],
            },
            {
              blockKey: "hero-1",
              blockType: "hero",
              field: "image",
              source: "block" as const,
              states: ["published"] as ("draft" | "published")[],
            },
          ],
          modelKey: "posts",
          slug: "welcome",
          status: "changed" as const,
          title: "Welcome",
        },
      ],
      usageCount: 1,
      width: 200,
    };
    const detail = toMediaDetailDto(source, "https://lace.example/api/v1/public/media/media-1");
    expect(v.parse(mediaDetailSchema, detail)).toEqual(detail);
    expect(detail.createdBy).toEqual({ displayName: "Ada", id: "editor-1" });
    expect(
      toMediaDetailDto(
        {
          ...source,
          usageCount: 2,
          usage: [...source.usage, { ...source.usage[0]!, entryId: "retained", inTrash: true }],
        },
        detail.url,
      ),
    ).toEqual({
      ...detail,
      usageCount: 2,
      usage: [...detail.usage, { ...detail.usage[0], entryId: "retained", inTrash: true }],
    });
    expect(v.safeParse(mediaMetadataSchema, { ...detail, usage: undefined }).success).toBe(false);

    const { usage: _usage, ...metadata } = detail;
    expect(v.parse(mediaMetadataSchema, metadata)).toEqual(metadata);
    for (const invalid of [
      { ...metadata, createdBy: "editor-1" },
      { ...metadata, usageCount: -1 },
      { ...metadata, width: 0 },
    ]) {
      expect(v.safeParse(mediaMetadataSchema, invalid).success).toBe(false);
    }

    const [entry] = detail.usage;
    if (!entry) throw new Error("Expected a usage entry");
    const location = entry.locations[0];
    for (const invalid of [
      { ...detail, usage: Array.from({ length: 51 }, () => entry) },
      { ...detail, usage: [{ ...entry, locations: [] }] },
      { ...detail, usage: [{ ...entry, locations: [{ ...location, states: [] }] }] },
      {
        ...detail,
        usage: [{ ...entry, locations: [{ ...location, states: ["draft", "draft"] }] }],
      },
      { ...detail, usage: [{ ...entry, locations: [{ ...location, source: "block" }] }] },
      { ...detail, usage: [{ ...entry, status: "archived" }] },
    ]) {
      expect(v.safeParse(mediaDetailSchema, invalid).success).toBe(false);
    }
  });
});

describe("media metadata contracts", async () => {
  test("clients share the server tag normalization", () => {
    expect(normalizeMediaTag(" Cover-Shot ")).toBe("cover-shot");
    for (const invalid of ["summer trip", "", "x".repeat(41), "a\n"]) {
      expect(normalizeMediaTag(invalid)).toBeUndefined();
    }
  });
});

test("ASCII media tag contracts normalize input and preserve precise issue pointers", async () => {
  const c = {
    ...(await import("./metadata.js")),
    ...(await import("./queries.js")),
  };
  expect(v.parse(c.mediaListQuerySchema, { tag: [" Birch ", "ibiza", "BIRCH"] }).tag).toEqual([
    "birch",
    "ibiza",
  ]);
  expect(v.parse(c.mediaListQuerySchema, { tag: "Birch" }).tag).toEqual(["birch"]);
  expect(
    v.parse(c.updateMediaMetadataRequestSchema, { tags: [" Project-2026 ", "project-2026"] }),
  ).toEqual({ tags: ["project-2026"] });
  expect(v.parse(c.mediaTagCatalogQuerySchema, { q: " Re ", limit: "100" })).toMatchObject({
    q: "re",
  });
  for (const [schema, input, path] of [
    [c.mediaListQuerySchema, { tag: ["a", "a b"] }, "tag.1"],
    [c.mediaListQuerySchema, { tag: Array(6).fill("a") }, "tag"],
    [c.updateMediaMetadataRequestSchema, { tags: ["ok", "Выставка"] }, "tags.1"],
    [
      c.updateMediaMetadataRequestSchema,
      { tags: Array.from({ length: 21 }, (_, i) => `t-${i}`) },
      "tags.20",
    ],
    [c.updateMediaMetadataRequestSchema, { tags: ["a".repeat(201)] }, "tags.0"],
    [c.mediaTagCatalogQuerySchema, { q: "a b" }, "q"],
  ] as const) {
    const parsed = v.safeParse(schema, input);
    expect(parsed.success).toBe(false);
    if (parsed.success) throw new Error("Expected invalid query");
    expect(parsed.issues.map((issue) => v.getDotPath(issue))).toContain(path);
  }
  expect(
    v.safeParse(c.mediaTagCatalogSchema, { items: [{ tag: "bad tag", count: 1 }] }).success,
  ).toBe(false);
  expect(v.safeParse(c.mediaTagCatalogSchema, { items: [{ tag: "a", count: 0 }] }).success).toBe(
    false,
  );
  expect(v.safeParse(c.mediaMetadataSchema, {}).success).toBe(false);
});

test("detachment wire shapes distinguish admission, entry acknowledgment and finish", () => {
  const owner = { entryId: "owner", expectedRevision: 2 };
  const entry = { detach: "drafts", step: "entry", entryId: "owner", expectedRevision: "2" };
  for (const query of [entry, { detach: "drafts", step: "finish" }])
    expect(v.parse(mediaDeleteQuerySchema, query)).toEqual(query);
  for (const result of [
    { state: "drafts", drafts: [owner] },
    { state: "entry-complete", entryId: "owner" },
  ])
    expect(v.parse(mediaDetachProgressSchema, result)).toEqual(result);
  for (const result of [
    { state: "drafts", drafts: [] },
    { state: "drafts", drafts: [owner, owner] },
    { state: "drafts", drafts: [{ ...owner, expectedRevision: 2 ** 53 }] },
    { state: "entry-complete" },
  ])
    expect(v.safeParse(mediaDetachProgressSchema, result).success).toBe(false);
});
