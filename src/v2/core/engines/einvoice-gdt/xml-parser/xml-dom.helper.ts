/** Đọc thẻ XML hóa đơn theo danh sách tên thẻ ưu tiên. */
export function getText(doc: Document, ...tags: string[]): string | null {
  for (const tag of tags) {
    // Thử theo tên tag thuần (không namespace)
    const els = doc.getElementsByTagName(tag);
    if (els.length > 0 && els[0].textContent?.trim()) {
      return els[0].textContent.trim();
    }
  }
  return null;
}

export function getTextIn(
  parent: Element | null,
  ...tags: string[]
): string | null {
  if (!parent) return null;
  for (const tag of tags) {
    const els = parent.getElementsByTagName(tag);
    if (els.length > 0 && els[0].textContent?.trim()) {
      return els[0].textContent.trim();
    }
  }
  return null;
}

export function toNum(val: string | null | undefined): number {
  if (!val) return 0;
  const cleaned = val.replace(/[,\s%]/g, '');
  const n = Number(cleaned);
  return isNaN(n) ? 0 : n;
}
