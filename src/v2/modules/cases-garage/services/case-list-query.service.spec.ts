import {
  createSqlCapture,
  SqlCapture,
} from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { parseSummaryKeys } from '@/common/utils/table-query';
import { CaseGarage } from '../entities/case-garage.entity';
import {
  CASE_SUMMARY_KEYS,
  CASE_SUMMARY_KEYS_LIMIT,
} from '../helpers/case-query.columns';
import { CaseListQueryService } from './case-list-query.service';

describe('CaseListQueryService', () => {
  let cap: SqlCapture;
  let service: CaseListQueryService;
  const enrichment = {
    settlementSums: jest.fn().mockResolvedValue(new Map()),
    linkCounts: jest.fn().mockResolvedValue(new Map()),
    categoryRefs: jest.fn().mockResolvedValue(new Map()),
    ojInvoicedCaseIds: jest.fn().mockResolvedValue(new Set()),
    branchNames: jest.fn().mockResolvedValue(new Map([['erp-1', 'CN 1']])),
    voucherRows: jest.fn().mockResolvedValue(new Map()),
    lineAmountSplit: jest.fn().mockResolvedValue(new Map()),
    payableSplit: jest.fn().mockResolvedValue(new Map()),
    exportedEinvoices: jest.fn().mockResolvedValue(new Map()),
  };

  beforeEach(async () => {
    cap = await createSqlCapture(appDataSource.options.entities as never[]);
    service = new CaseListQueryService(
      cap.dataSource.getRepository(CaseGarage),
      enrichment as never,
    );
  });

  it('đọc từ cases_garage, có chọn chi nhánh ERP thì lọc branch_id, bỏ xóa mềm v2 và xóa phía KGara', async () => {
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('cases_garage');
      expect(sql).toContain('"c"."branch_id" = $1');
      expect(sql).not.toContain('"c"."branch_external_id" =');
      expect(sql).toContain('"c"."is_deleted" = false');
      expect(sql).toContain('"c"."external_deleted_at" IS NULL');
      expect(params[0]).toBe('b1');
    }
  });

  it('includeDeleted bỏ điều kiện xóa phía KGara nhưng vẫn giữ chi nhánh', async () => {
    await service.findPage({ branchId: 'b1', includeDeleted: true });
    for (const { sql } of cap.calls) {
      expect(sql).toContain('"c"."branch_id" = $1');
      expect(sql).not.toContain('"c"."external_deleted_at" IS NULL');
    }
  });

  it('không chọn chi nhánh thì không lọc chi nhánh', async () => {
    await service.findPage({});
    for (const { sql } of cap.calls) {
      expect(sql).not.toContain('"c"."branch_id" =');
      expect(sql).not.toContain('"c"."branch_external_id" =');
    }
  });

  it('findAll dùng cùng điều kiện và thứ tự với findPage, không phân trang', async () => {
    const filter = {
      branchId: 'b1',
      sort: '-revenue',
      column_filters: '{"status":["COMPLETED"]}',
    };
    await service.findPage(filter);
    const paged = cap.calls[cap.calls.length - 1];
    cap.calls.length = 0;
    await expect(service.findAll(filter)).resolves.toEqual({
      items: [],
      lines: new Map(),
    });
    const [all] = cap.calls;
    expect(paged.sql).toContain(all.sql);
    expect(paged.sql).toContain('LIMIT');
    expect(all.sql).not.toContain('LIMIT');
    expect(all.params).toEqual(paged.params);
  });

  it('lọc theo origin thành tham số', async () => {
    await service.findPage({ branchId: 'b1', origin: 'NATIVE' as never });
    expect(cap.calls[0].sql).toContain('"c"."origin" = $2');
    expect(cap.calls[0].params).toEqual(['b1', 'NATIVE']);
  });

  it('caseSource=KGARA_OJ chỉ lấy phiếu đồng bộ TK2, REGULAR lấy phần còn lại, bỏ trống không đổi SQL', async () => {
    await service.findPage({ branchId: 'b1', caseSource: 'KGARA_OJ' as never });
    expect(cap.calls[0].sql).toContain(
      '("c"."origin" = $2 AND "c"."account_key" = $3)',
    );
    expect(cap.calls[0].sql).not.toContain('NOT ("c"."origin"');
    expect(cap.calls[0].params).toEqual(['b1', 'KGARA_SYNC', 'OJ']);

    cap.calls.length = 0;
    await service.findPage({ branchId: 'b1', caseSource: 'REGULAR' as never });
    expect(cap.calls[0].sql).toContain(
      'NOT ("c"."origin" = $2 AND "c"."account_key" = $3)',
    );
    expect(cap.calls[0].params).toEqual(['b1', 'KGARA_SYNC', 'OJ']);

    cap.calls.length = 0;
    await service.findPage({ branchId: 'b1' });
    expect(cap.calls[0].sql).not.toContain('"c"."account_key" =');
  });

  it('thứ tự có khóa phụ c.id; khoảng ngày và từ khóa thành tham số, không nối chuỗi', async () => {
    await service.findPage({
      branchId: 'b1',
      from: '2026-08-01',
      to: '2026-08-31',
      search: "x' OR 1=1",
    });
    const ordered = cap.calls.filter((c) => c.sql.includes('ORDER BY'));
    expect(ordered.length).toBeGreaterThan(0);
    for (const { sql } of ordered) expect(sql).toContain('"c"."id" ASC');
    expect(cap.calls[0].sql).not.toContain('OR 1=1');
    expect(cap.calls[0].params).toEqual(
      expect.arrayContaining([
        // Đầu ngày 2026-08-01 theo giờ VN (UTC+7)
        new Date('2026-07-31T17:00:00.000Z'),
        "%x' OR 1=1%",
      ]),
    );
  });

  it('sắp xếp theo tên cột EN trong whitelist; key lạ bị bỏ', async () => {
    await service.findPage({
      branchId: 'b1',
      sort: 'drop table,-licensePlate',
    });
    const sqlText = cap.calls.map((c) => c.sql).join('\n');
    expect(sqlText).not.toContain('drop table');
    expect(sqlText).toContain('"c"."license_plate"');
    expect(sqlText).toContain('DESC NULLS LAST');
  });

  it('bộ lọc cột xe/payer bằng tên EN; cột VN cũ bị bỏ qua', async () => {
    await service.findPage({
      branchId: 'b1',
      column_filters: JSON.stringify({
        chassisNumber: ['VIN1'],
        payerCode: ['BH1'],
        soKhung: ['VIN1'],
      }),
    });
    const sql = cap.calls[0].sql;
    expect(sql).toContain('"c"."chassis_number"');
    expect(sql).toContain('"c"."payer_code"');
    expect(sql).not.toContain('so_khung');
    expect(cap.calls[0].params).toEqual(
      expect.arrayContaining(['VIN1', 'BH1']),
    );
  });

  it('summaries: key ngoài whitelist trả null', async () => {
    const res = await service.findPage({
      branchId: 'b1',
      summaryKeys: 'revenue,rawData',
    });
    expect(res.summaries.rawData).toBeNull();
    expect(res.summaries.revenue).toEqual({
      total: 0,
      pageSubtotal: 0,
      cumulative: 0,
    });
    expect(res.items).toEqual([]);
  });

  it('mọi cột tổng nằm trong giới hạn số khóa của util (không bị cắt âm thầm)', () => {
    expect(
      parseSummaryKeys(CASE_SUMMARY_KEYS.join(','), CASE_SUMMARY_KEYS_LIMIT),
    ).toEqual(CASE_SUMMARY_KEYS);
  });

  it('nhận đủ summary của mọi cột tổng (quá 10 khóa mặc định)', async () => {
    expect(CASE_SUMMARY_KEYS.length).toBeGreaterThan(10);
    const res = await service.findPage({
      summaryKeys: CASE_SUMMARY_KEYS.join(','),
    });
    for (const key of CASE_SUMMARY_KEYS) {
      expect(res.summaries[key]).not.toBeNull();
    }
  });

  it('sắp theo tiền phụ tùng bằng SQL cố định, ô trống xếp cuối', async () => {
    await service.findPage({ sort: '-partsAmount' });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toContain('case_lines_garage');
    expect(sql).toContain(`"l"."product_type_code" = 'PT'`);
    expect(sql).toContain('DESC NULLS LAST');
  });

  it('sắp theo HĐ Viettel: phiếu chưa xuất xếp cuối ở cả hai chiều', async () => {
    await service.findPage({ sort: 'einvoices' });
    await service.findPage({ sort: '-einvoices' });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toContain('einvoice_drafts_finance');
    expect(sql).toMatch(/STRING_AGG[\s\S]*ASC NULLS LAST/);
    expect(sql).toMatch(/STRING_AGG[\s\S]*DESC NULLS LAST/);
  });

  it('đã thu/còn thu/còn trả lọc và sắp theo cấn trừ, giống số hiển thị', async () => {
    await service.findPage({
      sort: '-remainingPayable,outstandingAmount',
      column_filters: JSON.stringify({ collectionProgress: ['PARTIAL'] }),
    });
    const sql = cap.calls.map((c) => c.sql).join('\n');
    expect(sql).toContain(`st.settlement_type = 'RECEIPT'`);
    expect(sql).toContain(`st.settlement_type = 'PAYMENT'`);
    expect(sql).not.toContain('"c"."outstanding_amount", 0)');
  });

  it('có tổng còn thu KH/BH, còn trả; lọc được Thuế GTGT và tên chi nhánh', async () => {
    const res = await service.findPage({
      summaryKeys:
        'customerOutstandingAmount,insurerOutstandingAmount,remainingPayable',
      column_filters: JSON.stringify({
        hasInvoice: ['YES'],
        branchName: ['CN 1'],
      }),
    });
    expect(res.summaries.customerOutstandingAmount).not.toBeNull();
    expect(res.summaries.insurerOutstandingAmount).not.toBeNull();
    expect(res.summaries.remainingPayable).not.toBeNull();
    expect(cap.calls[0].sql).toContain(`'hasVatInvoice'`);
    expect(cap.calls[0].sql).toContain('branches_management');
    expect(cap.calls[0].params).toEqual(
      expect.arrayContaining(['YES', 'CN 1']),
    );
  });

  it('ô trống xếp cuối khi sắp giảm dần (phiếu chưa hoàn thành không có doanh thu, còn trả)', async () => {
    await service.findPage({ sort: '-revenue' });
    const ordered = cap.calls.filter((c) => c.sql.includes('ORDER BY'));
    expect(ordered.length).toBeGreaterThan(0);
    for (const { sql } of ordered) {
      expect(sql).toContain('"c"."revenue" DESC NULLS LAST');
    }
  });

  it('phạm vi khách lọc cả tài khoản và mã khách ở mọi truy vấn, đi bằng tham số', async () => {
    await service.findPage({
      branchId: 'b1',
      customerScope: { accountKey: 'OJ', customerCode: "K' OR 1=1" },
    });
    expect(cap.calls.length).toBeGreaterThan(0);
    for (const { sql, params } of cap.calls) {
      expect(sql).toContain('"c"."account_key" = $2');
      expect(sql).toContain('"c"."customer_code" = $3');
      expect(sql).not.toContain('OR 1=1');
      expect(params.slice(0, 3)).toEqual(['b1', 'OJ', "K' OR 1=1"]);
    }
  });

  it('phiếu không có mã khách thì phạm vi chỉ là chính phiếu đó', async () => {
    await service.findPage({ customerScope: { caseId: 'c1' } });
    for (const { sql } of cap.calls) {
      expect(sql).toContain('"c"."id" = $1');
      expect(sql).not.toContain('"c"."customer_code" =');
    }
  });

  it('tìm kiếm hỗ trợ payer_code, customer_phone và số tiền có dấu phân cách', async () => {
    await service.findPage({ branchId: 'b1', search: '3.850.000' });
    const { sql, params } = cap.calls[0];
    expect(sql).toContain('"c"."payer_code" ILIKE');
    expect(sql).toContain('"c"."customer_phone" ILIKE');
    expect(sql).toContain('CAST("c"."total_amount_with_tax" AS TEXT) ILIKE');
    expect(sql).toContain('CAST("c"."outstanding_amount" AS TEXT) ILIKE');
    expect(params).toEqual(
      expect.arrayContaining(['%3.850.000%', '%3850000%']),
    );
  });

  describe('thứ tự mặc định và dòng tổng', () => {
    const ordered = () => cap.calls.filter((c) => c.sql.includes('ORDER BY'));

    it('không gửi sort: theo nhóm trạng thái rồi ngày tiếp nhận mới trước', async () => {
      await service.findPage({});
      expect(ordered().length).toBeGreaterThan(0);
      for (const { sql } of ordered()) {
        expect(sql).toMatch(
          /ORDER BY CASE "c"\."status" [\s\S]+ END ASC NULLS LAST, COALESCE\("c"\."received_at", "c"\."issued_at"\) DESC NULLS LAST, "c"\."id" ASC/,
        );
      }
    });

    it('có sort của người dùng thì không chen nhóm trạng thái', async () => {
      await service.findPage({ sort: '-caseCode' });
      for (const { sql } of ordered()) {
        expect(sql).toContain('ORDER BY "c"."case_code" DESC');
        expect(sql).not.toContain('CASE "c"."status" WHEN');
      }
    });

    it('dòng tổng không cộng phiếu hủy ở mọi cột', async () => {
      await service.findPage({ summaryKeys: CASE_SUMMARY_KEYS.join(',') });
      const total = cap.calls[0].sql;
      const counted = total.match(
        /CASE WHEN "c"\."status" IS DISTINCT FROM 'CANCELLED' THEN COALESCE/g,
      );
      expect(counted).toHaveLength(CASE_SUMMARY_KEYS.length);
    });

    it('bảng phiếu của một khách giữ thứ tự và cách cộng cũ', async () => {
      await service.findPage({
        customerScope: { garageCustomerId: 'g1' },
        summaryKeys: 'revenue',
      });
      const sql = cap.calls.map((c) => c.sql).join('\n');
      expect(sql).toContain('ORDER BY "c"."issued_at" DESC');
      expect(sql).not.toContain('IS DISTINCT FROM');
    });
  });

  it('lọc Kỳ: phiếu Kết thúc theo ngày kết thúc, phiếu khác theo ngày tiếp nhận', async () => {
    await service.findPage({
      date_ranges: JSON.stringify({
        periodDate: { from: '2026-12-01', to: '2026-12-31' },
      }),
    });
    const { sql } = cap.calls[0];
    const period = `CASE WHEN "c"."status" = 'COMPLETED' THEN COALESCE("c"."completed_at", COALESCE("c"."received_at", "c"."issued_at")) ELSE COALESCE("c"."received_at", "c"."issued_at") END`;
    // So thẳng mốc thời gian; so chuỗi ngày thì mất phiếu của ngày đầu khoảng (01/12).
    expect(sql).toContain(`${period} >= `);
    expect(sql).toContain(`${period} <= `);
  });
});
