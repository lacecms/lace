import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);

export async function isolationCompose({ root, image, port, source, environment }) {
  const name = "lace-preview-isolation-" + randomUUID();
  const path = join(root, "compose.json");
  const executor = (role) => ({
    image,
    user: "0:0",
    read_only: true,
    ipc: "none",
    tmpfs: ["/tmp:mode=1777"],
    cap_drop: ["ALL"],
    cap_add: ["CHOWN", "DAC_OVERRIDE", "FOWNER", "KILL", "SETGID", "SETUID"],
    security_opt: ["no-new-privileges:true"],
    command: ["flock", "-nF", `/run/lace-${role}/executor.lock`, "node", "dist/executor.js", role],
    networks: [role],
  });
  const host = ["host.docker.internal:host-gateway"];
  await writeFile(
    path,
    JSON.stringify({
      services: {
        builder: {
          image,
          command: [
            "flock",
            "-nF",
            "/run/lace-publication/coordinator.lock",
            "node",
            "dist/coordinator.js",
          ],
          group_add: ["2000"],
          extra_hosts: host,
          ports: [`127.0.0.1:${port}:8788`],
          environment,
          volumes: [
            { type: "bind", source, target: "/source", read_only: true },
            "output:/output",
            "publication:/run/lace-publication",
            "preview:/run/lace-preview",
          ],
          depends_on: ["publication", "preview"],
        },
        publication: {
          ...executor("publication"),
          extra_hosts: host,
          environment: {
            LACE_API_BASE_URL: environment.LACE_API_BASE_URL,
            LACE_BUILD_TOKEN: environment.LACE_BUILD_TOKEN,
            LACE_BUILD_SITE_URL: environment.LACE_BUILD_SITE_URL,
            LACE_EXECUTOR_CACHE: "true",
          },
          volumes: [
            "publication:/run/lace-publication",
            "publication-work:/executor-work",
            "cache:/cache",
          ],
        },
        preview: {
          ...executor("preview"),
          environment: { LACE_PREVIEW_ENABLED: environment.LACE_PREVIEW_ENABLED },
          volumes: ["preview:/run/lace-preview", "preview-work:/executor-work"],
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
      networks: { publication: {}, preview: {} },
      volumes: {
        publication: {},
        "publication-work": {},
        preview: {},
        "preview-work": {},
        output: {},
        cache: {},
      },
    }),
    { mode: 0o600 },
  );
  const compose = (...args) =>
    exec("docker", ["compose", "--project-name", name, "-f", path, ...args], { timeout: 60000 });
  return {
    compose,
    output: (service, ...args) =>
      compose("exec", "-T", service, ...args).then(({ stdout }) => stdout.trim()),
    logs: () => compose("logs", "--no-color").then(({ stdout, stderr }) => stdout + stderr),
  };
}
