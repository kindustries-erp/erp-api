import {
  journalPartnerBackfillSql,
  STAMP_JOURNAL_PARTNER_LINES_SQL,
} from './journal-partner-backfill.sql';

describe('journal-partner-backfill.sql', () => {
  it('chỉ điền bút toán còn hiệu lực chưa có đối tượng, đúng loại nguồn', () => {
    const sql = journalPartnerBackfillSql(
      ['BANK', 'CASH'],
      'cashflow_vouchers_management v',
      'v.partner_id',
    );
    expect(sql).toContain('e.partner_id IS NULL');
    expect(sql).toContain('e.is_deleted = false');
    expect(sql).toContain("e.source_type IN ('BANK', 'CASH')");
    expect(sql).toContain('v.id AS source_id, v.partner_id AS partner_id');
    expect(sql).toContain('src.partner_id IS NOT NULL');
  });

  it('chỉ dòng tài khoản 131/331 nhận đối tượng', () => {
    expect(STAMP_JOURNAL_PARTNER_LINES_SQL).toContain(
      "a.account_code LIKE '131%'",
    );
    expect(STAMP_JOURNAL_PARTNER_LINES_SQL).toContain(
      "a.account_code LIKE '331%'",
    );
    expect(STAMP_JOURNAL_PARTNER_LINES_SQL).toContain('e.is_deleted = false');
  });
});
