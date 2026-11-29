export const releaseAcceptanceSchemaVersion = 2;

// Keep the IDs and applicability fixed for this receipt schema.
const journeys = [
  "snapshots",
  "packed-starter",
  "node-development-guide-browser",
  "compose-release",
  "compose-build-recovery",
  "compose-persistence",
  "shipping-secret-scan",
  "node-contracts-media",
  "consumer-security-probes",
  "gif-proxy-cache",
  "image-delivery-starter-image-variants-lightbox-links-warm-cache",
  "cloudflare-pages-preview",
  "publication-visibility",
  "existing-astro",
  "cloudflare-consumer",
  "cloudflare-pages-tracking",
  "image-delivery-local-cloudflare-gif-validators",
  "template-upgrade",
  "published-template-upgrade",
  "scenario-guides",
  "block-order",
  "weak-etag",
  "builder-source-diagnostics",
  "cloudflare-credentials",
  "packed-platform-restore-rotation",
  "list-settings-mcp-proxy",
  "cloudflare-list-settings-mcp-proxy",
  "packed-preview-node",
  "packed-preview-worker",
  "preview-activation-node-development",
  "preview-activation-vps",
  "preview-activation-worker",
];

export function requiredReleaseJourneys(version) {
  return version === "1.1.0"
    ? [...journeys, "stable-upgrade-and-restore-node", "stable-upgrade-and-restore-cloudflareLocal"]
    : [...journeys];
}

export function createReleaseJourneyRecorder(version) {
  const required = new Set(requiredReleaseJourneys(version));
  const completed = new Set();
  return {
    record: (...ids) => {
      for (const id of ids) {
        if (typeof id !== "string") throw new Error("Acceptance journey IDs must be strings");
        if (completed.has(id)) throw new Error(`Duplicate acceptance journey: ${id}`);
        if (!required.has(id)) throw new Error(`Unknown acceptance journey: ${id}`);
        completed.add(id);
      }
    },
    list: () => [...completed],
    assertComplete: () => {
      const missing = [...required].filter((id) => !completed.has(id));
      if (missing.length) throw new Error(`Missing acceptance journeys: ${missing.join(", ")}`);
    },
  };
}

export function validateReleaseJourneys(ids, version) {
  if (!Array.isArray(ids)) throw new Error("Acceptance journeys must be an array");
  const evidence = createReleaseJourneyRecorder(version);
  for (const id of ids) evidence.record(id);
  evidence.assertComplete();
}
