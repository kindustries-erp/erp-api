import {
  GOODS_USED_MESSAGE,
  findReverseBlockedReason,
  toStockLines,
} from './garage-receipt-process.helper';

const line = (over: Record<string, unknown>) =>
  ({
    lineNo: 1,
    itemCode: 'PT-1',
    itemName: 'Lọc dầu',
    unit: 'Cái',
    qtyReceived: '2',
    unitCost: '10',
    ...over,
  }) as never;

describe('toStockLines', () => {
  it('dòng không hóa đơn vào ngăn 0, dòng có hóa đơn (hoặc chưa khai) vào ngăn 1', () => {
    const flags = toStockLines([
      line({ hasInvoice: false }),
      line({ hasInvoice: true }),
      line({}),
    ]).map((l) => l.invoiceFlag);
    expect(flags).toEqual([0, 1, 1]);
  });
});

describe('findReverseBlockedReason', () => {
  const run = async (count: number) => {
    const conditions: string[] = [];
    const qb: Record<string, jest.Mock> = {};
    for (const m of ['select', 'where', 'andWhere']) {
      qb[m] = jest.fn((sql: string) => {
        conditions.push(sql);
        return qb;
      });
    }
    qb.getRawOne = jest.fn().mockResolvedValue({ at: new Date() });
    qb.getCount = jest.fn().mockResolvedValue(count);
    const manager = {
      getRepository: () => ({ createQueryBuilder: () => qb }),
    };
    const reason = await findReverseBlockedReason(
      manager as never,
      { id: 'r1', branchId: 'b1' } as never,
      [line({ hasInvoice: false })],
    );
    return { reason, sql: conditions.join(' ') };
  };

  it('chỉ tính phiếu xuất còn hiệu lực: tổng nhập xuất của chứng từ khác 0', async () => {
    const { reason, sql } = await run(0);
    expect(reason).toBeNull();
    expect(sql).toMatch(/SUM\(d\.qty_in - d\.qty_out\)[\s\S]*<> 0/);
    expect(sql).toContain('d.invoice_flag = t.invoice_flag');
  });

  it('còn phiếu xuất hiệu lực thì chặn', async () => {
    expect((await run(1)).reason).toBe(GOODS_USED_MESSAGE);
  });
});
