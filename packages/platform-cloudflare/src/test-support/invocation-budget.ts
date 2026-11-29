import { expect } from "vitest";
import type { D1Counts } from "./d1-test-harness.js";

export async function measureInvocation<T>(name: string, stats: D1Counts, run: () => Promise<T>) {
  Object.assign(stats, {
    queries: 0,
    batches: 0,
    maxParameters: 0,
    maxBatchStatements: 0,
    rowsRead: 0,
    rowsWritten: 0,
  });
  const cpu = process.threadCpuUsage();
  const result = await run();
  const { user, system } = process.threadCpuUsage(cpu);
  console.info("BP1C", name, JSON.stringify({ ...stats, hostThreadCpuMs: (user + system) / 1000 }));
  expect(stats.queries, name).toBeLessThanOrEqual(50);
  expect(stats.maxBatchStatements, name).toBeLessThanOrEqual(40);
  expect(stats.maxParameters, name).toBeLessThanOrEqual(100);
  return result;
}
