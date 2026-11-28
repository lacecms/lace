import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

export async function prepareBackupSupervisor(work, apiImage, run) {
  if (process.platform !== "darwin") {
    const root = await realpath(await mkdtemp(join(tmpdir(), "lx-backup-")));
    const socketDirectory = join(root, "socket");
    await mkdir(socketDirectory, { mode: 0o700 });
    return {
      socketDirectory,
      stateDirectory: join(root, "state"),
      start: (cwd, config) =>
        spawn(
          process.execPath,
          [
            join(cwd, "node_modules/@lacecms/cli/dist/bin.js"),
            "backup",
            "runner",
            "--config",
            config,
          ],
          { cwd, stdio: ["ignore", "ignore", "pipe"] },
        ),
      dispose: () => rm(root, { recursive: true, force: true }),
    };
  }

  // A file bind from macOS cannot carry Unix socket connections into the Linux VM.
  const name = "lx-bk-" + randomBytes(5).toString("hex");
  const image = name + ":local";
  const stateDirectory = join(work, name);
  const stage = await mkdtemp(join(work, name + "-build-"));
  try {
    await writeFile(
      join(stage, "Dockerfile"),
      [
        "FROM docker:29.0.1-cli AS docker_cli",
        "FROM " + apiImage,
        "COPY --from=docker_cli /usr/local/bin/docker /usr/local/bin/docker",
        "COPY --from=docker_cli /usr/local/libexec/docker/cli-plugins/docker-compose /usr/local/libexec/docker/cli-plugins/docker-compose",
      ].join("\n") + "\n",
    );
    await run("build-linux-backup-supervisor", "docker", ["build", "-t", image, stage]);
  } finally {
    await rm(stage, { recursive: true, force: true });
  }
  await run("create-linux-backup-socket-volume", "docker", ["volume", "create", name]);
  const socketDirectory = (
    await run("inspect-linux-backup-socket-volume", "docker", [
      "volume",
      "inspect",
      "--format",
      "{{.Mountpoint}}",
      name,
    ])
  ).trim();
  const container = [
    "--mount",
    "type=bind,src=/var/run/docker.sock,dst=/var/run/docker.sock",
    "--mount",
    `type=bind,src=${work},dst=${work}`,
  ];
  return {
    socketDirectory,
    stateDirectory,
    compose: (label, cwd, args) =>
      run(label, "docker", [
        "run",
        "--rm",
        ...container,
        "--workdir",
        cwd,
        "--entrypoint",
        "docker",
        image,
        ...args,
      ]),
    start: (_cwd, config) =>
      spawn(
        "docker",
        [
          "run",
          "--rm",
          "--init",
          "--name",
          name,
          ...container,
          "--mount",
          `type=volume,src=${name},dst=${socketDirectory}`,
          "--entrypoint",
          "/bin/sh",
          image,
          "-ec",
          'chmod 0700 "$1"; exec node /opt/lace/workspace/packages/cli/dist/bin.js backup runner --config "$2"',
          "lace-backup-supervisor",
          socketDirectory,
          config,
        ],
        { stdio: ["ignore", "ignore", "pipe"] },
      ),
    dispose: async () => {
      await run("remove-linux-backup-socket-volume", "docker", ["volume", "rm", name]);
      await run("remove-linux-backup-supervisor-image", "docker", ["image", "rm", image]);
    },
  };
}
