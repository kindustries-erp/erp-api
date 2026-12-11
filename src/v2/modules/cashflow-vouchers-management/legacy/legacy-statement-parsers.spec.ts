import { BadRequestException } from '@nestjs/common';

import { parseBidvXlsx } from '@/bank-transactions-core/parsers/bidv.parser';
import { parseCashXlsx } from '@/bank-transactions-core/parsers/cash.parser';
import {
  parseTcbCsv,
  parseTcbXlsx,
} from '@/bank-transactions-core/parsers/tcb.parser';

import { parseStatementFiles } from './legacy-statement-parsers';

jest.mock('@/bank-transactions-core/parsers/bidv.parser', () => ({
  parseBidvXlsx: jest.fn(),
}));
jest.mock('@/bank-transactions-core/parsers/cash.parser', () => ({
  parseCashXlsx: jest.fn(),
}));
jest.mock('@/bank-transactions-core/parsers/tcb.parser', () => ({
  parseTcbCsv: jest.fn(),
  parseTcbXlsx: jest.fn(),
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
  });

  it('chuẩn hóa dòng V1 sang ParsedStatementRow', async () => {
    const [r] = await parseStatementFiles([f('a.xlsx')], {
      bankAccountId: 'acc',
      bankCode: 'BIDV',
    });
    expect(r).toEqual({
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
});
