import { CaseStatus } from '../entities/case-garage.enums';
import {
  CustomerDebtCase,
  summarizeCustomerDebt,
} from './case-customer-debt.helper';

const NOW = new Date('2026-11-29T05:00:00.000Z');
const daysAgo = (n: number) => new Date(NOW.getTime() - n * 86_400_000);

const row = (over: Partial<CustomerDebtCase> = {}): CustomerDebtCase => ({
  status: CaseStatus.COMPLETED,
  completedAt: daysAgo(0),
  totalAmountWithTax: '100.00',
  excludeFromDebt: false,
  excludeFromReports: false,
  receipts: 0,
  ...over,
});

describe('summarizeCustomerDebt', () => {
  it('còn nợ theo sổ từng bên: tiền dư của khách không trừ vào nợ bảo hiểm', () => {
    const ledger = {
      original: 100,
      settled: 70,
      overCollected: 10,
      customerOutstanding: 0,
      insurerOutstanding: 40,
      insurerOriginal: 0,
      insurerSettled: 0,
      insurerOverCollected: 0,
    };
    expect(
      summarizeCustomerDebt([row({ receipts: 70, ledger })], NOW),
    ).toMatchObject({ collected: 70, outstanding: 40 });
  });

  it('chia nhóm tuổi nợ đúng ranh giới 30/60/90 và lấy tuổi lớn nhất', () => {
    const out = summarizeCustomerDebt(
      [0, 30, 31, 60, 61, 90, 91].map((d, i) =>
        row({ completedAt: daysAgo(d), totalAmountWithTax: i + 1 }),
      ),
      NOW,
    );
    expect(out.aging).toEqual({
      days0To30: 3,
      days31To60: 7,
      days61To90: 11,
      daysOver90: 7,
      unknownAge: 0,
    });
    expect(out.outstanding).toBe(28);
    expect(out.maxAgeDays).toBe(91);
  });

  it('bỏ phiếu chưa hoàn thành, đã hủy, bị loại khỏi công nợ hoặc báo cáo', () => {
    const out = summarizeCustomerDebt(
      [
        row(),
        row({ status: CaseStatus.IN_PROGRESS }),
        row({ status: CaseStatus.CANCELLED }),
        row({ excludeFromDebt: true }),
        row({ excludeFromReports: true }),
      ],
      NOW,
    );
    expect(out.caseCount).toBe(1);
    expect(out.totalReceivable).toBe(100);
    expect(out.outstanding).toBe(100);
  });

  it('thu dư không bù cho phiếu khác và tỷ lệ thu hồi không vượt 100%', () => {
    const out = summarizeCustomerDebt(
      [row({ receipts: 250 }), row({ receipts: 40 })],
      NOW,
    );
    expect(out).toMatchObject({
      totalReceivable: 200,
      collected: 290,
      outstanding: 60,
      recoveryRate: 70,
    });
    expect(
      summarizeCustomerDebt([row({ receipts: 250 })], NOW).recoveryRate,
    ).toBe(100);
  });

  it('tỷ lệ làm tròn một chữ số; phiếu đã thu đủ không có tuổi nợ', () => {
    const out = summarizeCustomerDebt(
      [row({ totalAmountWithTax: 300, receipts: 200 })],
      NOW,
    );
    expect(out.recoveryRate).toBe(66.7);
    const paid = summarizeCustomerDebt(
      [row({ receipts: 100, completedAt: daysAgo(200) })],
      NOW,
    );
    expect(paid.maxAgeDays).toBeNull();
    expect(paid.aging.daysOver90).toBe(0);
  });

  it('thiếu ngày hoàn thành vào nhóm không rõ tuổi để các nhóm cộng lại bằng còn nợ', () => {
    const out = summarizeCustomerDebt([row({ completedAt: null })], NOW);
    expect(out.aging.unknownAge).toBe(100);
    expect(out.maxAgeDays).toBeNull();
  });

  it('không có phiếu tính nợ thì mọi số bằng 0, tỷ lệ để trống', () => {
    expect(summarizeCustomerDebt([], NOW)).toMatchObject({
      caseCount: 0,
      totalReceivable: 0,
      outstanding: 0,
      maxAgeDays: null,
      recoveryRate: null,
    });
  });
});
