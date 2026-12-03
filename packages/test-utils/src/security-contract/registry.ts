import { cases as run0 } from "./setup.js";
import { cases as setupRoutes } from "./setup-routes.js";
import { cases as run1 } from "./users.js";
import { cases as run2 } from "./passwords-sessions.js";
import { cases as run3 } from "./credentials.js";
import { cases as run4 } from "./rate-limits.js";
import { cases as createUsers } from "./create-users.js";
import { cases as resetInvalidation } from "./reset-invalidation.js";
import type { SecurityContractCase } from "./harness.js";
export const securityContractCases: readonly SecurityContractCase[] = Object.freeze([
  ...run0,
  ...setupRoutes,
  ...run1,
  ...createUsers,
  ...run2,
  ...resetInvalidation,
  ...run3,
  ...run4,
]);
