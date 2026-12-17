import { createSqlCapture } from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { CaseGarage } from '../entities/case-garage.entity';
import { applyInvoiceNumberFilter } from './case-invoice-filter.helper';

describe('applyInvoiceNumberFilter', () => {
  it('lọc cả giá trị trống (__BLANK__) lẫn số hóa đơn cụ thể', async () => {
    const cap = await createSqlCapture(
      appDataSource.options.entities as never[],
    );
    const qb = cap.dataSource.getRepository(CaseGarage).createQueryBuilder('c');
    applyInvoiceNumberFilter(qb, {
      columnFilters: { invoiceNumbers: ['__BLANK__', '00001'] },
      columnSearch: { invoiceNumbers: '000; 999' },
      columnOperators: {
        invoiceNumbers: { operator: 'contains', value: '123' },
      },
    });
    await qb.getMany();
    const { sql, params } = cap.calls[0];
    expect(sql).toContain('NOT EXISTS');
    expect(sql).toContain('IN ($1)');
    expect(sql).toContain('ILIKE $2');
    expect(params).toEqual(['00001', '%000%', '%999%', '%123%']);
  });
});
