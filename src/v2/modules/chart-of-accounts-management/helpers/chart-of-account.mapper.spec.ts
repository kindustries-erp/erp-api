import type { ChartOfAccount } from '../entities/chart-of-account.entity';
import { toChartOfAccountResponse } from './chart-of-account.mapper';

describe('toChartOfAccountResponse', () => {
  it('rút gọn tài khoản cha và không trả cột nội bộ', () => {
    const result = toChartOfAccountResponse({
      id: 'b',
      accountCode: '1121',
      accountName: 'Tiền Việt Nam',
      parentId: 'a',
      parent: { id: 'a', accountCode: '112', accountName: 'Tiền gửi' },
      isDeleted: false,
    } as ChartOfAccount);

    expect(result.parent).toEqual({ id: 'a', code: '112', name: 'Tiền gửi' });
    expect(result.extraData).toEqual({});
    expect(result).not.toHaveProperty('isDeleted');
  });
});
