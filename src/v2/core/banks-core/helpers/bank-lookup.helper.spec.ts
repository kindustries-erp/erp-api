import { BadRequestException } from '@nestjs/common';
import { assertBankActive, findBankSummaries } from './bank-lookup.helper';

const manager = (rows: unknown[]) => ({
  query: jest.fn().mockResolvedValue(rows),
});

describe('bank-lookup.helper', () => {
  it('findBankSummaries: không gọi DB khi không có id; bỏ trùng và null', async () => {
    const empty = manager([]);
    expect(await findBankSummaries(empty, [null, undefined])).toEqual(
      new Map(),
    );
    expect(empty.query).not.toHaveBeenCalled();
    const m = manager([
      {
        id: 'b1',
        code: 'VCB',
        shortName: 'Vietcombank',
        name: 'x',
        bin: '970436',
        logoUrl: null,
      },
    ]);
    const map = await findBankSummaries(m, ['b1', 'b1', null]);
    expect(m.query.mock.calls[0][1]).toEqual([['b1']]);
    expect(map.get('b1')?.shortName).toBe('Vietcombank');
  });

  it('assertBankActive: bỏ qua khi không có id; không thấy ngân hàng đang hoạt động → 400', async () => {
    await expect(assertBankActive(manager([]), null)).resolves.toBeUndefined();
    await expect(assertBankActive(manager([]), 'x')).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(
      assertBankActive(manager([{}]), 'b1'),
    ).resolves.toBeUndefined();
  });
});
