import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";
import EditorSmokeReporter, { requiredCases } from "../scripts/admin-editor-smoke.mjs";
import { yamlDocuments } from "../scripts/docs-inputs.mjs";

const workflow = (file) =>
  yamlDocuments(
    readFileSync(new URL("../.github/workflows/" + file + ".yml", import.meta.url), "utf8"),
  )[0];
const { jobs, on } = workflow("ci");
const smoke = "admin-editor-smoke";

test("the bounded Chromium job uses the same run build and leaves source partitions independent", () => {
  expect(on).toEqual({ pull_request: null, push: { branches: ["main"] } });
  const job = jobs[smoke];
  expect(job.needs).toBe("build");
  expect(job.if).toBeUndefined();
  expect(job["timeout-minutes"]).toBeLessThanOrEqual(15);
  expect(job.steps[1]).toEqual({ uses: "./.github/actions/setup-workspace" });
  expect(job.steps[2]).toEqual({
    uses: "./.github/actions/restore-workspace-build",
    with: { "artifact-id": "${{ needs.build.outputs.artifact-id }}" },
  });
  expect(job.steps[3].run).toContain("playwright install --with-deps chromium");
  expect(job.steps.at(-1).run).toBe(
    "pnpm --filter @lacecms/app-admin exec playwright test editor.e2e.ts --browser=chromium --workers=1 --grep @editor-smoke --reporter=line,../../scripts/admin-editor-smoke.mjs",
  );
  expect(jobs["admin-tests"].strategy.matrix.shard).toEqual([1, 2]);
  expect(jobs["d1-tests"].strategy.matrix.partition).toEqual([1, 2]);
  for (const name of ["admin-tests", "d1-tests", "cloudflare-tests", "source-tests"])
    expect(jobs[name].needs).toBeUndefined();
});

test("both named cases must finish successfully", () => {
  const output = vi.spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(requiredCases).toHaveLength(2);
    const run = (index, status) => {
      const reporter = new EditorSmokeReporter();
      requiredCases.forEach((title, i) => {
        if (i === index && status === "absent") return;
        reporter.onTestEnd(
          { title, expectedStatus: "passed" },
          { status: i === index ? status : "passed" },
        );
      });
      return reporter.onEnd();
    };
    expect(run(-1)).toBeUndefined();
    for (const i of [0, 1])
      for (const status of ["absent", "skipped", "failed", "timedOut", "interrupted"])
        expect(run(i, status)).toEqual({ status: "failed" });
  } finally {
    output.mockRestore();
  }
});

test("quality rejects missing, skipped, failed or cancelled editor coverage", () => {
  expect(jobs.quality.if).toBe("${{ always() }}");
  expect(jobs.quality.needs.toSorted()).toEqual(
    Object.keys(jobs)
      .filter((name) => name !== "quality")
      .sort(),
  );
  const needs = Object.fromEntries(
    jobs.quality.needs.map((name) => [
      name,
      {
        result: "success",
        outputs: Object.fromEntries(
          Object.keys(jobs[name].outputs ?? {}).map((key) => [key, "success"]),
        ),
      },
    ]),
  );
  const check = () =>
    spawnSync("bash", ["-ec", jobs.quality.steps[0].run], {
      env: { ...process.env, NEEDS: JSON.stringify(needs) },
    }).status;
  expect(check()).toBe(0);
  for (const result of ["skipped", "failure", "cancelled"]) {
    needs[smoke].result = result;
    expect(check()).toBe(1);
  }
  delete needs[smoke];
  expect(check()).toBe(1);
});

test("only exact opt-ins and labelled updates share a PR cancellation group", ({
  onTestFinished,
}) => {
  const workflowFile = workflow("generated-project-acceptance");
  const { select, "generated-project-acceptance": job } = workflowFile.jobs;
  expect(workflowFile.on).toEqual({
    pull_request: { types: ["labeled", "synchronize"] },
    workflow_dispatch: null,
  });
  expect(workflowFile.permissions).toEqual({ contents: "read" });
  expect(workflowFile.concurrency).toBeUndefined();
  expect(select.outputs.group).toBe("${{ steps.event.outputs.group }}");
  expect(select.steps[0].id).toBe("event");
  expect(job.needs).toBe("select");
  expect(job.if).toBe("needs.select.outputs.group != ''");
  expect(job.concurrency).toEqual({
    group: "generated-project-acceptance-${{ needs.select.outputs.group }}",
    "cancel-in-progress": true,
  });
  expect(job.steps[0]).toEqual({ uses: "actions/checkout@v5" });
  expect(job.steps.at(-1).run).toBe("pnpm acceptance:generated");
  expect(JSON.stringify(workflowFile.jobs)).not.toMatch(
    /secrets\.|permissions|persist-credentials/,
  );
  const label = "run-generated-acceptance";
  const root = mkdtempSync(join(tmpdir(), "lace-event-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  let runId = 0;
  const event = (action, number = 7, added = label, labels = [label]) => {
    const manual = action === "workflow_dispatch";
    const input = join(root, "event.json");
    const output = join(root, "output");
    writeFileSync(output, "");
    writeFileSync(
      input,
      JSON.stringify(
        manual
          ? {}
          : {
              action,
              label: { name: added },
              pull_request: { number, labels: labels.map((name) => ({ name })) },
            },
      ),
    );
    const result = spawnSync("bash", ["-ec", select.steps[0].run], {
      env: {
        ...process.env,
        GITHUB_EVENT_NAME: manual ? action : "pull_request",
        GITHUB_RUN_ID: String(++runId),
        GITHUB_EVENT_PATH: input,
        GITHUB_OUTPUT: output,
      },
      encoding: "utf8",
    });
    expect(result.status, result.stderr).toBe(0);
    return readFileSync(output, "utf8").trim();
  };
  const group = event("labeled");
  expect(group).toBe("group=pr-7");
  for (const name of ["docs", label + "-later", label.toUpperCase()])
    expect(event("labeled", 7, name)).toBe("");
  expect(event("synchronize", 7, null, ["docs", label])).toBe(group);
  expect(event("synchronize")).toBe(group);
  expect(event("synchronize", 8)).toBe("group=pr-8");
  expect(event("synchronize", 7, null, [])).toBe("");
  expect(event("synchronize", 7, null, ["docs"])).toBe("");
  const dispatch = event("workflow_dispatch");
  expect(dispatch).toMatch(/^group=manual-\d+$/u);
  expect(event("workflow_dispatch")).not.toBe(dispatch);
});
