import { createSqlCapture } from '@/common/testing/sql-capture.testing';
import { caseStatusNameSql } from '@/v2/modules/cases-garage/helpers/case-status-label.helper';
import { buildHorizonCasesQuery } from './ledger-horizon.helper';

describe('buildHorizonCasesQuery', () => {
  it('tên trạng thái phiếu theo status đang hiệu lực, không đọc thẳng tên gốc KGara', async () => {
    const { dataSource } = await createSqlCapture();
    const sql = buildHorizonCasesQuery(
      dataSource,
      { from: '2026-07-01' },
      'overdue31To60',
    ).getQuery();
    expect(sql).toContain(`MAX(${caseStatusNameSql('cg')})`);
    expect(sql).not.toContain('MAX(cg.status_name)');
  });
});
