export function isTransientStorageFailure(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  const code = "code" in error ? error.code : undefined;
  return (
    code === "SQLITE_BUSY" ||
    code === "SQLITE_LOCKED" ||
    code === "STORAGE_UNAVAILABLE" ||
    /^D1_ERROR:.*(?:overloaded|reset|temporarily unavailable)/iu.test(error.message)
  );
}
