/**
 * Gán `parentId` làm cha của `id` có tạo vòng lặp không.
 * `parentOf` là bản đồ id → id cha của cây hiện tại.
 */
export function wouldCreateAccountCycle(
  id: string,
  parentId: string | null,
  parentOf: ReadonlyMap<string, string | null>,
): boolean {
  const seen = new Set<string>();
  let current = parentId;
  while (current) {
    if (current === id || seen.has(current)) return true;
    seen.add(current);
    current = parentOf.get(current) ?? null;
  }
  return false;
}
