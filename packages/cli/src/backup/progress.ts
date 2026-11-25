import type { ResourceIdentity } from "./target.js";

export interface BackupProgress {
  phase: string;
  directory?: string;
  destination?: ResourceIdentity;
  readonly affectedStores: ("media" | "database")[];
}
