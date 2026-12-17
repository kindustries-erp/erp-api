import type { EntityManager } from 'typeorm';
import {
  CashflowPartnerGarageService,
  toPartnerUpsertParams,
} from './cashflow-partner-garage.service';

const voucher = (over: object = {}) => ({
  voucherType: 'PAYMENT' as const,
  partnerName: '  Nguyễn  Văn A ',
  payerType: 'KH',
  qrBankBin: '970436',
  qrBankCode: 'VCB',
  qrAccountNumber: '0123456789',
  qrAccountName: 'NGUYEN VAN A',
  ...over,
});

describe('toPartnerUpsertParams', () => {
  it('phiếu chi: ghi tên chuẩn hóa, khóa không dấu và tài khoản nhận', () => {
    expect(toPartnerUpsertParams(voucher())).toEqual([
      'Nguyễn Văn A',
      'nguyen van a',
      null,
      '970436',
      'VCB',
      '0123456789',
      'NGUYEN VAN A',
    ]);
  });

  it('phiếu thu: chỉ ghi tên và bên trả, bỏ tài khoản (là tài khoản công ty)', () => {
    expect(
      toPartnerUpsertParams(
        voucher({ voucherType: 'RECEIPT', payerType: 'BH' }),
      ),
    ).toEqual(['Nguyễn Văn A', 'nguyen van a', 'BH', null, null, '', null]);
  });

  it('phiếu chi không có tài khoản: chỉ ghi tên', () => {
    expect(
      toPartnerUpsertParams(voucher({ qrAccountNumber: null }))?.slice(3),
    ).toEqual([null, null, '', null]);
  });

  it('không có tên đối tượng: bỏ qua', () => {
    expect(toPartnerUpsertParams(voucher({ partnerName: '  ' }))).toBeNull();
    expect(toPartnerUpsertParams(voucher({ partnerName: null }))).toBeNull();
  });
});

describe('CashflowPartnerGarageService', () => {
  const managerWith = (failInsert = false) => {
    const query = jest.fn((sql: string) =>
      failInsert && sql.includes('INSERT')
        ? Promise.reject(new Error('boom'))
        : Promise.resolve([]),
    );
    return { manager: { query } as unknown as EntityManager, query };
  };

  it('upsert chạy trong SAVEPOINT, tăng use_count khi trùng (name_key, account_number)', async () => {
    const { manager, query } = managerWith();
    await new CashflowPartnerGarageService({} as never).upsertFromVoucher(
      manager,
      voucher(),
    );
    const sqls = query.mock.calls.map((c) => c[0] as string);
    expect(sqls[0]).toContain('SAVEPOINT');
    expect(sqls[1]).toContain(
      'ON CONFLICT ("name_key", "account_number") WHERE "is_deleted" = false',
    );
    expect(sqls[1]).toContain('"use_count" = p."use_count" + 1');
    expect(sqls[2]).toContain('RELEASE SAVEPOINT');
  });

  it('lỗi danh bạ không ném ra ngoài, lùi về SAVEPOINT để phiếu vẫn lưu', async () => {
    const { manager, query } = managerWith(true);
    await expect(
      new CashflowPartnerGarageService({} as never).upsertFromVoucher(
        manager,
        voucher(),
      ),
    ).resolves.toBeUndefined();
    expect(query.mock.calls.map((c) => c[0] as string)).toContain(
      'ROLLBACK TO SAVEPOINT cashflow_partner_garage_upsert',
    );
  });

  it('không có tên thì không chạy câu lệnh nào', async () => {
    const { manager, query } = managerWith();
    await new CashflowPartnerGarageService({} as never).upsertFromVoucher(
      manager,
      voucher({ partnerName: '' }),
    );
    expect(query).not.toHaveBeenCalled();
  });

  it('search: tham số hóa khóa không dấu + số TK đã lọc ký tự, giới hạn tối đa 20, map dòng', async () => {
    const query = jest.fn().mockResolvedValue([
      {
        id: 'p1',
        name: 'Nguyễn Văn A',
        payer_type: null,
        bank_bin: '970436',
        bank_code: 'VCB',
        account_number: '0123',
        account_name: 'NGUYEN VAN A',
        use_count: '3',
        last_used_at: new Date('2026-12-04T01:00:00Z'),
      },
      {
        id: 'p2',
        name: 'Anh B',
        payer_type: 'KH',
        bank_bin: null,
        bank_code: null,
        account_number: '',
        account_name: null,
        use_count: 1,
        last_used_at: null,
      },
    ]);
    const rows = await new CashflowPartnerGarageService({
      query,
    } as never).search("Nguyễn' 01-23%", 99);
    expect(query.mock.calls[0][1]).toEqual(['nguyen 01 23', 'Nguyn0123', 20]);
    expect(rows[0]).toMatchObject({
      accountNumber: '0123',
      useCount: 3,
      lastUsedAt: '2026-12-04T01:00:00.000Z',
    });
    expect(rows[1].accountNumber).toBeNull();
  });
});
