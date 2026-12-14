import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { refreshTrashState } from "../../entities/content/index.js";
import { useSession, useSessionRecovery, useSessionSource } from "../../entities/session/index.js";
import {
  AdminClientError,
  adminQueryKeys,
  errorDescription,
  useAdminClient,
} from "../../shared/api/index.js";
import { toast } from "../../shared/ui/Toaster/index.js";

/** Undo outlives the row or editor that started the move. Keep its exact revision. */
export function useTrashFeedback() {
  const cache = useQueryClient();
  const client = useAdminClient();
  const navigate = useNavigate();
  const actor = useSession();
  const source = useSessionSource();
  const current = async () => (await source.get())?.id === actor.id;

  const restore = useMutation({
    mutationFn: async ({ entryId, revision }: { entryId: string; revision: number }) =>
      (await current()) ? client.restoreTrashEntry(entryId, revision) : null,
    onSuccess: async (result) => {
      if (!result || !(await current())) return;
      const { entry, warnings } = result;
      const modelKey = entry.model.key;
      refreshTrashState(cache, modelKey, entry.id);
      toast.success(`Restored “${entry.draft.title}” as a draft.`, {
        duration: 10000,
        description: warnings.length
          ? `Unavailable references at ${warnings.map(({ path }) => path).join(", ")}.`
          : undefined,
        action: {
          label: "Open entry",
          onClick: () =>
            void navigate({
              params: { modelKey, entryId: entry.id },
              to: "/content/$modelKey/$entryId",
            }),
        },
      });
    },
    onError: async (error) => {
      if (!(await current())) return;
      toast.error(`Could not restore the draft. ${errorDescription(error)}`);
      if (error instanceof AdminClientError && (error.status === 404 || error.status === 409))
        void cache.invalidateQueries({ queryKey: adminQueryKeys.trash });
    },
  });
  useSessionRecovery(restore.error);

  async function moved(modelKey: string, entryId: string, title: string, revision: number) {
    if (!(await current())) return;
    refreshTrashState(cache, modelKey, entryId);
    toast.success(`Moved “${title}” to trash.`, {
      duration: 10000,
      action: { label: "Undo", onClick: () => restore.mutate({ entryId, revision }) },
    });
  }

  return { moved, restore };
}
