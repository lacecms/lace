/** Active content predicate for a trusted SQL alias of content_entries. */
export function activeEntrySql(entry = "content_entries"): string {
  return `${entry}.deleted_at is null`;
}
