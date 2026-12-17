import {
  buildPartnerSeeds,
  partnerNameKey,
} from './cashflow-partner-key.helper';

const row = (over: Record<string, unknown>) => ({
  partner_name: 'Nguyễn Văn A',
  payer_type: 'KH',
  voucher_type: 'PAYMENT',
  qr_bank_bin: null,
  qr_bank_code: null,
  qr_account_number: null,
  qr_account_name: null,
  last_used_at: new Date('2026-12-01T00:00:00Z'),
  use_count: 1,
  ...over,
});

describe('buildPartnerSeeds', () => {
  it('gộp tên khác dấu/khoảng trắng về một đối tượng, cộng số lần dùng, tên theo dòng mới nhất', () => {
    const seeds = buildPartnerSeeds([
      row({ partner_name: 'nguyen van a', use_count: 2 }),
      row({
        partner_name: '  Nguyễn  Văn A ',
        last_used_at: new Date('2026-12-03T00:00:00Z'),
      }),
    ]);
    expect(seeds).toHaveLength(1);
    expect(seeds[0]).toMatchObject({
      name: 'Nguyễn Văn A',
      nameKey: 'nguyen van a',
      accountNumber: '',
      useCount: 3,
    });
  });

  it('phiếu chi có tài khoản QR tách thành đối tượng riêng theo số tài khoản', () => {
    const seeds = buildPartnerSeeds([
      row({}),
      row({
        qr_account_number: '0123456789',
        qr_bank_bin: '970436',
        qr_bank_code: 'VCB',
        qr_account_name: 'NGUYEN VAN A',
      }),
    ]);
    expect(seeds).toHaveLength(2);
    expect(seeds.find((s) => s.accountNumber === '0123456789')).toMatchObject({
      bankBin: '970436',
      bankCode: 'VCB',
      accountName: 'NGUYEN VAN A',
    });
  });

  it('phiếu thu chỉ ghi tên, bỏ tài khoản QR (tài khoản công ty)', () => {
    const [seed] = buildPartnerSeeds([
      row({
        voucher_type: 'RECEIPT',
        qr_account_number: '999',
        qr_bank_bin: '970436',
      }),
    ]);
    expect(seed).toMatchObject({ accountNumber: '', bankBin: null });
  });

  it('bỏ qua tên rỗng hoặc chỉ có ký tự đặc biệt', () => {
    expect(buildPartnerSeeds([row({ partner_name: ' -- ' })])).toEqual([]);
  });
});

describe('partnerNameKey', () => {
  it('bỏ dấu, chữ thường, gộp khoảng trắng', () => {
    expect(partnerNameKey('  Nguyễn  Văn Đức ')).toBe('nguyen van duc');
    expect(partnerNameKey(null)).toBe('');
  });
});
