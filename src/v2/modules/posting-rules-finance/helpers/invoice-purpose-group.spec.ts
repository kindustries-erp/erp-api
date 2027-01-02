import {
  invoicePurposeGroupOf,
  invoicePurposeGroupSql,
} from './invoice-purpose-group';

describe('phân loại hóa đơn theo tài khoản', () => {
  it.each([
    ['1561', 'GOODS'],
    ['152', 'GOODS'],
    ['153', 'TOOLS'],
    ['211', 'ASSET'],
    ['632', 'COGS'],
    ['635', 'EXPENSE'],
    ['6427', 'EXPENSE'],
    ['5113', 'REVENUE'],
    ['711', 'OTHER_INCOME'],
    ['331', 'OTHER'],
  ])('%s → %s', (code, group) => {
    expect(invoicePurposeGroupOf(code)).toBe(group);
  });

  it('SQL xét đầu mã theo cùng thứ tự: 153 trước 15, 632 trước 6', () => {
    const sql = invoicePurposeGroupSql('e.categoryId', 'e.direction');
    expect(sql.indexOf("'153%'")).toBeLessThan(sql.indexOf("'15%'"));
    expect(sql.indexOf("'632%'")).toBeLessThan(sql.indexOf("'6%'"));
  });
});
