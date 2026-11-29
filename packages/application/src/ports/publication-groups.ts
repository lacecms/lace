import type { BuildQueueReceipt } from "./builds.js";

export interface PublicationSelection {
  readonly entryId: string;
  readonly revision: number;
}
export interface AdmitPublicationGroup {
  readonly actorId: string;
  readonly modelKey: string;
  readonly requestKey: string;
  readonly selection: readonly PublicationSelection[];
}
export interface PublicationGroupLease {
  readonly groupId: string;
  readonly generation: number;
  readonly actorId: string;
  readonly modelKey: string;
}
export type PublicationMemberState = "pending" | "published" | "current" | "failed";

export interface PublicationGroupItem extends PublicationSelection {
  readonly ordinal: number;
  readonly label: string;
  readonly state: PublicationMemberState;
  readonly reason: string | null;
  readonly fieldPath: string | null;
  readonly blocker: string | null;
}
export interface PublicationGroupPage {
  readonly closedAt: number | null;
  readonly counts: Readonly<Record<PublicationMemberState, number>>;
  readonly receipt: BuildQueueReceipt | null;
  readonly items: readonly PublicationGroupItem[];
}

export type PublicationAdmission =
  | { readonly kind: "accepted"; readonly groupId: string }
  | { readonly kind: "forbidden" | "conflict" | "invalid" };

export interface PublicationGroupPort {
  close(
    lease: PublicationGroupLease,
    event: import("./outbox.js").OutboxEventRequest,
    now: number,
  ): Promise<boolean>;
  next(lease: PublicationGroupLease, now: number): Promise<PublicationSelection | null>;
  retry(
    lease: PublicationGroupLease,
    member: PublicationSelection,
    now: number,
  ): Promise<PublicationMemberState | null>;
  settle(
    lease: PublicationGroupLease,
    member: PublicationSelection,
    now: number,
    diagnostic?: PublicationDiagnostic,
  ): Promise<PublicationMemberState | null>;
  publish(
    lease: PublicationGroupLease,
    prepared: PreparedPublication,
    now: number,
  ): Promise<boolean>;
  admit(input: AdmitPublicationGroup, now: number): Promise<PublicationAdmission>;
  claim(groupId: string, now: number): Promise<PublicationGroupLease | null>;
  release(lease: PublicationGroupLease, now: number): Promise<boolean>;
  due(now: number, limit: number): Promise<readonly string[]>;
  page(
    groupId: string,
    actorId: string,
    modelKey: string,
    afterOrdinal: number,
    limit: number,
    now: number,
  ): Promise<PublicationGroupPage | null>;
  purge(now: number): Promise<number>;
}

export interface PreparedPublication {
  readonly entry: import("@lacecms/domain").ContentEntry;
  readonly command: import("./content.js").PublishContentEntryCommand;
  readonly structureHash: string;
  readonly projectionHash: string;
}

export interface PublicationDiagnostic {
  readonly reason: string;
  readonly fieldPath?: string;
  readonly blocker?: string;
}
