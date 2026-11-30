import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { KgaraCaseLinkedInvoice } from '@/kgara-api-core/entities/kgara_case_linked_invoice.entity';
import { KgaraCaseSettlement } from '@/kgara-api-core/entities/kgara_case_settlement.entity';
import { CaseListEnrichmentService } from './case-list-enrichment.service';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';

describe('CaseListEnrichmentService', () => {
  let cap: SqlCapture;
  let service: CaseListEnrichmentService;

  beforeEach(async () => {
    cap = await createSqlCapture(appDataSource.options.entities as never[]);
    service = new CaseListEnrichmentService(
      new LegacyCaseReader(
        cap.dataSource.getRepository(KgaraCaseSettlement),
        cap.dataSource.getRepository(KgaraCaseLinkedInvoice),
      ),
      cap.dataSource.getRepository(ErpModuleCategory),
    );
  });

  it('trang rỗng thì không chạy truy vấn nào', async () => {
    expect((await service.settlementSums([])).size).toBe(0);
    expect((await service.linkCounts([])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
  });

  it('đọc cấn trừ cả trang bằng một truy vấn, gộp theo vụ việc', async () => {
    const find = jest.fn().mockResolvedValue([
      { caseId: 'c1', settlementType: 'RECEIPT', amount: '100.50' },
      { caseId: 'c1', settlementType: 'PAYMENT', amount: '40' },
      { caseId: 'c2', settlementType: 'RECEIPT', amount: '7' },
      { caseId: 'c2', settlementType: 'KHAC', amount: '999' },
    ]);
    const svc = new CaseListEnrichmentService(
      new LegacyCaseReader(
        { find, query: jest.fn().mockResolvedValue([]) } as never,
        {} as never,
      ),
      {} as never,
    );

    const sums = await svc.settlementSums(['c1', 'c2', 'c3']);

    expect(find).toHaveBeenCalledTimes(1);
    expect(sums.get('c1')).toMatchObject({ receipts: 100.5, payments: 40 });
    expect(sums.get('c2')).toMatchObject({ receipts: 7, payments: 0 });
    expect(sums.get('c3')).toBeUndefined();
  });

  it('đếm hóa đơn liên kết theo chiều OUT và IN', async () => {
    cap.respond(() => [
      { caseId: 'c1', total: '3', outCount: '2', inCount: '1' },
    ]);

    const links = await service.linkCounts(['c1']);

    expect(cap.calls).toHaveLength(1);
    expect(links.get('c1')).toEqual({ total: 3, outCount: 2, inCount: 1 });
    expect(links.get('c2')).toBeUndefined();
  });

  it('categoryRefs: bỏ id rỗng/trùng, trang rỗng không truy vấn', async () => {
    expect((await service.categoryRefs([null])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
    cap.respond(() => [
      {
        ErpModuleCategory_id: 'k1',
        ErpModuleCategory_code: 'SC',
        ErpModuleCategory_name: 'Sửa chữa',
      },
    ]);
    await service.categoryRefs(['k1', 'k1', null]);
    expect(cap.calls).toHaveLength(1);
    expect(cap.calls[0].params).toEqual(['k1']);
  });

  it('branchNames: bỏ id rỗng/trùng, rỗng không truy vấn, đọc branches_management', async () => {
    expect((await service.branchNames([null])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
    await service.branchNames(['b1', 'b1', null]);
    expect(cap.calls).toHaveLength(1);
    expect(cap.calls[0].sql).toContain('branches_management');
    expect(cap.calls[0].params).toEqual(['b1']);
  });

  it('ojInvoicedCaseIds: không có phiếu OJ thì không truy vấn; có thì một truy vấn', async () => {
    expect(
      (await service.ojInvoicedCaseIds([{ id: 'c1', classification: 'KHAC' }]))
        .size,
    ).toBe(0);
    expect(cap.calls).toHaveLength(0);
    cap.respond(() => [{ id: 'c2' }]);
    const set = await service.ojInvoicedCaseIds([
      { id: 'c2', classification: 'OJ' },
    ]);
    expect(cap.calls).toHaveLength(1);
    expect(set.has('c2')).toBe(true);
  });
});
