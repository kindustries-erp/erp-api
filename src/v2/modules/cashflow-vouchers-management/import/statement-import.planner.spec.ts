import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import type { ParsedStatementRow } from './statement.types';
import { changesOf, planImport } from './statement-import.planner';

const at = new Date('2026-12-01T03:00:00Z');

const row = (o: Partial<ParsedStatementRow> = {}): ParsedStatementRow => ({
  transactedAt: at,
  efdDate: null,
  referenceNumber: 'FT1',
  debitAmount: 0,
  creditAmount: 100,
  balance: null,
  seqNo: null,
  stt: null,
  description: 'A',
  correspondentName: null,
  correspondentAccount: null,
  correspondentBank: null,
  ...o,
});

const db = (o: Record<string, unknown> = {}) =>
  ({
    id: 'db1',
    source: 'IMPORT',
    voucherCode: 'BNK-1',
    transactedAt: at,
    efdDate: null,
    referenceNumber: 'FT1',
    debitAmount: '0.0000',
    creditAmount: '100.0000',
    balance: null,
    description: 'A',
    dedupeKey: 'REF_FT1',
    ...o,
  }) as unknown as CashflowVoucherManagement;

const brief = (plan: ReturnType<typeof planImport>) =>
  plan.map((p) => [p.status, p.key, p.existing?.id]);

describe('planImport: giao dịch trùng', () => {
  it('import lại đúng file cũ: trùng hết', () => {
    expect(brief(planImport([[row()]], [db()]))).toEqual([
      ['DUPLICATE', 'REF_FT1', 'db1'],
    ]);
  });

  it('hai file chồng ngày trong cùng lần: dòng chung chỉ tính một lần', () => {
    const plan = planImport(
      [[row()], [row(), row({ referenceNumber: 'FT2' })]],
      [],
    );
    expect(plan.map((p) => p.status)).toEqual(['NEW', 'DUPLICATE', 'NEW']);
  });

  it('số phiếu dùng lại ở ngày xa nhau là giao dịch khác, không ghi đè và không bỏ', () => {
    const reused = row({
      referenceNumber: 'PC01',
      transactedAt: new Date('2027-01-06T03:00:00Z'),
      creditAmount: 200,
    });
    const old = db({ referenceNumber: 'PC01', dedupeKey: 'REF_PC01' });
    expect(brief(planImport([[reused]], [old]))).toEqual([
      ['NEW', 'REF_PC01#1', undefined],
    ]);
    const earlier = { ...reused, transactedAt: at };
    expect(planImport([[earlier], [reused]], []).map((p) => p.status)).toEqual([
      'NEW',
      'NEW',
    ]);
  });

  it('diễn giải dài, lặp lại, không có số tham chiếu: khóa vẫn khác nhau và không vượt 512 ký tự', () => {
    const long = row({ referenceNumber: null, description: 'x'.repeat(600) });
    const keys = planImport([[long, long, long]], []).map((p) => p.key);
    expect(new Set(keys).size).toBe(3);
    expect(Math.max(...keys.map((k) => k.length))).toBe(512);
  });

  it('dòng lặp trong một file là giao dịch khác nhau; giữa các file lấy số lần lặp lớn nhất', () => {
    const same = row({ referenceNumber: null });
    const plan = planImport(
      [
        [same, same],
        [same, same, same],
      ],
      [],
    );
    expect(plan.map((p) => p.status)).toEqual([
      'NEW',
      'NEW',
      'DUPLICATE',
      'DUPLICATE',
      'NEW',
    ]);
    const fresh = plan.filter((p) => p.status === 'NEW').map((p) => p.key);
    expect(new Set(fresh).size).toBe(3);
  });

  it('tiền gốc và phí chung số tham chiếu: file chỉ có dòng phí không ghi đè dòng gốc', () => {
    const origin = db({ debitAmount: '5000', creditAmount: '0' });
    const fee = db({
      id: 'fee',
      debitAmount: '11',
      creditAmount: '0',
      dedupeKey: 'REF_FT1#1',
    });
    const feeRow = row({ debitAmount: 11, creditAmount: 0 });
    const originRow = row({ debitAmount: 5000, creditAmount: 0 });
    expect(brief(planImport([[feeRow]], [origin, fee]))).toEqual([
      ['DUPLICATE', 'REF_FT1#1', 'fee'],
    ]);
    // Đổi thứ tự trong file vẫn khớp đúng dòng.
    expect(brief(planImport([[feeRow, originRow]], [origin, fee]))).toEqual([
      ['DUPLICATE', 'REF_FT1#1', 'fee'],
      ['DUPLICATE', 'REF_FT1', 'db1'],
    ]);
    // Dòng gốc khác chiều với dòng phí mới: ghi dòng mới, khóa chưa dùng.
    expect(brief(planImport([[feeRow]], [db()]))).toEqual([
      ['NEW', 'REF_FT1#1', undefined],
    ]);
  });

  it('cùng số tham chiếu, cùng chiều, mỗi bên một dòng: cập nhật, không sửa bản gốc khi lập kế hoạch', () => {
    const existing = db();
    const [p] = planImport([[row({ creditAmount: 120 })]], [existing]);
    expect(p.status).toBe('UPDATE');
    expect(existing.creditAmount).toBe('100.0000');
    expect(changesOf(p)).toEqual([
      { field: 'creditAmount', from: '100.0000', to: '120.00' },
    ]);
  });

  it('hai dòng mới cùng số tham chiếu, khác số tiền với dòng cũ: không đoán, ghi mới', () => {
    const plan = planImport(
      [[row({ creditAmount: 1 }), row({ creditAmount: 2 })]],
      [db()],
    );
    expect(plan.map((p) => [p.status, p.key])).toEqual([
      ['NEW', 'REF_FT1#1'],
      ['NEW', 'REF_FT1#2'],
    ]);
  });
});

describe('planImport: nghi trùng', () => {
  const manual = db({
    id: 'tay',
    source: 'MANUAL',
    referenceNumber: null,
    dedupeKey: null,
    description: 'thu tiền',
    transactedAt: new Date('2026-12-01T09:00:00Z'),
  });

  it('nhập tay rồi import file cùng ngày, cùng số tiền', () => {
    const [p] = planImport([[row()]], [manual]);
    expect(p.status).toBe('SUSPECT');
    expect(p.suspectOf?.id).toBe('tay');
  });

  it('mỗi dòng đã có chỉ làm nghi một dòng trong file', () => {
    const plan = planImport(
      [[row(), row({ referenceNumber: 'FT2' })]],
      [manual],
    );
    expect(plan.map((p) => p.status)).toEqual(['SUSPECT', 'NEW']);
  });

  it('template không có số tham chiếu so với dòng đã import', () => {
    const [p] = planImport(
      [[row({ referenceNumber: null, description: 'khác' })]],
      [db()],
    );
    expect(p.status).toBe('SUSPECT');
  });

  it.each([
    ['khác số tiền', { creditAmount: 101 }],
    ['khác chiều', { creditAmount: 0, debitAmount: 100 }],
    ['khác ngày VN', { transactedAt: new Date('2026-12-01T18:00:00Z') }],
  ])('%s thì là dòng mới', (_n, o) => {
    expect(planImport([[row(o)]], [manual])[0].status).toBe('NEW');
  });

  it('hai số tham chiếu khác nhau là hai giao dịch', () => {
    const [p] = planImport([[row({ referenceNumber: 'FT2' })]], [db()]);
    expect(p.status).toBe('NEW');
  });

  it('template thiếu số tham chiếu chọn cùng lần với file gốc', () => {
    const plan = planImport(
      [[row()], [row({ referenceNumber: null, description: 'khác' })]],
      [],
    );
    expect(plan.map((p) => p.status)).toEqual(['NEW', 'SUSPECT']);
  });
});
