import type { PageRow, Report } from './build';
import { cellText, LABEL, TABS } from './page';

/** Một dòng trong `ket-qua.json`, do `erp-web/vite/review-store.plugin.ts` ghi. */
export interface ReviewRow {
  verdict: string;
  note: string;
  at: string;
}

const VERDICT: Record<string, string> = {
  OK: 'Đúng',
  WRONG: 'Sai',
  ASK: 'Hỏi lại',
  SEEN: 'Đã xem',
  '': 'Chưa chốt',
};

/** Ghép lựa chọn của người đối soát với số liệu hiện tại, trả các dòng chữ để in. */
export function describeReview(
  report: Report,
  rows: Record<string, ReviewRow>,
): string[] {
  const out: string[] = [];
  const known = new Set<string>();
  for (const tab of TABS.filter((t) => !t.plain)) {
    const list = report[tab.rows] as PageRow[];
    list.forEach((r) => known.add(r.key));
    const of = (r: PageRow) => rows[r.key]?.verdict ?? '';
    const count = (v: string) => list.filter((r) => of(r) === v).length;
    out.push(
      `\n== ${tab.title} (${list.length} dòng): ${Object.keys(VERDICT)
        .map((v) => `${VERDICT[v]} ${count(v)}`)
        .join(', ')}`,
    );
    for (const r of list) {
      const mine = rows[r.key];
      if (!mine) continue;
      // Người chốt Đúng nhưng script chấm Sai hoặc Thiếu: phải hỏi lại trước khi gắn
      const conflict =
        mine.verdict === 'OK' && ['WRONG', 'MISSING'].includes(r.grade);
      if (!conflict && !mine.note && !['WRONG', 'ASK'].includes(mine.verdict)) {
        continue;
      }
      out.push(
        `- [${VERDICT[mine.verdict]}] ${r.cells.map(cellText).filter(Boolean).join(' | ')}`,
        `    Script chấm: ${LABEL[r.grade]}${conflict ? ' (KHÁC với người chốt)' : ''}. Ghi chú: ${mine.note || '(không)'}. ${mine.at}. ${r.key}`,
      );
    }
  }
  const lost = Object.entries(rows).filter(([key]) => !known.has(key));
  if (lost.length) {
    out.push(`\n== Đã chốt nhưng không còn trong DB: ${lost.length}`);
    lost.forEach(([key, r]) =>
      out.push(`- ${key} [${VERDICT[r.verdict]}] ${r.note}`),
    );
  }
  return out;
}
