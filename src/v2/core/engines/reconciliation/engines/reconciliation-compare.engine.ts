/** Một ô (chứng từ + hóa đơn + cột) mà một lần ghi đã đổi. */
export interface ReconCompareEntry {
  key: string;
  entityCode: string;
  linkCode: string | null;
  field: string | null;
  /** Giá trị là số tiền: so theo 2 chữ số, tính được chênh lệch. */
  money: boolean;
  /** Ngay trước khi ghi; `null` là chưa có. */
  before: string | null;
  after: string | null;
  beforeLabel: string | null;
  afterLabel: string | null;
}

export interface ReconCompareStep {
  batchId: string;
  entries: ReconCompareEntry[];
}

export type ReconCompareKind = 'ADDED' | 'CHANGED' | 'REMOVED' | 'SAME';

export interface ReconCompareRow {
  key: string;
  kind: ReconCompareKind;
  entityCode: string;
  linkCode: string | null;
  field: string | null;
  money: boolean;
  from: string | null;
  to: string | null;
  fromLabel: string | null;
  toLabel: string | null;
  /** Giữa hai lần ghi có người sửa ô này ngoài đối soát. */
  outsideEdit: boolean;
  /** Các lần đã ghi ô này, cũ trước mới sau. */
  edits: {
    batchId: string;
    before: string | null;
    after: string | null;
    beforeLabel: string | null;
    afterLabel: string | null;
  }[];
}

const normalize = (value: string | null, money: boolean): string | null => {
  if (value === null || value === '') return null;
  if (!money) return value;
  const amount = Number(value);
  return amount === 0 ? null : amount.toFixed(2);
};

function kindOf(from: string | null, to: string | null): ReconCompareKind {
  if (from === to) return 'SAME';
  if (from === null) return 'ADDED';
  return to === null ? 'REMOVED' : 'CHANGED';
}

interface Trace {
  entry: ReconCompareEntry;
  from: string | null;
  fromLabel: string | null;
  to: string | null;
  toLabel: string | null;
  lastBatchId: string;
  outsideEdit: boolean;
  edits: ReconCompareRow['edits'];
}

/**
 * So trạng thái sau lần ghi đầu (`steps[0]`) với sau lần ghi cuối, cộng dồn mọi lần ghi ở giữa theo thứ tự thời gian.
 * Ô mà lần đầu không đụng tới thì lấy giá trị ngay trước lần sửa đầu tiên sau đó.
 * Ô chưa lần nào ghi thì không có dữ liệu để so nên không có trong kết quả.
 */
export function compareReconciliationSteps(
  steps: ReconCompareStep[],
): ReconCompareRow[] {
  const traces = new Map<string, Trace>();
  steps.forEach((step, index) => {
    for (const entry of step.entries) {
      const before = normalize(entry.before, entry.money);
      const after = normalize(entry.after, entry.money);
      const beforeLabel = before === null ? null : entry.beforeLabel;
      const afterLabel = after === null ? null : entry.afterLabel;
      const seen = traces.get(entry.key);
      const trace: Trace = seen ?? {
        entry,
        from: before,
        fromLabel: beforeLabel,
        to: before,
        toLabel: beforeLabel,
        lastBatchId: step.batchId,
        outsideEdit: false,
        edits: [],
      };
      if (seen && seen.lastBatchId !== step.batchId && seen.to !== before) {
        trace.outsideEdit = true;
      }
      if (index === 0) {
        trace.from = after;
        trace.fromLabel = afterLabel;
      }
      trace.entry = entry;
      trace.to = after;
      trace.toLabel = afterLabel;
      trace.lastBatchId = step.batchId;
      trace.edits.push({
        batchId: step.batchId,
        before,
        after,
        beforeLabel,
        afterLabel,
      });
      traces.set(entry.key, trace);
    }
  });
  return [...traces.values()].map(({ entry, from, to, ...t }) => ({
    key: entry.key,
    kind: kindOf(from, to),
    entityCode: entry.entityCode,
    linkCode: entry.linkCode,
    field: entry.field,
    money: entry.money,
    from,
    to,
    fromLabel: t.fromLabel,
    toLabel: t.toLabel,
    outsideEdit: t.outsideEdit,
    edits: t.edits,
  }));
}
