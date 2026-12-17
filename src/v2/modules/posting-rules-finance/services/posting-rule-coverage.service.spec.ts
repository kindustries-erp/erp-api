import type { DataSource } from 'typeorm';
import { NETOFF_BLOCKED_TAX_STATUSES } from '@/v2/core/invoices-core/helpers/invoice-tax-status.helper';
import { PostingRuleCoverageService } from './posting-rule-coverage.service';

describe('PostingRuleCoverageService', () => {
  it('lists unconfigured classifications, ignoring voided invoices', async () => {
    const rows = [{ scope: 'INVOICE', classificationCode: 'CP' }];
    const query = jest.fn().mockResolvedValue(rows);
    const service = new PostingRuleCoverageService({
      query,
    } as unknown as DataSource);

    await expect(service.findMissing()).resolves.toBe(rows);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('WHERE r.id IS NULL OR r.is_active = false');
    expect(params).toEqual([NETOFF_BLOCKED_TAX_STATUSES]);
  });
});
