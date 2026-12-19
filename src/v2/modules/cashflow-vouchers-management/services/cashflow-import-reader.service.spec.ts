import { BadRequestException } from '@nestjs/common';
import type { DataSource } from 'typeorm';

import { parseStatementFiles } from '../helpers/statement-parsers';
import { CashflowImportReaderService } from './cashflow-import-reader.service';

jest.mock('../helpers/statement-parsers', () => ({
  parseStatementFiles: jest.fn(),
}));

const file = { originalname: 'a.csv', buffer: Buffer.from('') };
const setup = (found: unknown[] = [{ bankCode: 'tcb', accountNumber: '1' }]) =>
  new CashflowImportReaderService({
    query: jest.fn().mockResolvedValue(found),
  } as unknown as DataSource);

describe('CashflowImportReaderService', () => {
  it('cần đúng một tài khoản hoặc sổ quỹ đang tồn tại', async () => {
    await expect(setup().account({})).rejects.toThrow(BadRequestException);
    await expect(
      setup().account({ bankAccountId: 'a', cashBookId: 'b' }),
    ).rejects.toThrow(BadRequestException);
    await expect(setup([]).account({ cashBookId: 'b' })).rejects.toThrow(
      'không tồn tại',
    );
  });

  it('chặn khi không có file hoặc quá 5 file', async () => {
    const target = { bankAccountId: 'a' };
    await expect(setup().read([], target)).rejects.toThrow('Chưa chọn file');
    await expect(
      setup().read(Array<typeof file>(6).fill(file), target),
    ).rejects.toThrow('Tối đa 5 file');
  });

  it('tách dòng không có số tiền, truyền ngân hàng và số tài khoản cho parser', async () => {
    const paid = { debitAmount: 0, creditAmount: 5 };
    jest.mocked(parseStatementFiles).mockResolvedValue([
      {
        fileName: 'a.csv',
        format: 'TCB',
        rows: [paid, { debitAmount: 0, creditAmount: 0 }],
        issues: [],
      },
    ] as never);
    const out = await setup().read([file], { bankAccountId: 'a' });
    expect(out.rows).toEqual([[paid]]);
    expect(out.emptyCount).toBe(1);
    expect(parseStatementFiles).toHaveBeenCalledWith(
      [file],
      expect.objectContaining({ bankCode: 'TCB', expectedAccountNumber: '1' }),
    );
  });
});
