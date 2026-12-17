/**
 * Đổi tên dòng ghi chú "PB-*" (Plan B) thành "Cấn trừ đợt 2" trên dữ liệu đã ghi.
 * Hàm thuần, chạy lại không đổi thêm (chuỗi đích không chứa chuỗi nguồn).
 */
export const NETOFF_MARKER_RENAMES: readonly (readonly [string, string])[] = [
  ['[PB-CT]', '[Cấn trừ đợt 2]'],
  ['[PB-1080]', '[Cấn trừ đợt 2 - 1080]'],
  ['[PB-WO]', '[Cấn trừ đợt 2 - WO]'],
  ['[PB-TD]', '[Cấn trừ đợt 2 - tồn đọng]'],
  ['Plan B 10/12/2026:', 'Cấn trừ đợt 2 10/12/2026:'],
];

export function renameNetoffMarkers(text: string | null): string | null {
  if (text === null) return null;
  return NETOFF_MARKER_RENAMES.reduce(
    (acc, [from, to]) => acc.split(from).join(to),
    text,
  );
}
