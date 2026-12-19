import { ulid } from "ulid";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { can, useSession, useSessionRecovery } from "../../entities/session/index.js";
import {
  AdminClientError,
  isSessionExpiredError,
  adminQueryKeys,
  useAdminClient,
  type AdminClient,
} from "../../shared/api/index.js";

type Command =
  | { method: "put"; input: Parameters<AdminClient["putPublicationSchedule"]>[1] }
  | { method: "cancel"; input: Parameters<AdminClient["cancelPublicationSchedule"]>[1] };
type Mode = "now" | "schedule" | "cancel" | "retry";

function rejection(error: unknown) {
  if (!(error instanceof AdminClientError)) return;
  switch (error.status) {
    case 401:
      return "Your session expired. Sign in again.";
    case 403:
      return "You do not have permission to manage this schedule.";
    case 404:
      return "This entry is missing or inactive. Check the content list.";
    case 409:
      return "The schedule or saved draft changed. Review the current entry and schedule before confirming again.";
    case 422:
      if (error.issues?.some((issue) => issue.path === "/requestedAt"))
        return "Choose a new publication time in the future.";
      if (error.issues?.some((issue) => issue.path === "/acknowledgeLatest"))
        return "Review and confirm publication of the latest saved draft.";
      return "The saved draft cannot be scheduled. Check its fields, path and dependencies before trying again.";
    case 503:
      if (error.code === "PUBLICATION_SCHEDULE_UNAVAILABLE")
        return "New schedules are paused. You can still cancel a pending publication.";
      break;
    default:
      if (error.status && error.status >= 400 && error.status < 500 && error.status !== 408)
        return "Schedule request rejected. Review the entry and try again.";
  }
}

function failureMessage(error: unknown) {
  const id = error instanceof AdminClientError ? error.requestId : undefined;
  const message =
    rejection(error) ?? "The result is uncertain. Check the schedule or retry the exact request.";
  return id && /^[a-zA-Z0-9._-]{1,128}$/.test(id) ? message + " Request ID " + id + "." : message;
}

export function usePublicationSchedule(entryId: string, modelKey: string, active: boolean) {
  const session = useSession();
  const client = useAdminClient();
  const enabled = active && can(session, "content:read");
  const authorized = enabled && can(session, "content:publish");
  const [mode, setMode] = useState<Mode>();
  const reviewOpen = mode !== undefined;
  const [announcement, setAnnouncement] = useState("");
  const trigger = useRef<HTMLElement | null>(null);
  const cancelVersion = useRef<string | null>(null);
  const queryKey = adminQueryKeys.publicationSchedule(entryId, session.id);
  const query = useQuery({
    enabled,
    queryKey,
    queryFn: async ({ signal }) => ({
      ...(await client.loadPublicationSchedule(entryId, signal)),
      receivedAt: performance.now(),
    }),
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchInterval: ({ state }) =>
      state.status === "success" && state.fetchStatus === "idle" ? 60_000 : false,
  });
  useSessionRecovery(query.error);
  const queryClient = useQueryClient();
  const item = query.data?.schedule;
  const receipt =
    item &&
    (item.state === "published" ||
      item.state === "current" ||
      (item.state === "cancelled" && item.reason !== "manual"))
      ? query.data?.version
      : undefined;
  useEffect(() => {
    if (!enabled || !receipt) return;
    // A receipt identifies the operation, never the current live snapshot.
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.entry(entryId) });
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.modelEntries(modelKey) });
    void queryClient.invalidateQueries({ queryKey: adminQueryKeys.references });
  }, [enabled, receipt, entryId, modelKey, queryClient]);
  const { refetch } = query;
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState === "visible" && navigator.onLine)
        void refetch({ cancelRefetch: false });
    };
    if (reviewOpen) refresh();
    // Query also handles visibilitychange and reconnect. A window can
    // regain focus without ever becoming hidden.
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [enabled, reviewOpen, refetch, entryId, session.id]);
  const write = useMutation({
    mutationFn: (command: Command) =>
      command.method === "put"
        ? client.putPublicationSchedule(entryId, command.input)
        : client.cancelPublicationSchedule(entryId, command.input),
    retry: false,
    networkMode: "always",
    gcTime: 0,
  });
  useSessionRecovery(write.error);
  const [attempt, setAttempt] = useState<Command>();
  const [failure, setFailure] = useState<string>();
  const { reset } = write;
  useLayoutEffect(() => {
    setMode(undefined);
    setAnnouncement("");
    setAttempt(undefined);
    setFailure(undefined);
    reset();
  }, [authorized, session.id, entryId, reset]);
  useLayoutEffect(() => {
    if (!isSessionExpiredError(query.error)) return;
    setMode(undefined);
    setAttempt(undefined);
    setFailure(undefined);
    reset();
  }, [query.error, reset]);
  const sample = enabled && query.isSuccess ? query.data : undefined;
  const open = (next: Mode, button?: HTMLElement) => {
    if (next !== "retry") setFailure(undefined);
    trigger.current = button ?? null;
    cancelVersion.current = sample?.version ?? null;
    setAnnouncement("");
    setMode(next);
  };
  const refresh = () => {
    if (!enabled) return;
    void queryClient.cancelQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey });
  };
  function submit(command: Command) {
    if (!authorized || queryClient.isMutating() > 0) return;
    setFailure(undefined);
    write.mutate(command, {
      onError: (error) => {
        const ambiguous = !rejection(error);
        setAttempt(ambiguous ? command : undefined);
        setFailure(failureMessage(error));
        if (isSessionExpiredError(error)) {
          setMode(undefined);
          return;
        }
        if (error instanceof AdminClientError && error.status === 403) return;
        if (error instanceof AdminClientError && error.status === 409) {
          void queryClient.invalidateQueries({ queryKey: adminQueryKeys.entry(entryId) });
        }
        refresh();
      },
      onSuccess: (result) => {
        // Cancel synchronously before installing the authoritative response.
        void queryClient.cancelQueries({ queryKey });
        queryClient.setQueryData(queryKey, { ...result, receivedAt: performance.now() });
        setAttempt(undefined);
        setAnnouncement(
          result.schedule?.state === "pending"
            ? "Publication scheduled."
            : "Publication schedule updated.",
        );
        setMode(undefined);
        void queryClient.invalidateQueries({ queryKey });
      },
    });
  }
  function create(requestedAt: string, expectedRevision: number) {
    if (!sample?.intakeEnabled || mode !== "schedule") return;
    submit({
      method: "put",
      input: {
        expectedRevision,
        requestedAt,
        expectedVersion: sample.version,
        acknowledgeLatest: true,
        idempotencyKey: ulid(),
      },
    });
  }
  const canCancel =
    sample?.schedule?.state === "pending" && cancelVersion.current === sample.version;
  function cancel() {
    if (mode !== "cancel" || !canCancel || !sample?.version) return;
    submit({
      method: "cancel",
      input: { expectedVersion: sample.version, idempotencyKey: ulid() },
    });
  }
  const retry = attempt ? () => submit(attempt) : undefined;
  return {
    failure,
    retry,
    retryTime: attempt?.method === "put" ? attempt.input.requestedAt : attempt ? null : undefined,
    enabled,
    queryKey,
    query,
    sample,
    refresh,
    authorized,
    mode,
    open,
    setMode,
    trigger,
    create,
    cancel,
    canCancel,
    announcement,
    pending: write.isPending,
  };
}
