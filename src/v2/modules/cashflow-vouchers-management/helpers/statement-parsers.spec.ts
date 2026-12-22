import { BadRequestException } from '@nestjs/common';

import { parseBidvXlsx } from '../parsers/bidv.parser';
import { parseCashXlsx } from '../parsers/cash.parser';
import { parseTcbCsv, parseTcbXlsx } from '../parsers/tcb.parser';

import { parseStatementTemplate } from '../import/statement-template.parser';
import { parseStatementFiles } from './statement-parsers';

jest.mock('../parsers/bidv.parser', () => ({
  parseBidvXlsx: jest.fn(),
}));
jest.mock('../parsers/cash.parser', () => ({
  parseCashXlsx: jest.fn(),
}));
jest.mock('../parsers/tcb.parser', () => ({
  parseTcbCsv: jest.fn(),
  parseTcbXlsx: jest.fn(),
}));
jest.mock('../import/statement-template.parser', () => ({
  parseStatementTemplate: jest.fn(),
}));

const v1Row = {
  sourceType: 'BANK',
  transDate: '2026-12-01T03:00:00.000Z',
  efdDate: undefined,
  referenceNumber: ' FT1 ',
  debitAmount: 0,
  creditAmount: '1500',
  balance: '2000',
  description: ' CK ',
  correspondentName: '',
  stt: 3,
};
const f = (name: string) => ({ originalname: name, buffer: Buffer.from('') });

describe('parseStatementFiles', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    for (const fn of [parseBidvXlsx, parseCashXlsx, parseTcbXlsx]) {
      (fn as jest.Mock).mockResolvedValue([v1Row]);
    }
    (parseTcbCsv as jest.Mock).mockReturnValue([v1Row]);
    (parseStatementTemplate as jest.Mock).mockResolvedValue(null);
  });

  it('chuẩn hóa dòng V1 sang ParsedStatementRow', async () => {
    const [file] = await parseStatementFiles([f('a.xlsx')], {
      bankAccountId: 'acc',
      bankCode: 'BIDV',
    });
    expect(file).toMatchObject({ fileName: 'a.xlsx', format: 'BIDV' });
    expect(file.rows[0]).toEqual({
      transactedAt: new Date('2026-12-01T03:00:00.000Z'),
      efdDate: null,
      referenceNumber: 'FT1',
      debitAmount: 0,
      creditAmount: 1500,
      balance: 2000,
      seqNo: null,
      stt: 3,
      description: 'CK',
      correspondentName: null,
      correspondentAccount: null,
      correspondentBank: null,
    });
    expect(parseBidvXlsx).toHaveBeenCalled();
  });

  it('chọn parser như V1: sổ quỹ -> Cash, TCB theo mã NH hoặc tên file, CSV chỉ TCB', async () => {
    await parseStatementFiles([f('q.xlsx')], { cashBookId: 'cb' });
    expect(parseCashXlsx).toHaveBeenCalledWith(
      expect.anything(),
      undefined,
      undefined,
      'cb',
      expect.any(Function),
    );
    await parseStatementFiles([f('x.xlsx')], {
      bankAccountId: 'acc',
      bankCode: 'TCB',
      expectedAccountNumber: '9',
    });
    await parseStatementFiles([f('sao-ke-tcb.xlsx')], { bankAccountId: 'acc' });
    expect(parseTcbXlsx).toHaveBeenCalledTimes(2);
    await parseStatementFiles([f('x.csv')], {
      bankAccountId: 'acc',
      bankCode: 'TCB',
    });
    expect(parseTcbCsv).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'CSV của ngân hàng khác TCB',
      'x.csv',
      { bankAccountId: 'acc', bankCode: 'BIDV' },
    ],
    ['CSV cho sổ quỹ', 'x.csv', { cashBookId: 'cb' }],
    ['đuôi file lạ', 'x.pdf', { bankAccountId: 'acc' }],
  ])('chặn %s', async (_n, name, ctx) => {
    await expect(parseStatementFiles([f(name)], ctx)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('lỗi của parser V1 thành 400 kèm tên file', async () => {
    (parseBidvXlsx as jest.Mock).mockRejectedValue(
      new Error('Sai số tài khoản'),
    );
    await expect(
      parseStatementFiles([f('a.xlsx')], { bankAccountId: 'acc' }),
    ).rejects.toThrow(new BadRequestException('a.xlsx: Sai số tài khoản'));
  });

  it('file mẫu được dùng cho mọi tài khoản, trước parser của ngân hàng', async () => {
    (parseStatementTemplate as jest.Mock).mockResolvedValue({
      rows: [],
      issues: [],
    });
    for (const ctx of [
      { bankAccountId: 'acc', bankCode: 'TCB' },
      { bankAccountId: 'acc', bankCode: 'VCB' },
      { cashBookId: 'cb' },
    ]) {
      const [file] = await parseStatementFiles([f('mau.xlsx')], ctx);
      expect(file.format).toBe('TEMPLATE');
    }
    expect(parseBidvXlsx).not.toHaveBeenCalled();
    expect(parseCashXlsx).not.toHaveBeenCalled();
  });

  it('file gốc của ngân hàng chưa hỗ trợ: hướng dẫn dùng file mẫu', async () => {
    (parseBidvXlsx as jest.Mock).mockRejectedValue(
      new Error('không phải BIDV'),
    );
    await expect(
      parseStatementFiles([f('vcb.xlsx')], {
        bankAccountId: 'acc',
        bankCode: 'VCB',
      }),
    ).rejects.toThrow('chưa đọc được file gốc của ngân hàng VCB');
  });

  it('trả dòng và cảnh báo theo từng file', async () => {
    (parseBidvXlsx as jest.Mock).mockImplementation((...args: unknown[]) => {
      (args[5] as (i: unknown) => void)({
        row: 9,
        message: 'Số tiền không đọc được',
        severity: 'warning',
      });
      return Promise.resolve([v1Row]);
    });
    const out = await parseStatementFiles([f('a.xlsx'), f('b.xlsx')], {
      bankAccountId: 'acc',
    });
    expect(
      out.map((x) => [x.fileName, x.rows.length, x.issues[0].row]),
    ).toEqual([
      ['a.xlsx', 1, 9],
      ['b.xlsx', 1, 9],
    ]);
  });
});
