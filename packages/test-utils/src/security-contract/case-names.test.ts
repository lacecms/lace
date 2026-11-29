import { expect, test } from "vitest";
import { securityContractCases } from "./registry.js";

test("registers security contract cases with unique names", () => {
  const names = securityContractCases.map(({ name }) => name);
  expect(names.length).toBeGreaterThan(0);
  expect(new Set(names).size).toBe(names.length);
});
