import type { CashflowVoucherManagement } from '../entities/cashflow-voucher-management.entity';
import type { ParsedStatementRow } from '../import/statement.types';
import {
  amountsOf,
  applyStatementChanges,
  statementKey,
  statementWindow,
  vnDateOf,
} from './statement-import.helper';

const parsed = (o: Partial<ParsedStatementRow> = {}): ParsedStatementRow => ({
  transactedAt: new Date('2026-12-01T03:00:00Z'),
  efdDate: null,
  referenceNumber: null,
  debitAmount: 0,
  creditAmount: 500000,
  balance: 1000000,
  seqNo: null,
  stt: 1,
  description: 'KH CK',
  correspondentName: null,
  correspondentAccount: null,
  correspondentBank: null,
  ...o,
});

describe('statementKey', () => {
  it('ưu tiên số tham chiếu', () => {
    expect(statementKey(parsed({ referenceNumber: 'FT1' }))).toBe('REF_FT1');
  });

  it('không có tham chiếu: thời điểm + số tiền + diễn giải, khớp giữa file và DB', () => {
    const fromFile = statementKey(parsed({ description: ' KH CK ' }));
    const fromDb = statementKey({
      transactedAt: new Date('2026-12-01T03:00:00Z'),
      debitAmount: '0.0000',
      creditAmount: '500000.0000',
      description: 'KH CK',
    });
    expect(fromFile).toBe(fromDb);
  });
});

describe('statementWindow', () => {
  it('mở rộng ±2 ngày', () => {
    const w = statementWindow([
      parsed(),
      parsed({ transactedAt: new Date('2026-12-05T03:00:00Z') }),
    ]);
    expect(w.from.toISOString()).toBe('2026-11-29T03:00:00.000Z');
    expect(w.to.toISOString()).toBe('2026-12-07T03:00:00.000Z');
  });
});

describe('amountsOf', () => {
  it('tiền vào là phiếu thu, tiền ra là phiếu chi', () => {
    expect(amountsOf(parsed())).toEqual({
      voucherType: 'RECEIPT',
      amount: '500000.00',
    });
    expect(amountsOf(parsed({ creditAmount: 0, debitAmount: 20.5 }))).toEqual({
      voucherType: 'PAYMENT',
      amount: '20.50',
    });
  });
});

describe('applyStatementChanges', () => {
  const existing = () =>
    ({
      transactedAt: new Date('2026-12-01T03:00:00Z'),
      efdDate: null,
      debitAmount: '0.0000',
      creditAmount: '500000.0000',
      balance: '1000000.0000',
      description: 'KH CK',
      stt: 1,
      note: 'ghi chú tay',
      voucherType: 'RECEIPT',
      amount: '500000.00',
      transDate: '2026-12-01',
    }) as unknown as CashflowVoucherManagement;

  it('không đổi thì trả false', () => {
    expect(applyStatementChanges(existing(), parsed(), vnDateOf)).toBe(false);
  });

  it('đổi số tiền/thời điểm thì cập nhật cả loại phiếu, số tiền, ngày VN; giữ ghi chú tay', () => {
    const row = existing();
    const changed = applyStatementChanges(
      row,
      parsed({
        creditAmount: 0,
        debitAmount: 300000,
        transactedAt: new Date('2026-12-01T18:00:00Z'),
      }),
      vnDateOf,
    );
    expect(changed).toBe(true);
    expect(row).toMatchObject({
      debitAmount: '300000.00',
      creditAmount: '0.00',
      voucherType: 'PAYMENT',
      amount: '300000.00',
      transDate: '2026-12-02',
      note: 'ghi chú tay',
    });
  });

  it('trường rỗng trong file không xóa dữ liệu đã có', () => {
    const row = existing();
    row.correspondentName = 'CTY A';
    applyStatementChanges(row, parsed({ correspondentName: null }), vnDateOf);
    expect(row.correspondentName).toBe('CTY A');
  });

  it('file chỉ có ngày, thiếu số dư và ngày hiệu lực: giữ giờ, số dư, ngày hiệu lực đang lưu', () => {
    const row = existing();
    row.efdDate = new Date('2026-12-01T03:00:00Z');
    const changed = applyStatementChanges(
      row,
      parsed({ transactedAt: new Date('2026-11-30T17:00:00Z'), balance: null }),
      vnDateOf,
    );
    expect(changed).toBe(false);
    expect(row.transactedAt).toEqual(new Date('2026-12-01T03:00:00Z'));
    expect(row.balance).toBe('1000000.0000');
    expect(row.efdDate).toEqual(new Date('2026-12-01T03:00:00Z'));
  });
});
