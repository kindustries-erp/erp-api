import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, Brackets, DataSource } from 'typeorm';
import {
  normalizePlate,
  normalizedPlateSql,
} from '@/common/utils/license-plate';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { KgaraCaseLinkedInvoice } from '../entities/kgara_case_linked_invoice.entity';
import {
  findOjInvoicedCaseIds,
  ojHasInvoiceOf,
} from '../helpers/kgara-oj-debt-rule.helper';
import {
  getCaseReceivableDues,
  getCaseUnassignedDue,
} from '../helpers/kgara-case-dues.helper';
import { CASE_DUE_UNASSIGNED_SQL } from '../helpers/kgara-case-dues-sql.helper';
import { KgaraSuppliersDebtQueryEngine } from './engines/kgara-suppliers-debt-query.engine';
import { resolveStoredNetPayable } from '../utils/kgara-parser.util';
import {
  adjustRecordedCost,
  adjustRecordedProfit,
  getKgaraCommissions,
} from '../utils/kgara-commission.util';
import {
  CASE_COST_SQL,
  CASE_PAYABLE_SQL,
  CASE_PROFIT_SQL,
} from '../helpers/kgara-case-money-sql.helper';
import { EntityCustomFieldsHelper } from '../../module-config/helpers/entity-custom-fields.helper';
import {
  KGARA_CASE_NUMERIC_COLUMNS,
  getCaseColumnSelectExpr,
  applyCaseOptionFilters,
  applyCaseListFilters,
} from '../helpers/kgara-case-filter.helper';
import { applyNumberSearchFilter } from '@/common/utils/table-query';
import {
  applyCaseListDefaultOrder,
  applyCaseListSorts,
} from '../helpers/kgara-case-sort.helper';
import {
  applyMultiKeywordFilter,
  applyMultiKeywordMultiFieldFilter,
} from '../../common/utils/query-builder.util';
import { unpaidCost } from '../helpers/garage-dashboard-payable.helper';
import {
  casePaidCostSql,
  loadCasePaidExtras,
  paidAdjustmentOf,
} from '../helpers/kgara-case-paid.helper';

export interface FindCasesParams {
  branchId?: string;
  page?: string | number;
  pageSize?: string | number;
  q?: string;
  from?: string;
  to?: string;
  filtersStr?: string;
  includeDeleted?: string;
  sorts?: string | string[];
}

export interface CaseColumnOptionsParams {
  branchId?: string;
  column: string;
  search?: string;
  page?: string | number;
  pageSize?: string | number;
  filtersStr?: string;
}

export interface GrossProfitReportParams {
  branchId?: string;
  from?: string;
  to?: string;
}

/**
 * Sub-Service quản lý toàn bộ câu truy vấn Danh sách Vụ việc, Distinct Options & Báo cáo Lãi gộp
 * Tách biệt theo chuẩn /erp-api-structure để giải phóng Controller khỏi logic TypeORM QueryBuilder.
 */
@Injectable()
export class KgaraCaseListQueryService {
  private readonly logger = new Logger(KgaraCaseListQueryService.name);

  constructor(
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    @InjectRepository(KgaraGrossProfit)
    private readonly grossProfitRepo: Repository<KgaraGrossProfit>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
    @InjectRepository(KgaraCaseLinkedInvoice)
    private readonly linkedInvoiceRepo: Repository<KgaraCaseLinkedInvoice>,
    private readonly dataSource: DataSource,
    private readonly suppliersDebtEngine: KgaraSuppliersDebtQueryEngine,
  ) {}

  /**
   * Truy vấn danh sách vụ việc phân trang, tổng hợp thanh toán, hóa đơn liên kết & tính lũy kế
   */
  async findCases(params: FindCasesParams) {
    const {
      branchId,
      page = 1,
      pageSize = 20,
      q = '',
      from,
      to,
      filtersStr,
      includeDeleted,
      sorts,
    } = params;

    const query = this.caseRepo
      .createQueryBuilder('case')
      .leftJoinAndSelect('case.category', 'cat')
      .leftJoinAndMapOne(
        'case.grossProfit',
        KgaraGrossProfit,
        'gp',
        'gp.hdPhieuDichVuId = case.hdPhieuDichVuId OR gp.vuViecCode = case.soChungTu',
      );

    if (branchId) {
      query.andWhere('case.branchExternalId = :branchId', { branchId });
    }

    if (includeDeleted !== 'true') {
      query.andWhere('case.kgaraDeletedAt IS NULL');
    }

    if (from) {
      const fromDate = from.includes('T') ? from : `${from} 00:00:00`;
      query.andWhere('case.ngayPhatSinh >= :fromDate', { fromDate });
    }
    if (to) {
      const toDate = to.includes('T') ? to : `${to} 23:59:59.999`;
      query.andWhere('case.ngayPhatSinh <= :toDate', { toDate });
    }

    if (q) {
      const qClean = q.replace(/[,.]/g, '');
      const qNumber = Number(qClean);
      const isNumeric = !isNaN(qNumber) && qNumber > 0 && qClean.length > 0;

      query.andWhere(
        new Brackets((qb) => {
          qb.where('case.soChungTu ILIKE :q', { q: `%${q}%` })
            .orWhere('case.bienSoXe ILIKE :q', { q: `%${q}%` })
            .orWhere('case.khachHangName ILIKE :q', { q: `%${q}%` })
            .orWhere('case.tenKhachHang ILIKE :q', { q: `%${q}%` })
            .orWhere('case.khachHangCode ILIKE :q', { q: `%${q}%` })
            .orWhere('case.hangXeName ILIKE :q', { q: `%${q}%` })
            .orWhere('case.dongXeName ILIKE :q', { q: `%${q}%` });

          if (isNumeric) {
            qb.orWhere('case.tienCoThue = :qNum', { qNum: qNumber }).orWhere(
              'case.chiPhi = :qNum',
              { qNum: qNumber },
            );
          }
        }),
      );
    }

    applyCaseListFilters(query, filtersStr);

    if (sorts) {
      applyCaseListSorts(query, sorts);
    } else {
      applyCaseListDefaultOrder(query);
    }

    const take = parseInt(String(pageSize), 10) || 20;
    const skip = (parseInt(String(page), 10) - 1 || 0) * take;

    const baseQuery = query.clone();

    query.take(take).skip(skip);

    const [data, total] = await query.getManyAndCount();

    const caseIds = data.map((item) => item.id).filter(Boolean);
    const settlementsMap: Record<
      string,
      { receipts: number; payments: number; hasReceipt: boolean }
    > = {};
    const linkedInvoiceCounts: Record<
      string,
      { total: number; outCount: number; inCount: number }
    > = {};

    if (caseIds.length > 0) {
      const settlementRows = await this.settlementRepo
        .createQueryBuilder('s')
        .select('s.caseId', 'caseId')
        .addSelect('s.settlementType', 'settlementType')
        .addSelect('SUM(s.amount)', 'totalAmount')
        .where('s.caseId IN (:...caseIds)', { caseIds })
        .groupBy('s.caseId')
        .addGroupBy('s.settlementType')
        .getRawMany();

      for (const row of settlementRows) {
        if (!settlementsMap[row.caseId]) {
          settlementsMap[row.caseId] = {
            receipts: 0,
            payments: 0,
            hasReceipt: false,
          };
        }
        if (row.settlementType === 'RECEIPT') {
          settlementsMap[row.caseId].receipts += Number(row.totalAmount || 0);
          settlementsMap[row.caseId].hasReceipt = true;
        } else if (row.settlementType === 'PAYMENT') {
          settlementsMap[row.caseId].payments += Number(row.totalAmount || 0);
        }
      }

      const linkRows = await this.linkedInvoiceRepo
        .createQueryBuilder('l')
        .select('l.caseDbId', 'caseId')
        .addSelect('COUNT(*)', 'total')
        .addSelect(
          `SUM(CASE WHEN l.linkType = 'OUT' THEN 1 ELSE 0 END)`,
          'outCount',
        )
        .addSelect(
          `SUM(CASE WHEN l.linkType = 'IN' THEN 1 ELSE 0 END)`,
          'inCount',
        )
        .where('l.caseDbId IN (:...caseIds)', { caseIds })
        .groupBy('l.caseDbId')
        .getRawMany();

      for (const row of linkRows) {
        linkedInvoiceCounts[row.caseId] = {
          total: Number(row.total || 0),
          outCount: Number(row.outCount || 0),
          inCount: Number(row.inCount || 0),
        };
      }
    }

    const paidExtras = await loadCasePaidExtras(
      this.settlementRepo.manager,
      caseIds,
    );

    const ojInvoicedIds = await findOjInvoicedCaseIds(
      this.linkedInvoiceRepo.manager,
      data,
    );

    const enrichedData = data.map((item) => {
      const gp = (item as any).grossProfit;
      const doanhThu = item.doanhThu ?? (gp ? Number(gp.doanhThu) : null);
      const kgaraCommissions = getKgaraCommissions(item);
      const chiPhi = adjustRecordedCost(
        item.chiPhi ?? (gp ? Number(gp.chiPhi) : null),
        kgaraCommissions,
      );
      const loiNhuan = adjustRecordedProfit(
        item.loiNhuan ?? (gp ? Number(gp.loiNhuan) : null),
        kgaraCommissions,
      );
      const margin =
        doanhThu && Number(doanhThu) > 0 && loiNhuan != null
          ? (Number(loiNhuan) / Number(doanhThu)) * 100
          : null;

      const setInfo = settlementsMap[item.id];
      const hasReceipt = setInfo?.hasReceipt === true;
      const targetRev = resolveStoredNetPayable(item);
      const totalPaid = hasReceipt
        ? setInfo.receipts
        : Number(item.tienDaThanhToan) || 0;
      const remainingBal = Math.max(0, targetRev - totalPaid);
      const extras = paidExtras.get(item.id);
      const paidCost = (setInfo?.payments ?? 0) + paidAdjustmentOf(extras);
      const linkInfo = linkedInvoiceCounts[item.id];

      const { dueKH: phaiThuKhachHang, dueBH: phaiThuBaoHiem } =
        getCaseReceivableDues(item.rawData, targetRev);
      const phaiThuChuaPhanBen = getCaseUnassignedDue(item, targetRev);

      return {
        ...item,
        doanhThu,
        chiPhi,
        loiNhuan,
        margin,
        kgaraCommissions,
        tienCoThue: targetRev,
        tienDaThanhToan: totalPaid,
        tienConPhaiThanhToan: remainingBal,
        phaiThuKhachHang,
        phaiThuBaoHiem,
        phaiThuChuaPhanBen,
        tienDaChi: paidCost,
        chiVuotNcc: extras?.supplierExcess ?? 0,
        linkedInvoiceCount: linkInfo?.total || 0,
        linkedInvoiceOutCount: linkInfo?.outCount || 0,
        linkedInvoiceInCount: linkInfo?.inCount || 0,
        ojHasInvoice: ojHasInvoiceOf(item, ojInvoicedIds),
      };
    });

    const currentPage = parseInt(String(page), 10) || 1;
    const totalPages = Math.ceil(total / take) || 1;

    let grandTotalRevenue = 0;
    let grandTotalCost = 0;
    let grandTotalProfit = 0;
    let grandTotalReceivable = 0;
    let grandTotalPhaiThuKhachHang = 0;
    let grandTotalPhaiThuBaoHiem = 0;
    let grandTotalPhaiThuChuaPhanBen = 0;
    let grandTotalPaid = 0;
    let grandTotalBalance = 0;
    let grandTotalPaidCost = 0;
    let grandTotalRemainingPayable = 0;
    // Tổng phải trả: chi phí không gồm HH chung, cùng biểu thức với lọc và sắp cột "Tổng phải trả"
    let grandTotalPayable = 0;

    let cumulativeRevenue = 0;
    let cumulativeCost = 0;
    let cumulativeProfit = 0;
    let cumulativeReceivable = 0;
    let cumulativePhaiThuKhachHang = 0;
    let cumulativePhaiThuBaoHiem = 0;
    let cumulativePhaiThuChuaPhanBen = 0;
    let cumulativePaid = 0;
    let cumulativeBalance = 0;
    let cumulativePaidCost = 0;
    let cumulativeRemainingPayable = 0;
    let cumulativePayable = 0;

    try {
      const totalsQb = baseQuery.clone();
      if (totalsQb.expressionMap) {
        totalsQb.expressionMap.orderBys = {};
        totalsQb.expressionMap.selects = [];
      }
      totalsQb.offset?.(undefined);
      totalsQb.limit?.(undefined);
      totalsQb.skip?.(undefined);
      totalsQb.take?.(undefined);

      totalsQb
        .select(
          'COALESCE(SUM(COALESCE("case"."doanh_thu", "gp"."doanh_thu", 0)), 0)',
          'totalRevenue',
        )
        .addSelect(`COALESCE(SUM(${CASE_COST_SQL}), 0)`, 'totalCost')
        .addSelect(`COALESCE(SUM(${CASE_PAYABLE_SQL}), 0)`, 'totalPayable')
        .addSelect(`COALESCE(SUM(${CASE_PROFIT_SQL}), 0)`, 'totalProfit')
        .addSelect(
          'COALESCE(SUM(COALESCE("case"."tien_co_thue", 0)), 0)',
          'totalReceivable',
        )
        .addSelect(
          'COALESCE(SUM(COALESCE("case"."tien_da_thanh_toan", 0)), 0)',
          'totalPaid',
        )
        .addSelect(
          'COALESCE(SUM(COALESCE("case"."tien_con_phai_thanh_toan", 0)), 0)',
          'totalBalance',
        )
        .addSelect(
          `COALESCE(SUM(${getCaseColumnSelectExpr('phaiThuKhachHang')}), 0)`,
          'totalPhaiThuKhachHang',
        )
        .addSelect(
          `COALESCE(SUM(${getCaseColumnSelectExpr('phaiThuBaoHiem')}), 0)`,
          'totalPhaiThuBaoHiem',
        )
        .addSelect(
          `COALESCE(SUM(${CASE_DUE_UNASSIGNED_SQL}), 0)`,
          'totalPhaiThuChuaPhanBen',
        );

      const totalsRaw = await totalsQb.getRawOne();
      grandTotalRevenue = parseFloat(totalsRaw?.totalRevenue || '0') || 0;
      grandTotalCost = parseFloat(totalsRaw?.totalCost || '0') || 0;
      grandTotalProfit = parseFloat(totalsRaw?.totalProfit || '0') || 0;
      grandTotalPayable = parseFloat(totalsRaw?.totalPayable || '0') || 0;
      grandTotalReceivable = parseFloat(totalsRaw?.totalReceivable || '0') || 0;
      grandTotalPhaiThuKhachHang =
        parseFloat(totalsRaw?.totalPhaiThuKhachHang || '0') || 0;
      grandTotalPhaiThuBaoHiem =
        parseFloat(totalsRaw?.totalPhaiThuBaoHiem || '0') || 0;
      grandTotalPhaiThuChuaPhanBen =
        parseFloat(totalsRaw?.totalPhaiThuChuaPhanBen || '0') || 0;
      grandTotalPaid = parseFloat(totalsRaw?.totalPaid || '0') || 0;
      grandTotalBalance = parseFloat(totalsRaw?.totalBalance || '0') || 0;
      // Còn phải trả dùng cùng phạm vi và công thức sàn 0 theo vụ việc với Dashboard công nợ NCC.
      const payableScope = await this.suppliersDebtEngine.getSuppliersDebt({
        branchId,
        from,
        to,
        pageSize: 1,
      });
      grandTotalPaidCost = Number(payableScope.summary.totalPaid) || 0;
      grandTotalRemainingPayable =
        Number(payableScope.summary.totalBalance) || 0;

      if (currentPage === 1) {
        cumulativeRevenue = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.doanhThu) || 0),
          0,
        );
        cumulativeCost = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.chiPhi) || 0),
          0,
        );
        cumulativePayable = enrichedData.reduce(
          (acc, curr) =>
            acc +
            (curr.chiPhi == null
              ? 0
              : Number(curr.chiPhi) - curr.kgaraCommissions.general),
          0,
        );
        cumulativeProfit = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.loiNhuan) || 0),
          0,
        );
        cumulativeReceivable = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.tienCoThue) || 0),
          0,
        );
        cumulativePhaiThuKhachHang = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.phaiThuKhachHang) || 0),
          0,
        );
        cumulativePhaiThuBaoHiem = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.phaiThuBaoHiem) || 0),
          0,
        );
        cumulativePhaiThuChuaPhanBen = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.phaiThuChuaPhanBen) || 0),
          0,
        );
        cumulativePaid = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.tienDaThanhToan) || 0),
          0,
        );
        cumulativeBalance = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.tienConPhaiThanhToan) || 0),
          0,
        );
        cumulativePaidCost = enrichedData.reduce(
          (acc, curr) => acc + (Number(curr.tienDaChi) || 0),
          0,
        );
        // Sàn 0 theo từng vụ việc, cùng công thức với tổng: trả dư không bù vụ khác
        cumulativeRemainingPayable = enrichedData.reduce(
          (acc, curr) =>
            acc +
            unpaidCost(
              Number(curr.chiPhi ?? 0),
              curr.chiPhi == null ? 0 : curr.kgaraCommissions.general,
              Number(curr.tienDaChi) || 0,
            ),
          0,
        );
      } else if (currentPage >= totalPages && totalPages > 0) {
        cumulativeRevenue = grandTotalRevenue;
        cumulativeCost = grandTotalCost;
        cumulativeProfit = grandTotalProfit;
        cumulativeReceivable = grandTotalReceivable;
        cumulativePhaiThuKhachHang = grandTotalPhaiThuKhachHang;
        cumulativePhaiThuBaoHiem = grandTotalPhaiThuBaoHiem;
        cumulativePhaiThuChuaPhanBen = grandTotalPhaiThuChuaPhanBen;
        cumulativePaid = grandTotalPaid;
        cumulativeBalance = grandTotalBalance;
        cumulativePaidCost = grandTotalPaidCost;
        cumulativeRemainingPayable = grandTotalRemainingPayable;
        cumulativePayable = grandTotalPayable;
      } else {
        const cumQb = baseQuery.clone();
        if (cumQb.expressionMap) {
          cumQb.expressionMap.selects = [];
        }
        cumQb
          .select('COALESCE("case"."doanh_thu", "gp"."doanh_thu", 0)', 'rev')
          .addSelect(`COALESCE(${CASE_COST_SQL}, 0)`, 'cost')
          .addSelect(`COALESCE(${CASE_PROFIT_SQL}, 0)`, 'profit')
          .addSelect('COALESCE("case"."tien_co_thue", 0)', 'receivable')
          .addSelect(
            getCaseColumnSelectExpr('phaiThuKhachHang') || '0',
            'phaiThuKhachHang',
          )
          .addSelect(
            getCaseColumnSelectExpr('phaiThuBaoHiem') || '0',
            'phaiThuBaoHiem',
          )
          .addSelect(CASE_DUE_UNASSIGNED_SQL, 'phaiThuChuaPhanBen')
          .addSelect(`COALESCE(${CASE_PAYABLE_SQL}, 0)`, 'payable')
          .addSelect(casePaidCostSql('case'), 'paidCost')
          .addSelect('COALESCE("case"."tien_da_thanh_toan", 0)', 'paid')
          .addSelect(
            'COALESCE("case"."tien_con_phai_thanh_toan", 0)',
            'balance',
          )
          .offset(0)
          .limit(currentPage * take);
        cumQb.skip?.(undefined);
        cumQb.take?.(undefined);
        // Cột tính dùng để sắp xếp đã bị xóa cùng danh sách select: chọn lại cho đúng thứ tự.
        if (sorts) applyCaseListSorts(cumQb, sorts);

        const cumRows = await cumQb.getRawMany();
        for (const r of cumRows) {
          cumulativeRevenue += Number(r.rev || 0);
          cumulativeCost += Number(r.cost || 0);
          cumulativeProfit += Number(r.profit || 0);
          cumulativeReceivable += Number(r.receivable || 0);
          cumulativePhaiThuKhachHang += Number(r.phaiThuKhachHang || 0);
          cumulativePhaiThuBaoHiem += Number(r.phaiThuBaoHiem || 0);
          cumulativePhaiThuChuaPhanBen += Number(r.phaiThuChuaPhanBen || 0);
          const rowPaidCost = Number(r.paidCost || 0);
          cumulativePaidCost += rowPaidCost;
          cumulativePayable += Number(r.payable || 0);
          cumulativeRemainingPayable += unpaidCost(
            Number(r.payable || 0),
            0,
            rowPaidCost,
          );
          cumulativePaid += Number(r.paid || 0);
          cumulativeBalance += Number(r.balance || 0);
        }
      }
    } catch (err) {
      this.logger.error('Failed to calculate case query totals', err);
    }

    await EntityCustomFieldsHelper.enrichMany(
      this.dataSource,
      'GARAGE_CASE',
      enrichedData,
    );

    return {
      data: enrichedData,
      pagination: {
        page: currentPage,
        pageSize: take,
        total,
      },
      totals: {
        grandTotalRevenue,
        grandTotalCost,
        grandTotalProfit,
        grandTotalReceivable,
        grandTotalPhaiThuKhachHang,
        grandTotalPhaiThuBaoHiem,
        grandTotalPhaiThuChuaPhanBen,
        grandTotalPaid,
        grandTotalBalance,
        grandTotalRemainingPayable,
        grandTotalPayable,
        cumulativeRevenue,
        cumulativeCost,
        cumulativeProfit,
        cumulativeReceivable,
        cumulativePhaiThuKhachHang,
        cumulativePhaiThuBaoHiem,
        cumulativePhaiThuChuaPhanBen,
        cumulativePaid,
        cumulativeBalance,
        cumulativeRemainingPayable,
        cumulativePayable,
      },
    };
  }

  /**
   * Lấy danh sách Distinct Options cho một cột vụ việc, hỗ trợ tìm kiếm phân tách `;` và exact `""`
   */
  async getCaseColumnOptions(params: CaseColumnOptionsParams) {
    const {
      branchId,
      column,
      search = '',
      page = 1,
      pageSize = 20,
      filtersStr,
    } = params;

    const selectExpr = getCaseColumnSelectExpr(column);
    if (!selectExpr) {
      return { items: [], total: 0, page: 1, totalPages: 0 };
    }

    const safePage = Math.max(parseInt(String(page), 10) || 1, 1);
    const safePageSize = Math.max(parseInt(String(pageSize), 10) || 20, 1);

    if (column === 'caseCode' || column === 'soChungTu') {
      const query = this.caseRepo
        .createQueryBuilder('case')
        .leftJoin(
          KgaraGrossProfit,
          'gp',
          'gp.hdPhieuDichVuId = case.hdPhieuDichVuId OR gp.vuViecCode = case.soChungTu',
        )
        .select('"case"."so_chung_tu"', 'value')
        .addSelect('MAX("case"."bien_so_xe")', 'extra');

      if (branchId) {
        query.andWhere('case.branchExternalId = :branchId', { branchId });
      }

      query.andWhere('case.kgaraDeletedAt IS NULL');
      query.andWhere('"case"."so_chung_tu" IS NOT NULL');
      query.andWhere('"case"."so_chung_tu" != \'\'');

      applyCaseOptionFilters(query, column, filtersStr);

      if (search) {
        const cleanSearch = search
          .split(';')
          .map((part) => normalizePlate(part))
          .join(';');
        query.andWhere(
          new Brackets((sqb) => {
            applyMultiKeywordMultiFieldFilter(
              sqb,
              ['"case"."so_chung_tu"', '"case"."bien_so_xe"'],
              search,
              'opt_case_search',
            );
            if (
              cleanSearch &&
              cleanSearch.toLowerCase() !== search.toLowerCase()
            ) {
              sqb.orWhere(
                new Brackets((innerSqb) => {
                  applyMultiKeywordFilter(
                    innerSqb,
                    normalizedPlateSql('"case"."bien_so_xe"'),
                    cleanSearch,
                    'opt_case_search_clean',
                  );
                }),
              );
            }
          }),
        );
      }

      query.groupBy('"case"."so_chung_tu"');
      query.orderBy('value', 'ASC');

      const countQb = query.clone();
      if (countQb.expressionMap) {
        countQb.expressionMap.orderBys = {};
        countQb.expressionMap.groupBys = [];
      }
      countQb.offset?.(undefined);
      countQb.limit?.(undefined);
      const totalRaw = await countQb
        .select('COUNT(DISTINCT "case"."so_chung_tu")', 'cnt')
        .getRawOne();
      const total = parseInt(totalRaw?.cnt || '0', 10);

      const raw = await query
        .offset((safePage - 1) * safePageSize)
        .limit(safePageSize)
        .getRawMany();

      return {
        items: raw.map((r) => {
          const val = String(r.value || '').trim();
          const extra = r.extra ? String(r.extra).trim() : '';
          return {
            value: val,
            label: extra ? `${val} (${extra})` : val,
          };
        }),
        total,
        page: safePage,
        totalPages: Math.ceil(total / safePageSize),
      };
    }

    const query = this.caseRepo
      .createQueryBuilder('case')
      .leftJoin('case.category', 'cat')
      .leftJoin(
        KgaraGrossProfit,
        'gp',
        'gp.hdPhieuDichVuId = case.hdPhieuDichVuId OR gp.vuViecCode = case.soChungTu',
      )
      .select(`DISTINCT ${selectExpr}`, 'value');

    if (branchId) {
      query.andWhere('case.branchExternalId = :branchId', { branchId });
    }

    query.andWhere('case.kgaraDeletedAt IS NULL');
    query.andWhere(`${selectExpr} IS NOT NULL`);
    query.andWhere(`CAST(${selectExpr} AS TEXT) != ''`);

    applyCaseOptionFilters(query, column, filtersStr);

    if (search) {
      if (KGARA_CASE_NUMERIC_COLUMNS.has(column)) {
        applyNumberSearchFilter(query, selectExpr, search, 'opt_search');
      } else {
        applyMultiKeywordFilter(
          query,
          `CAST(${selectExpr} AS TEXT)`,
          search,
          'opt_search',
        );
      }
    }

    query.orderBy('value', 'ASC');

    const totalRaw = await query
      .clone()
      .orderBy()
      .select(`COUNT(DISTINCT ${selectExpr})`, 'cnt')
      .getRawOne();

    const total = parseInt(totalRaw?.cnt || '0', 10);

    const raw = await query
      .offset((safePage - 1) * safePageSize)
      .limit(safePageSize)
      .getRawMany();

    return {
      items: raw.map((r) => String(r.value)).filter(Boolean),
      total,
      page: safePage,
      totalPages: Math.ceil(total / safePageSize),
    };
  }

  /**
   * Báo cáo lợi nhuận gộp theo vụ việc
   */
  async getGrossProfitReport(params: GrossProfitReportParams) {
    const { branchId, from, to } = params;

    const query = this.grossProfitRepo
      .createQueryBuilder('gp')
      .leftJoinAndMapOne(
        'gp.caseData',
        KgaraCase,
        'case',
        'case.soChungTu = gp.vuViecCode',
      );

    if (branchId) {
      query.andWhere('gp.branchExternalId = :branchId', { branchId });
    }

    if (from) {
      query.andWhere('gp.reportFrom >= :from', { from });
    }
    if (to) {
      query.andWhere('gp.reportTo <= :to', { to });
    }

    query
      .orderBy('case.ngayPhatSinh', 'DESC', 'NULLS LAST')
      .addOrderBy('gp.updatedAt', 'DESC');

    const results = await query.getMany();

    let totalRevenue = 0;
    let totalCost = 0;
    let totalProfit = 0;

    const items = results.map((gp) => {
      const rev = Number(gp.doanhThu) || 0;
      const cost = Number(gp.chiPhi) || 0;
      const profit = Number(gp.loiNhuan) || 0;

      totalRevenue += rev;
      totalCost += cost;
      totalProfit += profit;

      return {
        id: gp.id,
        createdAt: gp.createdAt,
        updatedAt: gp.updatedAt,
        DoanhThu: rev,
        ChiPhi: cost,
        LoiNhuan: profit,
        VuViecCode: gp.vuViecCode,
        VuViecName: gp.vuViecName,
        TenKhachHang: gp.tenKhachHang,
        VuViecID: gp.hdPhieuDichVuId,
        caseData: (gp as any).caseData,
        ...(gp.rawData as object),
      };
    });

    return {
      results: {
        TongCong: {
          DoanhThu: totalRevenue,
          ChiPhi: totalCost,
          LaiGop: totalProfit,
        },
        Groups: [
          {
            Items: items,
          },
        ],
      },
    };
  }
}
