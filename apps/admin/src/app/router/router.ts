import { McpConsentPage } from "../../pages/mcp-consent/index.js";
import { MAX_ENTRY_SEARCH_LENGTH } from "@lacecms/contracts";
import { MODEL_KEY_PATTERN } from "@lacecms/content";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  redirect,
  type RouterHistory,
  type SearchSchemaInput,
} from "@tanstack/react-router";
import { readSetupState } from "../../entities/setup/index.js";
import { parseReferenceUseSearch } from "../../entities/content/index.js";
import { SetupPage, SetupStateError } from "../../pages/setup/index.js";
import { can, type AdminSessionSource } from "../../entities/session/index.js";
import { AcceptInvitePage } from "../../pages/accept-invite/index.js";
import { AccountPage } from "../../pages/account/index.js";
import { BuildsPage } from "../../pages/builds/index.js";
import { ContentPage } from "../../pages/content/index.js";
import { EntryPage } from "../../pages/entry/index.js";
import { ForgotPasswordPage } from "../../pages/forgot-password/index.js";
import { LoginPage } from "../../pages/login/index.js";
import { MediaPage } from "../../pages/media/index.js";
import { ModelPage } from "../../pages/model/index.js";
import { NotFoundPage, StandaloneNotFoundPage } from "../../pages/not-found/index.js";
import { PendingPage } from "../../pages/pending/index.js";
import { ResetPasswordPage } from "../../pages/reset-password/index.js";
import { SchedulePage } from "../../pages/schedule/index.js";
import { SettingsPage } from "../../pages/settings/index.js";
import { TrashPage } from "../../pages/trash/index.js";
import { UsersPage } from "../../pages/users/index.js";
import { createAdminClient, type AdminClient } from "../../shared/api/index.js";
import { safeReturnPath } from "../../shared/lib/index.js";
import { AdminShellLayout } from "../../widgets/admin-shell/index.js";
import { parseCollectionSearch } from "./collection-search.js";
import { parseMediaSearch } from "./media-search.js";

export interface AdminRouterContext {
  readonly client: AdminClient;
  readonly sessionSource: AdminSessionSource;
}

// Route ids are part of the admin's internal contract: screens below `app`
// read params and context through `getRouteApi` with these ids.
const rootRoute = createRootRouteWithContext<AdminRouterContext>()({
  component: Outlet,
  notFoundComponent: StandaloneNotFoundPage,
});
const loginRoute = createRoute({
  beforeLoad: async ({ context, search }) => {
    if (search.previewReturn && (await context.sessionSource.get()) !== null)
      throw redirect({
        href: `/api/v1/admin/preview/authorize?resume=${encodeURIComponent(search.previewReturn)}`,
        reloadDocument: true,
      });
    if (!search.mcpTransaction && (await context.sessionSource.get()) !== null)
      throw redirect({ to: "/content" });
  },
  component: LoginPage,
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: (
    search: Record<string, unknown>,
  ): {
    redirect?: string | undefined;
    mcpTransaction?: string | undefined;
    previewReturn?: string | undefined;
    reset?: boolean | undefined;
    setupComplete?: boolean | undefined;
  } => ({
    previewReturn:
      typeof search.previewReturn === "string" &&
      /^\/view\/[A-Za-z0-9_-]{1,128}(?![\s\S])/u.test(search.previewReturn)
        ? search.previewReturn
        : undefined,
    mcpTransaction:
      typeof search.mcpTransaction === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
        search.mcpTransaction,
      )
        ? search.mcpTransaction
        : undefined,
    setupComplete:
      search.setupComplete === true || search.setupComplete === "true" ? true : undefined,
    redirect: typeof search.redirect === "string" ? safeReturnPath(search.redirect) : undefined,
    // Only a flag: the password-changed notice never carries the reset token.
    reset: search.reset === true || search.reset === "true" ? true : undefined,
  }),
});
// The OAuth provider uses this alias for the existing sign-in form.
const signInAliasRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  beforeLoad: ({ search }) => {
    throw redirect({ to: "/login", search: { mcpTransaction: search.mcpTransaction } });
  },
  validateSearch: (search: Record<string, unknown>) => ({
    mcpTransaction:
      typeof search.mcpTransaction === "string" &&
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(
        search.mcpTransaction,
      )
        ? search.mcpTransaction
        : undefined,
  }),
});
// Account screens reached from emailed links. They stay public even for a
// signed-in visitor, who keeps their session; accept and reset read their
// token from the URL fragment inside the page, never from route state.
const acceptInviteRoute = createRoute({
  component: AcceptInvitePage,
  getParentRoute: () => rootRoute,
  path: "/accept-invite",
});
const forgotPasswordRoute = createRoute({
  component: ForgotPasswordPage,
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
});
const resetPasswordRoute = createRoute({
  component: ResetPasswordPage,
  getParentRoute: () => rootRoute,
  path: "/reset-password",
});
const setupRoute = createRoute({
  beforeLoad: async ({ context, search }) => {
    if ((await context.sessionSource.get()) !== null) throw redirect({ to: "/content" });
    if ((await readSetupState(context.client)).setupComplete)
      throw redirect({ to: "/login", search: { redirect: search.redirect } });
  },
  component: SetupPage,
  errorComponent: SetupStateError,
  getParentRoute: () => rootRoute,
  path: "/setup",
  validateSearch: (search: Record<string, unknown>) => ({
    redirect: typeof search.redirect === "string" ? safeReturnPath(search.redirect) : undefined,
  }),
});
const protectedRoute = createRoute({
  beforeLoad: async ({ context, location }) => {
    const session = await context.sessionSource.get();
    if (session === null) {
      const state = await readSetupState(context.client);
      throw redirect({
        search: { redirect: safeReturnPath(`${location.pathname}${location.searchStr}`) },
        to: state.setupComplete ? "/login" : "/setup",
      });
    }
    return { session };
  },
  errorComponent: SetupStateError,
  component: AdminShellLayout,
  getParentRoute: () => rootRoute,
  id: "_protected",
});
const adminIndexRoute = createRoute({
  beforeLoad: () => {
    throw redirect({ to: "/content" });
  },
  getParentRoute: () => protectedRoute,
  path: "/",
});
const contentRoute = createRoute({
  component: ContentPage,
  getParentRoute: () => protectedRoute,
  path: "/content",
});
const modelRoute = createRoute({
  component: ModelPage,
  getParentRoute: () => protectedRoute,
  params: {
    parse: (parameters) => {
      if (!MODEL_KEY_PATTERN.test(parameters.modelKey)) throw notFound();
      return { modelKey: parameters.modelKey };
    },
    stringify: (parameters) => ({ modelKey: parameters.modelKey }),
  },
  path: "/content/$modelKey",
  validateSearch: (search: Record<string, unknown> & SearchSchemaInput) =>
    parseCollectionSearch(search),
});
const entryRoute = createRoute({
  component: EntryPage,
  getParentRoute: () => protectedRoute,
  params: {
    parse: (parameters) => {
      if (!MODEL_KEY_PATTERN.test(parameters.modelKey) || parameters.entryId.length === 0)
        throw notFound();
      return { entryId: parameters.entryId, modelKey: parameters.modelKey };
    },
    stringify: (parameters) => ({ entryId: parameters.entryId, modelKey: parameters.modelKey }),
  },
  path: "/content/$modelKey/$entryId",
  validateSearch: parseReferenceUseSearch,
});
const mediaRoute = createRoute({
  component: MediaPage,
  getParentRoute: () => protectedRoute,
  path: "/media",
  validateSearch: (search: Record<string, unknown> & SearchSchemaInput) => parseMediaSearch(search),
});
const trashRoute = createRoute({
  beforeLoad: ({ context }) => ({ permitted: can(context.session, "content:write") }),
  component: TrashPage,
  getParentRoute: () => protectedRoute,
  path: "/trash",
  validateSearch: (search: Record<string, unknown> & SearchSchemaInput) => {
    const q = typeof search.q === "string" ? search.q.trim() : "";
    return {
      q: q && q.length <= MAX_ENTRY_SEARCH_LENGTH ? q : undefined,
      modelKey:
        typeof search.modelKey === "string" && MODEL_KEY_PATTERN.test(search.modelKey)
          ? search.modelKey
          : undefined,
    };
  },
});
const scheduleRoute = createRoute({
  beforeLoad: ({ context }) => ({ permitted: can(context.session, "content:read") }),
  validateSearch: (search: Record<string, unknown> & SearchSchemaInput) => ({
    view: search.view === "results" ? ("results" as const) : ("pending" as const),
  }),
  component: SchedulePage,
  getParentRoute: () => protectedRoute,
  path: "/schedule",
});
const buildsRoute = createRoute({
  component: BuildsPage,
  getParentRoute: () => protectedRoute,
  path: "/builds",
});
// Every signed-in role manages its own account; no permission guard applies.
const mcpConsentRoute = createRoute({
  component: McpConsentPage,
  getParentRoute: () => protectedRoute,
  path: "/mcp/consent",
  validateSearch: (search: Record<string, unknown>) => ({
    mcpTransaction: typeof search.mcpTransaction === "string" ? search.mcpTransaction : "",
  }),
});
const accountRoute = createRoute({
  component: AccountPage,
  getParentRoute: () => protectedRoute,
  path: "/account",
});
const usersRoute = createRoute({
  beforeLoad: ({ context }) => ({ permitted: can(context.session, "users:manage") }),
  component: UsersPage,
  getParentRoute: () => protectedRoute,
  path: "/users",
});
const settingsRoute = createRoute({
  beforeLoad: ({ context }) => ({ permitted: can(context.session, "settings:manage") }),
  component: SettingsPage,
  getParentRoute: () => protectedRoute,
  path: "/settings",
});
// Every path no other route claims is a protected screen, so anonymous
// visitors sign in first and signed-in visitors keep the shell's navigation.
const notFoundRoute = createRoute({
  component: NotFoundPage,
  getParentRoute: () => protectedRoute,
  path: "$",
});
const routeTree = rootRoute.addChildren([
  loginRoute,
  signInAliasRoute,
  acceptInviteRoute,
  forgotPasswordRoute,
  resetPasswordRoute,
  setupRoute,
  protectedRoute.addChildren([
    adminIndexRoute,
    contentRoute,
    modelRoute,
    entryRoute,
    mediaRoute,
    trashRoute,
    buildsRoute,
    scheduleRoute,
    accountRoute,
    mcpConsentRoute,
    usersRoute,
    settingsRoute,
    notFoundRoute,
  ]),
]);

export function createAdminRouter(
  sessionSource: AdminSessionSource,
  history?: RouterHistory,
  client: AdminClient = createAdminClient(),
) {
  return createRouter({
    basepath: "/admin",
    context: { client, sessionSource },
    defaultPendingComponent: PendingPage,
    defaultPendingMs: 0,
    ...(history === undefined ? {} : { history }),
    routeTree,
  });
}

declare module "@tanstack/react-router" {
  interface Register {
    router: ReturnType<typeof createAdminRouter>;
  }
}
