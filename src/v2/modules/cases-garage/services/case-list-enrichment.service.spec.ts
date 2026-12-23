import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { ErpModuleCategory } from '@/module-config/entities/erp_module_category.entity';
import { CaseInvoiceLinkGarage } from '../entities/case-invoice-link-garage.entity';
import { CaseListEnrichmentService } from './case-list-enrichment.service';
import { LegacyCaseReader } from '../legacy-source/legacy-case.reader';

describe('CaseListEnrichmentService', () => {
  let cap: SqlCapture;
  let service: CaseListEnrichmentService;
  const einvoiceDrafts = {
    exportedByDocuments: jest.fn().mockResolvedValue(new Map()),
  };

  beforeEach(async () => {
    cap = await createSqlCapture(appDataSource.options.entities as never[]);
    service = new CaseListEnrichmentService(
      new LegacyCaseReader(cap.dataSource.getRepository(CaseInvoiceLinkGarage)),
      cap.dataSource.getRepository(ErpModuleCategory),
      einvoiceDrafts as never,
    );
  });

  it('hóa đơn Viettel đã xuất: hỏi module nháp theo loại chứng từ phiếu garage', async () => {
    await service.exportedEinvoices(['c1', 'c2']);
    expect(einvoiceDrafts.exportedByDocuments).toHaveBeenCalledWith(
      'GARAGE_CASE',
      ['c1', 'c2'],
    );
  });

  it('trang rỗng thì không chạy truy vấn nào', async () => {
    expect((await service.settlementSums([])).size).toBe(0);
    expect((await service.linkCounts([])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
  });

  it('đọc cấn trừ cả trang theo lô (phiếu thu chi, hoa hồng, sổ nợ NATIVE), gộp theo vụ việc', async () => {
    const rows = [
      { caseId: 'c1', settlementType: 'RECEIPT', amount: '100.50' },
      { caseId: 'c1', settlementType: 'PAYMENT', amount: '40' },
      { caseId: 'c2', settlementType: 'RECEIPT', amount: '7' },
      { caseId: 'c2', settlementType: 'KHAC', amount: '999' },
    ];
    const query = jest.fn((sql: string) =>
      Promise.resolve(
        sql.includes('"commissionPaid"') || sql.includes("cg.origin = 'NATIVE'")
          ? []
          : rows,
      ),
    );
    const svc = new CaseListEnrichmentService(
      new LegacyCaseReader({ query } as never),
      {} as never,
      einvoiceDrafts as never,
    );

    const sums = await svc.settlementSums(['c1', 'c2', 'c3']);

    expect(query).toHaveBeenCalledTimes(3);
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
    expect(links.get('c1')).toEqual({
      total: 3,
      outCount: 2,
      inCount: 1,
      invoiceNumbers: [],
    });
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
  it('lineAmountSplit: rỗng không truy vấn; một truy vấn GROUP BY dòng còn hiệu lực, tách PT', async () => {
    expect((await service.lineAmountSplit([])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
    cap.respond(() => [{ caseId: 'c1', parts: '2250000', service: '3200000' }]);
    const map = await service.lineAmountSplit(['c1', 'c2']);
    expect(cap.calls).toHaveLength(1);
    const { sql } = cap.calls[0];
    expect(sql).toContain('case_lines_garage');
    expect(sql).toContain('GROUP BY');
    expect(sql).toContain("'PT'");
    expect(sql).toContain('external_deleted_at');
    expect(sql).toContain("'_deleted'");
    expect(map.get('c1')).toEqual({ parts: 2250000, service: 3200000 });
    expect(map.has('c2')).toBe(false);
  });

  it('payableSplit: rỗng không truy vấn; một truy vấn theo mảng id, đọc bút toán KGara, đổi số', async () => {
    expect((await service.payableSplit([])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
    cap.respond(() => [
      {
        caseId: 'c1',
        parts: '500',
        outsource: '300',
        commission: '200',
        other: '170',
      },
    ]);
    const map = await service.payableSplit(['c1', 'c2']);
    expect(cap.calls).toHaveLength(1);
    expect(cap.calls[0].sql).toContain('kgara_gross_profit');
    expect(cap.calls[0].sql).toContain('ANY($1::uuid[])');
    expect(map.get('c1')).toEqual({
      parts: 500,
      outsource: 300,
      commission: 200,
      other: 170,
    });
    expect(map.has('c2')).toBe(false);
  });

  it('voucherRows: rỗng không truy vấn; một truy vấn theo mảng id, gộp theo vụ việc', async () => {
    expect((await service.voucherRows([])).size).toBe(0);
    expect(cap.calls).toHaveLength(0);
    cap.respond(() => [
      {
        id: 'v1',
        caseId: 'c1',
        voucherType: 'RECEIPT',
        status: 'PAID',
        amount: '10',
        transDate: '2026-11-30',
      },
      {
        id: 'v2',
        caseId: 'c1',
        voucherType: 'PAYMENT',
        status: 'PAID',
        amount: '5',
        transDate: '2026-11-30',
      },
      {
        id: 'v3',
        caseId: 'c2',
        voucherType: 'RECEIPT',
        status: 'EXPECTED',
        amount: '7',
        transDate: '2026-12-01',
      },
    ]);
    const map = await service.voucherRows(['c1', 'c2']);
    expect(cap.calls).toHaveLength(1);
    expect(cap.calls[0].sql).toContain('cashflow_vouchers_garage');
    expect(cap.calls[0].params).toEqual([['c1', 'c2']]);
    expect(map.get('c1')?.map((v) => v.id)).toEqual(['v1', 'v2']);
    expect(map.get('c2')?.[0]).not.toHaveProperty('caseId');
  });
});
