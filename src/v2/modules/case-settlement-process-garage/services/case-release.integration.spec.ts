import {
  CALLER,
  type SettlementSeed,
  settlementSetup,
} from '../testing/case-settlement.testing';

/** Khoản K đã đủ phiếu, sao kê, hóa đơn, cấn trừ. */
const done = (): SettlementSeed => ({
  vouchers: [{ id: 'v0', code: 'PT-0', lineId: 'L1', parts: { K: 3_500 } }],
  invoiced: [{ id: 'a0', source: 'I1', target: 'K', amount: 3_500 }],
  netted: [{ id: 'n0', source: 'L1', target: 'I1', amount: 3_500 }],
});
/** L2 trả cho cả hai khoản, một dòng cấn chung vào I2. */
const shared = (): SettlementSeed => ({
  vouchers: [
    { id: 'v0', code: 'PT-0', lineId: 'L2', parts: { K: 3_500 } },
    { id: 'v1', code: 'PT-1', lineId: 'L2', parts: { B: 6_500 } },
  ],
  invoiced: [
    { id: 'a0', source: 'I2', target: 'K', amount: 3_500 },
    { id: 'a1', source: 'I2', target: 'B', amount: 6_500 },
  ],
  netted: [{ id: 'n0', source: 'L2', target: 'I2', amount: 10_000 }],
});

describe('CaseReleaseService', () => {
  it('gỡ sao kê: gỡ luôn phần cấn với hóa đơn, phiếu và công nợ giữ nguyên', async () => {
    const t = settlementSetup(done());
    const { data } = await t.release.release(
      CALLER,
      { debtId: 'K', voucherId: 'v0' },
      t.meta(),
    );
    expect(t.db().vouchers).toMatchObject([{ lineId: null }]);
    expect(t.db().vouchers[0].cancelled).toBeUndefined();
    expect(t.db().netted).toEqual([]);
    expect(t.db().invoiced).toHaveLength(1);
    expect(data).toMatchObject({ outstandingBefore: 0, outstandingAfter: 0 });
  });

  it('gỡ hóa đơn: phiếu và sao kê giữ nguyên', async () => {
    const t = settlementSetup(done());
    await t.release.release(
      CALLER,
      { debtId: 'K', allocationIds: ['a0'] },
      t.meta(),
    );
    expect(t.db().invoiced).toEqual([]);
    expect(t.db().netted).toEqual([]);
    expect(t.db().vouchers).toMatchObject([{ lineId: 'L1' }]);
    expect(t.log).toEqual([
      'khóa phiếu DV',
      'khóa dòng L1',
      'gỡ hóa đơn',
      'cấn sao kê với hóa đơn',
    ]);
  });

  it('hủy phiếu: nợ tăng lại, kể đủ phần bị ảnh hưởng', async () => {
    const t = settlementSetup(done());
    const input = { debtId: 'K', voucherId: 'v0', cancelVoucher: true };
    const preview = await t.release.release(
      CALLER,
      input,
      t.meta({ dryRun: true }),
    );
    expect(t.db()).toEqual(done());
    const { data } = await t.release.release(CALLER, input, t.meta());
    expect(data.effects.map((e) => e.type)).toEqual([
      'VOUCHER_CANCELLED',
      'STATEMENT_UNLINKED',
      'STATEMENT_UNNETTED',
    ]);
    expect(preview.data).toEqual(data);
    expect(data.outstandingAfter).toBe(3_500);
  });

  it('dòng cấn dùng chung: phần của khoản khác được ghi lại', async () => {
    const t = settlementSetup(shared());
    await t.release.release(CALLER, { debtId: 'K', voucherId: 'v0' }, t.meta());
    expect(t.db().netted).toMatchObject([
      { source: 'L2', target: 'I2', amount: 6_500 },
    ]);
    expect(t.db().vouchers[1].lineId).toBe('L2');
  });

  it.each(['link', 'cancel', 'net'] as const)(
    'lỗi ở bước %s: dữ liệu giữ nguyên',
    async (failAt) => {
      const t = settlementSetup({ ...done(), failAt });
      await expect(
        t.release.release(
          CALLER,
          { debtId: 'K', voucherId: 'v0', cancelVoucher: true },
          t.meta(),
        ),
      ).rejects.toThrow(`lỗi ${failAt}`);
      const { vouchers, invoiced, netted } = done();
      expect(t.db()).toEqual({ vouchers, invoiced, netted });
    },
  );

  it('gỡ được sao kê thì phần cấn đi theo, không đòi thêm quyền cấn', async () => {
    const t = settlementSetup({ ...done(), canNet: false });
    await t.release.release(CALLER, { debtId: 'K', voucherId: 'v0' }, t.meta());
    expect(t.db().vouchers[0].lineId).toBeNull();
    expect(t.db().netted).toEqual([]);
  });

  it('chứng từ không thuộc khoản, chưa gắn sao kê, hoặc không chọn gì: bị chặn', async () => {
    const t = settlementSetup({
      vouchers: [{ id: 'v0', code: 'PT-0', lineId: null, parts: { K: 1 } }],
      invoiced: [{ id: 'a1', source: 'I2', target: 'B', amount: 1 }],
    });
    const run = (dto: object) =>
      t.release.release(CALLER, { debtId: 'K', ...dto }, t.meta());
    await expect(run({})).rejects.toThrow('Chọn chứng từ');
    await expect(run({ allocationIds: ['a1'] })).rejects.toThrow(
      'Không tìm thấy',
    );
    await expect(run({ voucherId: 'v0' })).rejects.toThrow('chưa gắn sao kê');
    await expect(
      t.release.release(CALLER, { debtId: 'B', voucherId: 'v0' }, t.meta()),
    ).rejects.toThrow('không trả cho khoản này');
  });
});
