import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import { expect, test } from "vitest";

const image = process.env.LACE_TEST_ISOLATED_BUILDER_IMAGE;
const exec = promisify(execFile);

test.runIf(Boolean(image))(
  "packaged executor drains detached jobs before import or reuse",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "lace-executor-interruption-"));
    const projectName = "lace-fence-" + root.slice(-6).toLowerCase();
    const compose = (...args) =>
      exec("docker", [
        "compose",
        "--project-name",
        projectName,
        "-f",
        join(root, "compose.json"),
        ...args,
      ]);
    const source = join(root, "source");
    await mkdir(join(source, "tool"), { recursive: true });
    await writeFile(
      join(source, "package.json"),
      JSON.stringify({
        name: "test-site",
        private: true,
        dependencies: { astro: "link:./tool" },
      }),
    );
    await writeFile(
      join(source, "tool/package.json"),
      JSON.stringify({
        name: "astro",
        version: "0.0.0",
        bin: { astro: "astro.mjs" },
      }),
    );
    await writeFile(
      join(source, "pnpm-lock.yaml"),
      `lockfileVersion: '9.0'
settings:
  autoInstallPeers: true
  excludeLinksFromLockfile: false
importers:
  .:
    dependencies:
      astro:
        specifier: link:./tool
        version: link:tool
`,
    );
    await writeFile(
      join(source, "tool/astro.mjs"),
      `#!/usr/bin/env node
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
const mode = readFileSync("mode", "utf8");
mkdirSync("dist", { recursive: true });
writeFileSync("dist/index.html", mode);
spawn(process.execPath, ["-e", \`
  const { writeFileSync } = require("node:fs");
  setInterval(() => {
    writeFileSync("/tmp/lace-fence-beat", String(Date.now()));
    writeFileSync("dist/index.html", "stale descendant");
  }, 200);
\`], { detached: true, stdio: "ignore" }).unref();
if (mode === "interrupted") await new Promise(() => setInterval(() => {}, 1000));
`,
    );
    const secret = "local-executor-fence-test-secret-placeholder";
    const api = "http://api:3000/";
    await writeFile(
      join(root, "compose.json"),
      JSON.stringify({
        services: {
          api: {
            image,
            environment: { LACE_DATABASE_PATH: ":memory:" },
            command: [
              "node",
              "-e",
              `require("node:http").createServer((_,r)=>r.writeHead(200,{etag:'"1"'}).end()).listen(3000,"0.0.0.0")`,
            ],
          },
          builder: {
            image,
            group_add: ["2000"],
            command: [
              "flock",
              "-nF",
              "/run/lace-publication/coordinator.lock",
              "node",
              "dist/coordinator.js",
            ],
            environment: {
              LACE_API_BASE_URL: api,
              LACE_BUILDER_SECRET: secret,
              LACE_BUILD_SITE_DIR: ".",
              LACE_BUILD_TOKEN: secret,
            },
            volumes: ["./source:/source:ro", "output:/output", "jobs:/run/lace-publication"],
          },
          publication: {
            image,
            user: "0:0",
            read_only: true,
            ipc: "none",
            tmpfs: ["/tmp:mode=1777"],
            command: [
              "flock",
              "-nF",
              "/run/lace-publication/executor.lock",
              "node",
              "dist/executor.js",
              "publication",
            ],
            cap_drop: ["ALL"],
            cap_add: ["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID"],
            security_opt: ["no-new-privileges:true"],
            environment: { LACE_API_BASE_URL: api, LACE_BUILD_TOKEN: secret },
            volumes: ["jobs:/run/lace-publication", "work:/executor-work"],
          },
          web: {
            image: "nginx:1.27.5-alpine",
            command: [
              "sh",
              "-c",
              "printf '%s' 'server { listen 8080; root /output/current; }' >/etc/nginx/conf.d/default.conf && exec nginx -g 'daemon off;'",
            ],
            volumes: ["output:/output:ro"],
          },
        },
        volumes: { jobs: {}, output: {}, work: {} },
      }),
    );
    const run = (service, ...args) =>
      compose("exec", "-T", service, ...args).then(({ stdout }) => stdout.trim());
    const request = () =>
      run(
        "builder",
        "node",
        "--input-type=module",
        "-e",
        `
    const response = await fetch("http://127.0.0.1:8788/build", {
      method: "POST",
      headers: { authorization: ${JSON.stringify("Bearer " + secret)}, "content-type": "application/json" },
      body: JSON.stringify({ buildId: "isolated-job", targetVersion: 1 }),
    });
    console.log(JSON.stringify(await response.json()));
  `,
      ).then(JSON.parse);
    const served = () => run("web", "wget", "-qO-", "http://127.0.0.1:8080/");
    const beat = () => run("publication", "cat", "/tmp/lace-fence-beat");
    const ready = () =>
      expect
        .poll(
          () =>
            run(
              "builder",
              "node",
              "-e",
              "fetch('http://127.0.0.1:8788/health').then(r=>console.log(r.status))",
            ).catch(() => ""),
          { timeout: 15_000 },
        )
        .toBe("200");
    const executorReady = () =>
      expect
        .poll(
          () =>
            run(
              "builder",
              "node",
              "-e",
              `
          require("node:http").get({
            socketPath: "/run/lace-publication/executor.sock", path: "/ready",
          }, (response) => console.log(response.statusCode));
        `,
            ).catch(() => ""),
          { timeout: 15_000 },
        )
        .toBe("204");
    try {
      await writeFile(join(source, "mode"), "trusted baseline");
      await compose("up", "-d");
      await ready();
      await expect
        .poll(
          () =>
            run(
              "builder",
              "node",
              "-e",
              "fetch('http://api:3000/').then(r=>console.log(r.status))",
            ).catch(() => ""),
          { timeout: 15_000 },
        )
        .toBe("200");
      await executorReady();
      const baseline = await request();
      expect(baseline.status, JSON.stringify(baseline)).toBe("succeeded");
      await delay(250);
      expect(await served()).toBe("trusted baseline");
      const previous = await run("builder", "readlink", "/output/current");

      await writeFile(join(source, "mode"), "interrupted");
      const interrupted = request().catch(() => undefined);
      await expect.poll(() => beat().catch(() => ""), { timeout: 15_000 }).toMatch(/^\d+$/u);
      expect(await served()).toBe("trusted baseline");
      await compose("kill", "-s", "SIGKILL", "builder");
      await interrupted;
      await compose("start", "builder");
      await ready();

      await writeFile(join(source, "mode"), "trusted retry");
      expect(await request()).toMatchObject({ status: "succeeded" });
      await delay(250);
      await expect(beat()).rejects.toThrow();
      expect(await served()).toBe("trusted retry");
      expect(await run("builder", "cat", "/output/" + previous + "/index.html")).toBe(
        "trusted baseline",
      );
      expect(await run("builder", "ls", "-A", "/run/lace-publication")).toBe(
        "coordinator.lock\nexecutor.lock\nexecutor.sock",
      );
      await writeFile(join(source, "mode"), "interrupted");
      const disconnected = request().catch(() => undefined);
      await expect.poll(() => beat().catch(() => ""), { timeout: 15_000 }).toMatch(/^\d+$/u);
      await compose("kill", "-s", "SIGKILL", "publication");
      expect(await disconnected).toMatchObject({ status: "failed" });
      expect(await served()).toBe("trusted retry");
      expect(await request()).toMatchObject({ status: "failed" });

      await compose("start", "publication");
      await executorReady();
      await writeFile(join(source, "mode"), "after executor recovery");
      expect(await request()).toMatchObject({ status: "succeeded" });
      expect(await served()).toBe("after executor recovery");
    } finally {
      await compose("down", "--volumes", "--remove-orphans");
      await rm(root, { force: true, recursive: true });
    }
  },
  90_000,
);
