import type { DataSource } from 'typeorm';
import { PayrollPaymentService } from './payroll-payment.service';

function setup(
  over: {
    amount?: number;
    matched?: number;
    matches?: object[];
    found?: boolean;
  } = {},
) {
  const saved: object[] = [];
  const voucher = {
    id: 'v',
    code: 'PC1',
    amount: over.amount ?? 30,
    matched: over.matched ?? 0,
    description: '',
  };
  const m = {
    query: (text: string) => {
      if (text.includes('FROM payroll_run_lines_finance'))
        return Promise.resolve(
          ['a', 'b'].map((id) => ({ lineId: id, fullName: id, net: 20 })),
        );
      if (text.includes('FROM payroll_payments_finance p'))
        return Promise.resolve(over.matches ?? []);
      if (text.includes('FOR UPDATE') || text.includes('pg_advisory'))
        return Promise.resolve([]);
      return Promise.resolve(over.found === false ? [] : [voucher]);
    },
    create: (_e: unknown, row: object) => row,
    save: (row: object) => {
      saved.push(row);
      return Promise.resolve(row);
    },
    delete: () => Promise.resolve({ affected: 0 }),
  };
  const service = new PayrollPaymentService({
    manager: m,
    transaction: (run: (x: unknown) => unknown) => run(m),
  } as unknown as DataSource);
  const match = (...items: [string, number][]) =>
    service.match(
      {
        month: '2027-01',
        branchId: 'dt',
        voucherId: 'v',
        items: items.map(([lineId, amount]) => ({ lineId, amount })),
      },
      'u',
    );
  return { service, saved, match };
}
const paid = (amount: number, voucherId = 'v0') => ({
  id: 'p1',
  lineId: 'a',
  voucherId,
  amount,
  voucherCode: 'PC0',
});

describe('PayrollPaymentService', () => {
  it('một lệnh chi trả nhiều người', async () => {
    const { match, saved } = setup();
    expect(await match(['a', 20], ['b', 10])).toEqual({ saved: 2 });
    expect(saved).toMatchObject([
      { lineId: 'a', amount: 20, branchId: 'dt', matchedBy: 'u' },
      { lineId: 'b', amount: 10 },
    ]);
  });

  it('không vượt tiền còn lại của phiếu chi, không vượt phần còn thiếu của người nhận', async () => {
    await expect(setup({ matched: 25 }).match(['a', 6])).rejects.toThrow(
      'chỉ còn 5',
    );
    await expect(
      setup({ matches: [paid(15)] }).match(['a', 6]),
    ).rejects.toThrow('chỉ còn thiếu 5');
  });

  it('khớp thêm cùng phiếu chi cho cùng người thì cộng vào khoản cũ', async () => {
    const { match, saved } = setup({ matched: 5, matches: [paid(5, 'v')] });
    await match(['a', 10]);
    expect(saved).toMatchObject([{ id: 'p1', amount: 15 }]);
  });

  it('từ chối phiếu chi chi nhánh khác, người ngoài bảng lương, chọn trùng', async () => {
    await expect(setup({ found: false }).match(['a', 1])).rejects.toThrow(
      'phiếu chi của chi nhánh',
    );
    await expect(setup().match(['x', 1])).rejects.toThrow('bảng lương này');
    expect(() => setup().match(['a', 1], ['a', 1])).toThrow('một lần');
    await expect(setup().service.unmatch('p')).rejects.toThrow(
      'Không tìm thấy',
    );
  });

  it('cộng đã trả và còn thiếu', async () => {
    const { service } = setup({ matches: [paid(15)] });
    const result = await service.list('2027-01', 'dt', false);
    expect(result.totals).toEqual({ net: 40, paid: 15, remaining: 25 });
  });
});
