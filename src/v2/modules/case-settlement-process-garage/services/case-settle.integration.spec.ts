import { CALLER, settlementSetup } from '../testing/case-settlement.testing';

const fromStatement = {
  debtId: 'K',
  payment: { kind: 'STATEMENT' as const, statementId: 'L1', amount: 3_500 },
  invoices: [{ invoiceId: 'I1', amount: 3_500 }],
};

describe('CaseSettleService (flow con giả, quy tắc và khung lệnh thật)', () => {
  it('thu từ sao kê kèm hóa đơn: một lệnh ghi đủ phiếu, sao kê, hóa đơn, cấn trừ', async () => {
    const t = settlementSetup();
    const { data } = await t.settle.settle(CALLER, fromStatement, t.meta());
    expect(t.log).toEqual([
      'khóa dãy số',
      'khóa phiếu DV',
      'khóa dòng L1',
      'ghi phiếu',
      'gắn sao kê',
      'cấn hóa đơn',
      'cấn sao kê với hóa đơn',
    ]);
    expect(t.db().vouchers).toMatchObject([
      { lineId: 'L1', parts: { K: 3_500 } },
    ]);
    expect(t.db().netted).toMatchObject([
      { source: 'L1', target: 'I1', amount: 3_500 },
    ]);
    expect(data).toMatchObject({
      outstandingBefore: 3_500,
      outstandingAfter: 0,
    });
    expect(data.effects.map((e) => e.type)).toEqual([
      'VOUCHER_CREATED',
      'INVOICE_ALLOCATED',
      'STATEMENT_NETTED',
    ]);
    expect(t.mocks.events.publish).toHaveBeenCalledTimes(1);
  });

  it.each(['voucher', 'link', 'invoice', 'net'] as const)(
    'lỗi ở bước %s: không còn gì được ghi, không phát sự kiện',
    async (failAt) => {
      const t = settlementSetup({ failAt });
      await expect(
        t.settle.settle(CALLER, fromStatement, t.meta()),
      ).rejects.toThrow(`lỗi ${failAt}`);
      expect(t.db()).toEqual({ vouchers: [], invoiced: [], netted: [] });
      expect(t.mocks.events.publish).not.toHaveBeenCalled();
    },
  );

  it('bấm Lưu hai lần cùng khóa: chỉ một phiếu', async () => {
    const t = settlementSetup();
    const meta = t.meta();
    await t.settle.settle(CALLER, fromStatement, meta);
    const again = await t.settle.settle(CALLER, fromStatement, meta);
    expect(again.replayed).toBe(true);
    expect(t.db().vouchers).toHaveLength(1);
  });

  it('chạy thử khớp kết quả lưu, và không ghi gì', async () => {
    const t = settlementSetup();
    const preview = await t.settle.settle(
      CALLER,
      fromStatement,
      t.meta({ dryRun: true }),
    );
    expect(t.db().vouchers).toEqual([]);
    const saved = await t.settle.settle(CALLER, fromStatement, t.meta());
    const plain = (effects: object[]) =>
      effects.map((e) => ({ ...e, voucherCode: null }));
    expect(plain(preview.data.effects)).toEqual(plain(saved.data.effects));
    expect(preview.data.outstandingAfter).toBe(saved.data.outstandingAfter);
  });

  it('bổ sung sao kê cho phiếu đã có: nợ không đổi, không sinh phiếu, tự cấn hóa đơn của khoản', async () => {
    const t = settlementSetup({
      vouchers: [
        { id: 'v0', code: 'PT-0', lineId: null, parts: { B: 10_000 } },
      ],
      invoiced: [{ id: 'a0', source: 'I2', target: 'B', amount: 10_000 }],
    });
    const { data } = await t.settle.settle(
      CALLER,
      {
        debtId: 'B',
        payment: { kind: 'VOUCHER', voucherId: 'v0', statementId: 'L2' },
      },
      t.meta(),
    );
    expect(t.db().vouchers).toHaveLength(1);
    expect(data).toMatchObject({ outstandingBefore: 0, outstandingAfter: 0 });
    expect(t.db().netted).toMatchObject([
      { source: 'L2', target: 'I2', amount: 10_000 },
    ]);
  });

  it('thu trước, hóa đơn sau: thêm hóa đơn thì sao kê tự cấn theo', async () => {
    const t = settlementSetup({
      vouchers: [{ id: 'v0', code: 'PT-0', lineId: 'L1', parts: { K: 3_500 } }],
    });
    await t.settle.settle(
      CALLER,
      { debtId: 'K', invoices: [{ invoiceId: 'I1', amount: 3_500 }] },
      t.meta(),
    );
    expect(t.db().netted).toMatchObject([{ source: 'L1', target: 'I1' }]);
    expect(t.mocks.vouchers.recordVoucherWithin).not.toHaveBeenCalled();
  });

  it('tiền mặt: không gắn sao kê, không cấn sao kê', async () => {
    const t = settlementSetup();
    await t.settle.settle(
      CALLER,
      {
        ...fromStatement,
        payment: { kind: 'CASH', amount: 3_500, transDate: '2026-07-02' },
      },
      t.meta(),
    );
    expect(t.mocks.statements.linkWithin).not.toHaveBeenCalled();
    expect(t.db().netted).toEqual([]);
    expect(t.mocks.vouchers.recordVoucherWithin.mock.calls[0][3]).toMatchObject(
      { paymentMethod: 'Tiền mặt', transDate: '2026-07-02' },
    );
  });

  it('vượt số còn nợ và dòng chuyển vốn nội bộ bị chặn, chạy thử trả lỗi trong issues', async () => {
    const t = settlementSetup();
    const over = {
      ...fromStatement,
      payment: { ...fromStatement.payment, amount: 3_501 },
    };
    await expect(t.settle.settle(CALLER, over, t.meta())).rejects.toThrow(
      'chỉ còn nợ',
    );
    const preview = await t.settle.settle(
      CALLER,
      over,
      t.meta({ dryRun: true }),
    );
    expect(preview.issues.map((i) => i.code)).toEqual(['PAYMENT_BLOCKED']);
    const internal = settlementSetup({ internalLine: true });
    await expect(
      internal.settle.settle(CALLER, fromStatement, internal.meta()),
    ).rejects.toThrow('nội bộ');
    expect(internal.db().vouchers).toEqual([]);
  });

  it('thiếu quyền cấn sao kê: vẫn lưu các bước khác, kèm cảnh báo', async () => {
    const t = settlementSetup({ canNet: false });
    const out = await t.settle.settle(CALLER, fromStatement, t.meta());
    expect(out.issues).toMatchObject([
      { code: 'NETTING_SKIPPED', severity: 'warning' },
    ]);
    expect(t.db().vouchers).toHaveLength(1);
    expect(t.db().netted).toEqual([]);
  });

  it('chỉ cấn phần còn thiếu: không cần chọn tiền hay hóa đơn', async () => {
    const t = settlementSetup({
      vouchers: [{ id: 'v0', code: 'PT-0', lineId: 'L1', parts: { K: 3_500 } }],
      invoiced: [{ id: 'a0', source: 'I1', target: 'K', amount: 3_500 }],
    });
    const { data } = await t.settle.settle(
      CALLER,
      { debtId: 'K', netting: true },
      t.meta(),
    );
    expect(data.effects).toEqual([
      {
        type: 'STATEMENT_NETTED',
        statementCode: 'L1',
        invoiceCode: 'I1',
        amount: 3_500,
      },
    ]);
    expect(t.db().netted).toMatchObject([
      { source: 'L1', target: 'I1', amount: 3_500 },
    ]);
  });

  it('không chọn gì, hoặc phiếu không trả cho khoản: bị chặn', async () => {
    const t = settlementSetup({
      vouchers: [{ id: 'v0', code: 'PT-0', lineId: null, parts: { B: 1 } }],
    });
    await expect(
      t.settle.settle(CALLER, { debtId: 'K' }, t.meta()),
    ).rejects.toThrow('Chọn tiền hoặc hóa đơn');
    await expect(
      t.settle.settle(
        CALLER,
        {
          debtId: 'K',
          payment: { kind: 'VOUCHER', voucherId: 'v0', statementId: 'L1' },
        },
        t.meta(),
      ),
    ).rejects.toThrow('không trả cho khoản này');
  });
});
