import {
  WORK_CASE_CANCELLED,
  WORK_CASE_DONE,
  WORK_COLUMNS,
  WORK_FIRST_ROW,
  WORK_HEADER_ROW,
  WORK_SHEETS,
  WORK_SPLIT_BY,
  workColumnLetter,
  type WorkSheetKey,
} from './reconciliation-garage-work-columns';
import {
  WORK_BANK_METHOD,
  WORK_NO_DEBT,
} from './reconciliation-garage-work-calc.helper';
import {
  WORK_CATEGORY_LABELS,
  WORK_DEAD_INVOICE_STATES,
  WORK_STOCK_LABELS,
  type WorkCategory,
} from './reconciliation-garage-work.types';

/** Lớn hơn mọi số tiền: hàng không giới hạn phần chứng từ. */
const NO_LIMIT = '999999999999999';
const LABEL = WORK_CATEGORY_LABELS;

/** Số dòng dữ liệu từng sheet; công thức chỉ quét đúng vùng này. */
export type WorkRowCounts = Record<WorkSheetKey, number>;
export type WorkFormulas = Record<string, string>;

export interface WorkChecks {
  /** Được xem sao kê ngân hàng: mới báo Thiếu sao kê. */
  statement: boolean;
  /** Được xem hóa đơn: mới báo Thiếu hóa đơn. */
  invoice: boolean;
}

/** Công thức của các sheet đối soát. Chỉ dùng hàm có từ Excel 2007, không XLOOKUP, TEXTJOIN. */
export function createWorkFormulas(counts: WorkRowCounts, checks: WorkChecks) {
  const range = (sheet: WorkSheetKey, key: string, own = false) => {
    const c = workColumnLetter(sheet, key);
    const last = WORK_FIRST_ROW + Math.max(1, counts[sheet]) - 1;
    const prefix = own ? '' : `'${WORK_SHEETS[sheet]}'!`;
    return `${prefix}$${c}$${WORK_FIRST_ROW}:$${c}$${last}`;
  };
  const at = (sheet: WorkSheetKey, row: number) => (key: string) =>
    `${workColumnLetter(sheet, key)}${row}`;
  const lookup = (
    sheet: WorkSheetKey,
    value: string,
    key: string,
    ref: string,
  ) => `INDEX(${range(sheet, value)},MATCH(${ref},${range(sheet, key)},0))`;

  function work(row: number): WorkFormulas {
    const q = at('work', row);
    const own = (key: string) => range('work', key, true);
    const all = (key: string) =>
      `SUMIFS(${own(key)},${own('caseCode')},${q('caseCode')},${own('category')},${q('category')},${own('party')},${q('party')})`;
    // Từ hàng tiêu đề tới `to`: vùng luôn có ít nhất một ô, kể cả ở hàng dữ liệu đầu.
    const above = (key: string, to: number) => {
      const c = workColumnLetter('work', key);
      return `$${c}$${WORK_HEADER_ROW}:$${c}${to}`;
    };
    const same = (to: number) =>
      ['caseCode', 'category', 'party']
        .map((k) => `${above(k, to)},${q(k)}`)
        .join(',');
    const first = (value: string) =>
      `IF(${q('caseCode')}="","",IF(COUNTIFS(${same(row)})>1,"",${value}))`;
    const info = (key: string, missing: string) =>
      `IF(${q('caseCode')}="","",IFERROR(${lookup('info', key, 'caseCode', q('caseCode'))},"${missing}"))`;
    const limit = (key: string) => `IF(${q(key)}="",${NO_LIMIT},${q(key)})`;
    const isIn = `LEFT(${q('category')},3)="Thu"`;
    const invoiceCounted = `IFERROR(${lookup('out', 'counted', 'code', q('invoiceCode'))},IFERROR(${lookup('in', 'counted', 'code', q('invoiceCode'))},0))`;
    const noNeed = [
      `${q('issues')}<>"Có"`,
      `${q('category')}="${LABEL.COMMISSION}"`,
      ...WORK_STOCK_LABELS.map((label) => `${q('party')}="${label}"`),
    ].join(',');
    const missing = `${q('left')}>1`;
    const statements = all('noStatement');
    return {
      stt: `IF(${q('caseCode')}="","",ROW()-${WORK_HEADER_ROW})`,
      plate: info('plate', 'Sai mã phiếu'),
      issues: info('issues', ''),
      cash: `IF(${q('voucherCode')}="",MAX(0,${q('newAmount')}),IFERROR(MIN(${lookup('cash', 'counted', 'code', q('voucherCode'))},${limit('voucherShare')}),0))`,
      method: `IF(${q('voucherCode')}="",IF(${q('newMethod')}="","",${q('newMethod')}),IFERROR(${lookup('cash', 'method', 'code', q('voucherCode'))}&"","Sai mã"))`,
      statement: `IF(${q('statementCode')}="",0,MIN(${q('cash')},IFERROR(${lookup('bank', 'counted', 'code', q('statementCode'))},0)))`,
      invoice: `IF(${q('invoiceCode')}="",0,MAX(0,MIN(${all('amount')}-SUMIFS(${above('invoice', row - 1)},${same(row - 1)}),${invoiceCounted},${limit('invoiceShare')})))`,
      paid: first(all('cash')),
      left: first(`${all('amount')}-${q('paid')}`),
      noStatement: checks.statement
        ? `IF(AND(${q('issues')}="Có",${q('method')}="${WORK_BANK_METHOD}"),${q('cash')}-${q('statement')},0)`
        : '0',
      noInvoice: first(
        checks.invoice
          ? `IF(OR(${noNeed}),0,${all('amount')}-${all('invoice')})`
          : '0',
      ),
      verdict: first(
        `IF(OR(${q('category')}="",${q('party')}=""),"Điền hạng mục và đối tượng. ",` +
          `IF(AND(${all('amount')}=0,${q('paid')}=0),"${WORK_NO_DEBT}",` +
          `IF(AND(ABS(${q('left')})<=1,${statements}<=1,${q('noInvoice')}<=1),"Khớp",` +
          `IF(${missing},IF(${isIn},"Còn phải thu. ","Còn phải trả. "),"")` +
          `&IF(${q('left')}<-1,IF(${isIn},"Thu dư. ","Chi dư. "),"")` +
          `&IF(${statements}>1,"Thiếu sao kê. ","")` +
          `&IF(${q('noInvoice')}>1,"Thiếu hóa đơn. ",""))))`,
      ),
      upload: `IF(${q('newAmount')}="","",IF(${q('voucherCode')}<>"","Đã có mã, bỏ qua số mới",IF(OR(${q('newDate')}="",${q('newMethod')}=""),"Thiếu ngày hoặc phương thức",IF(${isIn},"Tạo phiếu thu","Tạo phiếu chi"))))`,
    };
  }

  function info(row: number): WorkFormulas {
    const q = at('info', row);
    const sum = (key: string, ...categories: WorkCategory[]) =>
      categories
        .map(
          (c) =>
            `SUMIFS(${range('work', key)},${range('work', 'caseCode')},${q('caseCode')},${range('work', 'category')},"${LABEL[c]}")`,
        )
        .join('+');
    const open = `COUNTIFS(${range('work', 'caseCode')},${q('caseCode')},${range('work', 'verdict')},"*. ")`;
    return {
      preTax: `${q('service')}+${q('parts')}+${q('discount')}`,
      vat: `ROUND(${q('preTax')}*${q('vatRate')},0)+${q('vatAdjust')}`,
      total: `${q('preTax')}+${q('vat')}`,
      receivableCustomer: sum('amount', 'CUSTOMER'),
      receivableInsurer: sum('amount', 'INSURER'),
      received: sum('cash', 'CUSTOMER', 'INSURER'),
      receivableLeft: sum('left', 'CUSTOMER', 'INSURER'),
      supplier: sum('amount', 'SUPPLIER'),
      commission: sum('amount', 'COMMISSION'),
      payable: `${q('supplier')}+${q('commission')}`,
      paid: sum('cash', 'SUPPLIER', 'COMMISSION'),
      payableLeft: sum('left', 'SUPPLIER', 'COMMISSION'),
      // Phiếu chưa hoàn thành hoặc đã hủy chưa có lợi nhuận.
      profit: `IF(${q('status')}="${WORK_CASE_DONE}",${q('preTax')}-${q('cost')},0)`,
      margin: `IF(${q('preTax')}=0,0,${q('profit')}/${q('preTax')})`,
      verdict: `IF(AND(${q('receivableCustomer')}=0,${q('receivableInsurer')}=0,${q('payable')}=0,${q('received')}=0,${q('paid')}=0),"${WORK_NO_DEBT}",IF(${open}=0,"Khớp","Còn "&${open}&" hạng mục chưa khớp"))`,
    };
  }

  function usage(
    sheet: 'cash' | 'out' | 'in' | 'bank',
    row: number,
  ): WorkFormulas {
    const q = at(sheet, row);
    const [amount, code] = {
      cash: ['cash', 'voucherCode'],
      bank: ['statement', 'statementCode'],
      out: ['invoice', 'invoiceCode'],
      in: ['invoice', 'invoiceCode'],
    }[sheet];
    const none =
      sheet === 'cash'
        ? `IF(${q('cases')}="","Chưa gắn phiếu","Chưa vào hạng mục")`
        : '"Chưa gắn"';
    return {
      used: `SUMIFS(${range('work', amount)},${range('work', code)},${q('code')})`,
      left: `${q('counted')}-${q('used')}`,
      usedBy: `IFERROR(INDEX(${range('work', 'caseCode')},MATCH(${q('code')},${range('work', code)},0)),${none})`,
    };
  }

  const cash = (row: number): WorkFormulas => {
    const q = at('cash', row);
    return {
      place: `IF(${q('method')}="${WORK_BANK_METHOD}","Sao kê ngân hàng","Ngoài sao kê")`,
      counted: `IF(${q('status')}="Đã thu chi",${q('amount')},0)`,
      ...usage('cash', row),
    };
  };

  const invoice = (sheet: 'out' | 'in', row: number): WorkFormulas => {
    const q = at(sheet, row);
    const dead = WORK_DEAD_INVOICE_STATES.map((s) => `${q('state')}="${s}"`);
    return {
      vat: `ROUND(${q('preTax')}*${q('vatRate')},0)+${q('vatAdjust')}`,
      total: `${q('preTax')}+${q('vat')}`,
      counted: `IF(OR(${dead.join(',')}),0,${q('total')}+${q('adjustment')})`,
      ...usage(sheet, row),
    };
  };

  const bank = (row: number): WorkFormulas => {
    const q = at('bank', row);
    return {
      counted: `IF(${q('state')}="Chuyển nội bộ",0,${q('inflow')}+${q('outflow')})`,
      ...usage('bank', row),
    };
  };

  /**
   * Hàng tổng của một cột; `part` là Thu hoặc Chi, `null` là tổng các dòng đang lọc. Thông tin phiếu không cộng
   * phiếu đã hủy.
   */
  const total = (sheet: WorkSheetKey, key: string, part: string | null) => {
    const by = WORK_SPLIT_BY[sheet];
    if (sheet === 'info') {
      return `SUMIFS(${range(sheet, key, true)},${range(sheet, 'status', true)},"<>${WORK_CASE_CANCELLED}")`;
    }
    return part && by
      ? `SUMIFS(${range(sheet, key, true)},${range(sheet, by, true)},"${part}*")`
      : `SUBTOTAL(109,${range(sheet, key, true)})`;
  };

  return { range, work, info, cash, invoice, bank, total };
}

export type WorkFormulaSet = ReturnType<typeof createWorkFormulas>;

/** Cột có công thức của từng sheet, để kiểm định nghĩa cột và công thức không lệch nhau. */
export const formulaColumns = (sheet: WorkSheetKey) =>
  WORK_COLUMNS[sheet]
    .filter((c) => c.tone === 'calc' || c.tone === 'total')
    .map((c) => c.key);
