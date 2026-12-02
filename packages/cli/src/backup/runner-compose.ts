import { dirname, isAbsolute, join, relative, sep } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { boundedProcess } from "../doctor/doctor-io.js";
import { isCliRecord } from "../shared/record.js";
import { selectedRelease } from "./database.js";
import { hostCoordinator } from "./runner-coordinator.js";
import type { RunnerConfig } from "./runner-config.js";
import type { RunnerJournal } from "./runner-journal.js";
import { openRunnerSocket } from "./runner-socket.js";
import type { RunnerAdapter, RunnerClaim } from "./runner.js";

type Config = Extract<RunnerConfig, { target: "node" }>;
const stopOrder = [
  "dispatcher",
  "builder",
  "publication-executor",
  "preview-executor",
  "api",
] as const;
type Service = (typeof stopOrder)[number];
const knownServices = new Set([
  ...stopOrder,
  "web",
  "minio",
  "minio-init",
  "migrate",
  "static-output-init",
]);
const idPattern = /^[0-9a-f]{64}$/u;
const cli = "/opt/lace/workspace/packages/cli/dist/bin.js";

interface Container {
  readonly Id: string;
  readonly Name: string;
  readonly Image: string;
  readonly State: {
    readonly Running: boolean;
    readonly ExitCode: number;
    readonly OOMKilled: boolean;
    readonly Health?: { readonly Status: string };
  };
  readonly Config: { readonly Image: string; readonly Labels: Record<string, string> };
  readonly Mounts: {
    readonly Source: string;
    readonly Destination: string;
    readonly RW: boolean;
  }[];
}

interface ComposeState {
  readonly claim: RunnerClaim;
  readonly writers: readonly { readonly id: string; readonly service: Service }[];
  readonly api: string;
  readonly image: string;
  readonly selectedImage: string;
  readonly configHash: string;
  readonly stopped: readonly string[];
  readonly pendingStop?: string;
  readonly capture: "none" | "started" | "finished";
}

function error(): never {
  throw new Error("The configured Compose installation could not be verified.");
}

function overlaps(parent: string, child: string): boolean {
  const suffix = relative(parent, child);
  return !isAbsolute(suffix) && suffix !== ".." && !suffix.startsWith(".." + sep);
}

export async function createComposeRunner(
  config: Config,
  journal: RunnerJournal,
  subprocess = boundedProcess,
  socket = openRunnerSocket,
): Promise<RunnerAdapter> {
  if (config.archiveDirectory.includes(":")) error();
  const root = dirname(config.composeFile);
  const environment = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    DOCKER_HOST: process.env.DOCKER_HOST,
    DOCKER_CONTEXT: process.env.DOCKER_CONTEXT,
    LACE_BACKUP_SOCKET_DIRECTORY: config.socketDirectory,
  };
  const docker = (args: readonly string[], signal: AbortSignal) =>
    subprocess("docker", args, root, signal, environment);
  const compose = (args: readonly string[], signal: AbortSignal) =>
    docker(
      [
        "compose",
        "--project-name",
        config.project,
        "--env-file",
        config.environmentFile,
        "--file",
        config.composeFile,
        "--file",
        config.overlayFile,
        ...args,
      ],
      signal,
    );
  const inspect = async (id: string, signal: AbortSignal): Promise<Container> => {
    if (!idPattern.test(id)) error();
    const value = JSON.parse(
      await docker(["inspect", "--type", "container", "--format", "{{json .}}", id], signal),
    ) as Container;
    if (value.Id !== id || value.Config.Labels["com.docker.compose.project"] !== config.project)
      error();
    return value;
  };
  const enumerate = async (signal: AbortSignal) => {
    const ids = await compose(["ps", "--all", "--quiet", "--no-trunc"], signal);
    return Promise.all(
      ids
        .split(/\s+/u)
        .filter(Boolean)
        .map((id) => inspect(id, signal)),
    );
  };
  const one = (containers: readonly Container[], service: string): Container | undefined => {
    const matches = containers.filter(
      (item) =>
        item.Config.Labels["com.docker.compose.service"] === service &&
        item.Config.Labels["com.docker.compose.oneoff"]?.toLowerCase() !== "true",
    );
    if (matches.length > 1) error();
    return matches[0];
  };
  const imageId = (image: string, signal: AbortSignal) =>
    docker(["image", "inspect", "--format", "{{.Id}}", image], signal);
  const configHash = async (service: string, signal: AbortSignal) => {
    const raw = await compose(["config", "--hash", service], signal);
    const [name, hash] = raw.split(/\s+/u);
    if (name !== service || hash === undefined || !idPattern.test(hash)) return error();
    return hash;
  };

  const select = async (signal: AbortSignal) => {
    const value: unknown = JSON.parse(await compose(["config", "--format", "json"], signal));
    if (
      !isCliRecord(value) ||
      value.name !== config.project ||
      !isCliRecord(value.services) ||
      Object.keys(value.services).some((name) => !knownServices.has(name as Service))
    )
      return error();
    for (const service of Object.values(value.services)) {
      if (!isCliRecord(service) || !Array.isArray(service.volumes)) continue;
      for (const mount of service.volumes as unknown[]) {
        if (!isCliRecord(mount) || mount.type !== "bind" || typeof mount.source !== "string")
          continue;
        const { source } = mount;
        if (
          [config.stateDirectory, config.archiveDirectory].some(
            (directory) => overlaps(source, directory) || overlaps(directory, source),
          )
        )
          return error();
      }
    }
    const containers = await enumerate(signal);
    const api = one(containers, "api");
    const storage = one(containers, "minio");
    const web = one(containers, "web");
    if (
      !api?.State.Running ||
      !storage?.State.Running ||
      !web?.State.Running ||
      api.State.Health?.Status !== "healthy" ||
      api.Config.Labels["org.opencontainers.image.version"] !== (await selectedRelease()) ||
      !api.Mounts.some(
        (mount) =>
          mount.Source === config.socketDirectory &&
          mount.Destination === "/run/lace-backup" &&
          !mount.RW,
      )
    )
      return error();
    const database = api.Mounts.find((mount) => mount.Destination === "/data");
    if (database === undefined) return error();
    const apiConfig = value.services.api;
    const selectedImage =
      isCliRecord(apiConfig) && typeof apiConfig.image === "string"
        ? apiConfig.image
        : api.Config.Image;
    if ((await imageId(selectedImage, signal)) !== api.Image) return error();
    const writers = stopOrder.flatMap((service) => {
      const item = one(containers, service);
      return item?.State.Running ? [{ service, id: item.Id }] : [];
    });
    for (const writer of writers) {
      if (
        (await configHash(writer.service, signal)) !==
        one(containers, writer.service)?.Config.Labels["com.docker.compose.config-hash"]
      )
        return error();
    }
    if (
      containers.some(
        (item) =>
          item.State.Running &&
          ![storage.Id, web.Id, ...writers.map((writer) => writer.id)].includes(item.Id),
      )
    )
      return error();
    const dispatcher = one(containers, "dispatcher");
    if (
      dispatcher?.State.Running &&
      !dispatcher.Mounts.some(
        (mount) => mount.Destination === "/data" && mount.Source === database.Source,
      )
    )
      return error();
    return {
      api: api.Id,
      image: api.Image,
      selectedImage,
      writers,
      configHash: api.Config.Labels["com.docker.compose.config-hash"]!,
    };
  };

  const key = "compose-maintenance";
  const state = (claim: RunnerClaim) => {
    const saved = journal.read<ComposeState>(key);
    return saved?.claim.id === claim.id && saved.claim.generation === claim.generation
      ? saved
      : undefined;
  };
  const stopped = async (saved: ComposeState, signal: AbortSignal) => {
    const containers = await enumerate(signal);
    if (
      containers.some(
        (item) =>
          item.State.Running &&
          !["web", "minio"].includes(item.Config.Labels["com.docker.compose.service"] ?? ""),
      )
    )
      error();
    for (const { service, id } of saved.writers) {
      const writer = one(containers, service);
      if (
        writer?.Id !== id ||
        writer.State.Running ||
        writer.State.OOMKilled ||
        writer.State.ExitCode !== 0
      )
        error();
    }
    if (
      (await imageId(saved.selectedImage, signal)) !== saved.image ||
      (await configHash("api", signal)) !== saved.configHash
    )
      error();
  };
  const control = hostCoordinator(journal);
  const close = await socket(config.socketDirectory, control);
  return {
    control,
    async available(signal) {
      try {
        await select(signal);
        return true;
      } catch {
        return false;
      }
    },
    async prepare(claim, signal) {
      let saved: ComposeState = { claim, ...(await select(signal)), stopped: [], capture: "none" };
      journal.write(key, saved);
      for (const writer of saved.writers) {
        signal.throwIfAborted();
        saved = { ...saved, stopped: [...saved.stopped, writer.id], pendingStop: writer.id };
        journal.write(key, saved);
        await docker(["stop", "--time", String(config.drainSeconds), writer.id], signal);
        const { pendingStop: _pending, ...confirmed } = saved;
        saved = confirmed;
        journal.write(key, saved);
        const result = await inspect(writer.id, signal);
        if (result.State.Running || result.State.ExitCode !== 0 || result.State.OOMKilled) error();
      }
      await stopped(saved, signal);
    },
    async capture(claim, _output, signal) {
      const saved = state(claim);
      if (saved === undefined) return error();
      await stopped(saved, signal);
      const checkout = join("/backup", claim.id);
      journal.write(key, { ...saved, capture: "started" });
      const output = await compose(
        [
          "run",
          "--pull",
          "never",
          "--no-deps",
          "-T",
          "--name",
          `lace-backup-${claim.id}`,
          "--volume",
          `${config.archiveDirectory}:/backup`,
          "api",
          "node",
          cli,
          "backup",
          "create",
          "--target",
          "node",
          "--output",
          checkout,
          "--quiesced",
          "--json",
        ],
        signal,
      );
      journal.write(key, { ...saved, capture: "finished" });
      await stopped(saved, signal);
      const result: unknown = JSON.parse(output);
      if (
        !isCliRecord(result) ||
        result.code !== "BACKUP_CREATED" ||
        result.ok !== true ||
        !isCliRecord(result.data) ||
        result.data.directory !== checkout ||
        typeof result.data.backup !== "string"
      )
        return error();
      return result.data.backup;
    },
    async settled(claim, signal) {
      const current = state(claim);
      if (current?.pendingStop && (await inspect(current.pendingStop, signal)).State.Running)
        return false;
      if (current?.capture === "started") {
        const ids = await docker(
          ["ps", "-a", "--quiet", "--no-trunc", "--filter", `name=^/lace-backup-${claim.id}$`],
          signal,
        );
        // If completion was lost, the Docker request may still be in flight.
        if (!ids) return false;
        const container = await inspect(ids, signal);
        return container.Name === `/lace-backup-${claim.id}` && !container.State.Running;
      }
      return true;
    },
    async resume(claim, signal) {
      const current = state(claim);
      if (current === undefined) return true;
      if (current.pendingStop && (await inspect(current.pendingStop, signal)).State.Running)
        return false;
      if (current.capture !== "none") {
        const ids = await docker(
          ["ps", "-a", "--quiet", "--no-trunc", "--filter", `name=^/lace-backup-${claim.id}$`],
          signal,
        );
        if (ids) {
          const capture = await inspect(ids, signal);
          if (capture.Name !== `/lace-backup-${claim.id}` || capture.State.Running) return false;
          // Reconciliation can restart after removing the known completed container.
          journal.write(key, { ...current, capture: "finished" });
          await docker(["rm", capture.Id], signal);
        }
      }
      for (const id of [...current.stopped].reverse()) {
        if (!(await inspect(id, signal)).State.Running) await docker(["start", id], signal);
        for (;;) {
          const container = await inspect(id, signal);
          if (
            container.State.Running &&
            (container.State.Health === undefined || container.State.Health.Status === "healthy")
          )
            break;
          await delay(1_000, undefined, { signal });
        }
      }
      return true;
    },
    close,
  };
}
