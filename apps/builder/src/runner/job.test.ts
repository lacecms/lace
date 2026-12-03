import { expect, test } from "vitest";
import { readExecutionStatus, validJobId } from "./job.js";
import { validTransferPath } from "./result-tree.js";

test("executor results bind to the outstanding role and job with a closed status", () => {
  const id = "a".repeat(32);
  const result = { role: "publication", id, status: "succeeded" };
  expect(readExecutionStatus(result, "publication", id)).toBe("succeeded");
  expect(() => readExecutionStatus(result, "preview", id)).toThrow();
  expect(() => readExecutionStatus(result, "publication", "b".repeat(32))).toThrow();
  expect(() => readExecutionStatus({ ...result, status: "unknown" }, "publication", id)).toThrow();
  expect(() => readExecutionStatus({ ...result, path: "/abs" }, "publication", id)).toThrow();
  expect(validJobId(id)).toBe(true);
  expect(validJobId(id + "\n")).toBe(false);
});

test.each(["", "/", "../release", "nested/../release", "a//b", "a/./b", "a\\b", "a\0b"])(
  "rejects invalid relative transfer path %j",
  (path) => {
    expect(validTransferPath(path)).toBe(false);
  },
);
