import {
  bankKey,
  buildBankLookup,
  resolveImportBankAccount,
} from './employee-import.bank';

const BANKS = buildBankLookup([
  {
    id: 'vcb',
    code: 'VCB',
    short_name: 'Vietcombank',
    name: 'Ngân hàng TMCP Ngoại thương Việt Nam',
    aliases: ['Ngoai thuong'],
  },
  {
    id: 'mb',
    code: 'MB',
    short_name: 'MBBank',
    name: 'Ngân hàng TMCP Quân đội',
    aliases: ['MB Bank', 'Quan doi'],
  },
]);

const empty = {
  bankName: null,
  bankAccountNumber: null,
  bankAccountName: null,
  bankBranch: null,
};

describe('employee-import.bank', () => {
  it('bankKey bỏ dấu, chữ thường, bỏ ký tự khác chữ số', () => {
    expect(bankKey('MB Bank')).toBe('mbbank');
    expect(bankKey('Ngoại thương')).toBe('ngoaithuong');
  });

  it.each([
    ['VCB', 'vcb'],
    ['vietcombank', 'vcb'],
    ['Ngân hàng TMCP Ngoại thương Việt Nam', 'vcb'],
    ['ngoại thương', 'vcb'],
    ['MB Bank', 'mb'],
    ['mbbank', 'mb'],
  ])('khớp "%s" → %s', (name, id) => {
    const res = resolveImportBankAccount(
      6,
      { ...empty, bankName: name, bankAccountNumber: '0071' },
      BANKS,
    );
    expect(res.issues).toEqual([]);
    expect(res.fields.bankId).toBe(id);
  });

  it('không có cột ngân hàng/số tài khoản → không ghi, không cảnh báo', () => {
    expect(resolveImportBankAccount(6, empty, BANKS)).toEqual({
      fields: {},
      issues: [],
      extraRaw: {},
    });
  });

  it('ngân hàng lạ → cảnh báo, để trống, giữ giá trị gốc', () => {
    const res = resolveImportBankAccount(
      6,
      { ...empty, bankName: 'Ngân hàng X', bankAccountNumber: '0071' },
      BANKS,
    );
    expect(res.fields).toEqual({});
    expect(res.issues).toEqual([
      expect.objectContaining({ key: 'bankName', severity: 'warning' }),
    ]);
    expect(res.extraRaw).toEqual({
      bankName: 'Ngân hàng X',
      bankAccountNumber: '0071',
    });
  });

  it('thiếu ngân hàng hoặc thiếu số tài khoản → cảnh báo đúng ô', () => {
    expect(
      resolveImportBankAccount(
        6,
        { ...empty, bankAccountNumber: '0071' },
        BANKS,
      ).issues[0],
    ).toMatchObject({ key: 'bankName' });
    expect(
      resolveImportBankAccount(6, { ...empty, bankName: 'VCB' }, BANKS)
        .issues[0],
    ).toMatchObject({ key: 'bankAccountNumber' });
  });
});
