import { useRef } from "react";
import type { TrashGroupConfirmRequestDto } from "@lacecms/contracts";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  beginTrashSubmission,
  finishTrashSubmission,
  forgetTrashGroups,
  refreshTrashState,
} from "../../entities/content/index.js";
import { useSession, useSessionRecovery, useSessionSource } from "../../entities/session/index.js";
import { AdminClientError, useAdminClient } from "../../shared/api/index.js";

export function useTrashSubmission(onAccepted: () => void) {
  const submitted = useRef(false);
  const client = useAdminClient();
  const cache = useQueryClient();
  const { id } = useSession();
  const source = useSessionSource();
  const submit = useMutation({
    mutationFn: async (request: TrashGroupConfirmRequestDto) => {
      const key = crypto.randomUUID();
      beginTrashSubmission(id, key);
      try {
        const { groupId } = await client.confirmTrashGroup(request, key);
        finishTrashSubmission(id, key, groupId);
      } catch (error) {
        if (error instanceof AdminClientError && error.status && error.status < 500) {
          forgetTrashGroups(id, key);
          throw error;
        }
        // Admission may already have committed. Resolve by key, never POST again.
        finishTrashSubmission(id, key);
      }
    },
    onSettled: async (_, error) => {
      if ((await source.get())?.id !== id) return;
      if (!error) {
        submitted.current = true;
        onAccepted();
      }
      refreshTrashState(cache);
    },
  });
  useSessionRecovery(submit.error);
  // Clearing selection disables the trigger. Wait until Radix releases the focus trap.
  function onCloseAutoFocus(event: Event) {
    if (!submitted.current) return;
    submitted.current = false;
    const heading =
      document.getElementById("trash-title") ?? document.getElementById("model-title");
    if (heading) {
      event.preventDefault();
      heading.focus();
    }
  }
  return { submit, onCloseAutoFocus };
}
