import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { forgetTrashGroups } from "../../entities/content/index.js";
import { useSession, useSessionSource } from "../../entities/session/index.js";
import { useAdminClient } from "../../shared/api/index.js";
import { toast } from "../../shared/ui/Toaster/index.js";

/** Ends the session, clears remote state, and returns to login. */
export function useSignOut() {
  const actor = useSession();
  const client = useAdminClient();
  const sessionSource = useSessionSource();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: client.signOut,
    onSuccess: async () => {
      forgetTrashGroups(actor.id);
      sessionSource.invalidate();
      toast.dismiss();
      queryClient.clear();
      await navigate({ search: { redirect: "/content" }, to: "/login" });
    },
  });
}
