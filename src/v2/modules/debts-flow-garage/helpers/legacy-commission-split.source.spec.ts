import {
  INSERT_ACCOUNTANT_SQL,
  INSERT_AUTO_SPLIT_SQL,
} from './legacy-commission-split.source';

/**
 * `INSERT … SELECT $n … WHERE col = $n`: Postgres suy kiểu tham số theo chỗ dùng đầu tiên (text ở danh sách
 * SELECT, varchar ở WHERE) rồi báo lỗi 42P08. Mọi tham số phải có ép kiểu tường minh.
 */
describe('legacy-commission-split.source INSERT', () => {
  it.each([
    ['INSERT_AUTO_SPLIT_SQL', INSERT_AUTO_SPLIT_SQL],
    ['INSERT_ACCOUNTANT_SQL', INSERT_ACCOUNTANT_SQL],
  ])('%s ép kiểu mọi tham số', (_name, sql) => {
    const params = sql.match(/\$\d+(::\w+)?/g) ?? [];
    expect(params.length).toBeGreaterThan(0);
    expect(params.filter((p) => !p.includes('::'))).toEqual([]);
  });
});
