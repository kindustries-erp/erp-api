import type { DocumentUse } from '../../src/v2/modules/debt-diagnosis-garage/helpers/reconciliation-document.rules';
import type { PageRow, RowGrade } from './build';
import { mask } from './match';
import type { Work, WorkItem } from './work';

type Row = Record<string, any>;

/** Nhãn lọc theo kết luận: chữ hiện và mã gắn vào dòng. */
export const VERDICTS: [string, string][] = [
  ['KL_OK', 'Khớp'],
  ['KL_DUE', 'Còn phải thu'],
  ['KL_PAY', 'Còn phải trả'],
  ['KL_IN_OVER', 'Thu dư'],
  ['KL_OUT_OVER', 'Chi dư'],
  ['KL_BANK', 'Thiếu sao kê'],
  ['KL_BILL', 'Thiếu hóa đơn'],
  ['KL_NONE', 'Chưa có công nợ'],
];
const VERDICT_TAG = new Map(VERDICTS.map(([tag, text]) => [text, tag]));
export const CATEGORIES: [string, string][] = [
  ['HM_CUSTOMER', 'Thu khách hàng'],
  ['HM_INSURER', 'Thu bảo hiểm'],
  ['HM_SUPPLIER', 'Chi nhà cung cấp'],
  ['HM_COMMISSION', 'Chi hoa hồng'],
];

export const verdictTags = (x: WorkItem) =>
  x.verdicts.map((v) => VERDICT_TAG.get(v) ?? 'KL_NONE');
export const itemTags = (x: WorkItem) => [
  `HM_${x.category}`,
  ...verdictTags(x),
];

const USE_GRADE: Record<DocumentUse, RowGrade> = {
  FREE: 'FREE',
  PART: 'PART',
  USED: 'USED',
  EXCEED: 'EXCEED',
  NONE: 'INFO',
};
const STATUS: Record<string, string> = {
  PAID: 'Đã thu chi',
  EXPECTED: 'Dự kiến',
  PENDING: 'Chờ duyệt',
};
/** Số chỉ hiện ở hàng đầu của khoản; bằng 0 thì để trống cho dễ đọc. */
const some = (n: number) => n || null;

/** Các bảng của trang chi tiết: Đối soát theo khoản và bốn loại chứng từ trong kỳ. */
export function buildWorkPageRows({ items, documents }: Work, cases: Row[]) {
  const byId = new Map(cases.map((c) => [c.id, c]));
  const itemRows: PageRow[] = items.map((x, i) => {
    const c = byId.get(x.caseId)!;
    const tags = verdictTags(x);
    return {
      key: `item:${i}`,
      caseCode: c.code,
      grade: tags.includes('KL_OK')
        ? 'OK'
        : tags.includes('KL_NONE')
          ? 'INFO'
          : 'REVIEW',
      direction: x.receivable ? 'RECEIVABLE' : 'PAYABLE',
      tags: itemTags(x),
      cells: [
        c.code,
        c.plate,
        x.label,
        x.party,
        x.first ? x.verdicts.join('\n') : '',
        x.issuesInvoice ? 'Có' : 'Không',
        x.first ? x.amount : null,
        x.voucher?.code ?? '',
        x.voucher?.date ?? '',
        x.voucher?.method ?? '',
        x.voucher ? x.cash : null,
        x.statement?.code ?? '',
        some(x.statementAmount),
        x.invoice?.code ?? '',
        some(x.invoiceAmount),
        x.first ? x.paid : null,
        x.first ? x.left : null,
        x.first ? some(x.noStatement) : null,
        x.first ? some(x.noInvoice) : null,
        x.note,
      ],
    };
  });

  const doc = (
    d: { id: string; cases: string[]; use: DocumentUse },
    kind: string,
    cells: PageRow['cells'],
    direction?: PageRow['direction'],
  ): PageRow => ({
    key: `${kind}:${d.id}`,
    caseCode: d.cases.join(' '),
    grade: USE_GRADE[d.use],
    direction,
    cells: [d.cases.join('\n'), ...cells],
  });
  const cashRows = documents.vouchers.map((v) =>
    doc(
      v,
      'cash',
      [
        v.code,
        v.date,
        v.type === 'RECEIPT' ? 'Thu' : 'Chi',
        v.party,
        v.text,
        v.method,
        STATUS[v.status] ?? v.status,
        v.amount,
        some(v.used),
        v.status === 'PAID' ? v.left : null,
        v.statementCode ?? '',
      ],
      v.type === 'RECEIPT' ? 'RECEIVABLE' : 'PAYABLE',
    ),
  );
  const bills = (direction: 'IN' | 'OUT') =>
    documents.invoices
      .filter((i) => i.direction === direction)
      .map((i) =>
        doc(i, 'bill', [
          i.code,
          i.date,
          i.party,
          i.preTax,
          i.vat,
          i.total,
          some(i.adjustment),
          i.state,
          some(i.used),
          i.left,
          i.docs.join('\n'),
        ]),
      );
  const bankRows = documents.statements.map((s) =>
    doc(
      s,
      'bank',
      [
        s.code,
        s.date,
        s.source === 'CASH' ? 'Sổ quỹ' : 'Ngân hàng',
        mask(s.party),
        s.content,
        some(s.inflow),
        some(s.outflow),
        s.internal ? 'Chuyển nội bộ' : '',
        some(s.used),
        s.left,
        s.docs.join('\n'),
      ],
      s.inflow ? 'RECEIVABLE' : 'PAYABLE',
    ),
  );
  return {
    itemRows,
    cashRows,
    outRows: bills('OUT'),
    inRows: bills('IN'),
    bankRows,
  };
}
