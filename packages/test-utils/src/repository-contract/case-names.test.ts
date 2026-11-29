import { expect, test } from "vitest";
import { contentRepositoryContractCases } from "./registry.js";

test("registers repository contract cases with unique names", () => {
  const names = contentRepositoryContractCases.map(({ name }) => name);
  expect(names.length).toBeGreaterThan(0);
  expect(new Set(names).size).toBe(names.length);
});
