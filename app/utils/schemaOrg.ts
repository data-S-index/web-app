/**
 * Returns the array if it has items, otherwise undefined, so Schema.org
 * nodes don't emit empty properties like `sameAs: []`.
 */
export function nonEmpty<T>(items: T[] | null | undefined): T[] | undefined {
  return items && items.length > 0 ? items : undefined;
}
