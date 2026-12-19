import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useSessionRecovery } from "../../../entities/session/index.js";
import { BuildStatusInfo } from "../../../entities/site-build/index.js";
import { adminQueryKeys, useAdminClient } from "../../../shared/api/index.js";
import {
  buildDispatchDescription,
  coveringBuildState,
  isTerminalBuildState,
  publicationBuildDescription,
  type PublicationChange,
} from "../build-dispatch.js";
/** Follows the persisted build covering a queued publication until it is terminal. */
export function PublicationBuildStatus({
  change,
  scheduled = false,
  targetVersion,
}: {
  readonly change: PublicationChange;
  readonly scheduled?: boolean;
  readonly targetVersion: number;
}) {
  const client = useAdminClient();
  const history = useQuery({
    queryKey: adminQueryKeys.currentBuilds,
    queryFn: () => client.listBuilds(),
    refetchInterval: (query) =>
      query.state.data !== undefined &&
      isTerminalBuildState(coveringBuildState(query.state.data.items, targetVersion))
        ? false
        : 5_000,
  });
  const site = useQuery({ queryKey: adminQueryKeys.buildSite, queryFn: client.loadBuildSite });
  useSessionRecovery(history.error ?? site.error);
  const state =
    history.data === undefined ? undefined : coveringBuildState(history.data.items, targetVersion);
  const description =
    scheduled && state === undefined
      ? history.isError
        ? "Build history unavailable."
        : "Checking build history…"
      : scheduled && state === "waiting"
        ? `No covering build recorded for version ${targetVersion} yet.`
        : state === undefined
          ? buildDispatchDescription("queued", change)
          : publicationBuildDescription(state, targetVersion, site.data?.site?.label, change);
  return (
    <>
      <span role="status">{description}</span>
      {state === undefined || state === "waiting" ? undefined : (
        <>
          {" "}
          <BuildStatusInfo status={state} />
        </>
      )}{" "}
      <Link className="text-primary underline-offset-4 hover:underline" to="/builds">
        View builds
      </Link>
    </>
  );
}
