import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { KgaraCase } from '../entities/kgara_case.entity';
import { KgaraGrossProfit } from '../entities/kgara_gross_profit.entity';
import {
  DASHBOARD_COST_SQL,
  DASHBOARD_PROFIT_SQL,
} from '../helpers/kgara-case-money-sql.helper';
import {
  costPaidRate,
  addCostBuckets,
  debtTrackedCost,
  DEBT_TRACKED_PAID_SQL,
  DEBT_TRACKED_SQL,
  emptyCostBuckets,
  loadCommissionBuckets,
  unpaidCost,
} from '../helpers/garage-dashboard-payable.helper';
import { KgaraCaseSettlement } from '../entities/kgara_case_settlement.entity';
import { format, subMonths } from 'date-fns';
import {
  GARAGE_FUNNEL_CLASSIFICATION_KEY_SQL,
  GARAGE_VEHICLE_COUNT_SQL,
  GarageFunnelGroup,
  buildGarageFunnelSelects,
  garageFunnelGroupKeys,
} from '../helpers/garage-dashboard-funnel.sql';

@Injectable()
export class GarageDashboardStatsService {
  private readonly logger = new Logger(GarageDashboardStatsService.name);

  constructor(
    @InjectRepository(KgaraCase)
    private readonly caseRepo: Repository<KgaraCase>,
    @InjectRepository(KgaraCaseSettlement)
    private readonly settlementRepo: Repository<KgaraCaseSettlement>,
  ) {}

  /**
   * 1. Lấy biểu đồ xu hướng theo tháng (Doanh thu, Giá vốn, Lợi nhuận gộp, Tiến độ thu tiền, Tiến độ trả tiền & Phân bổ trạng thái theo từng tháng)
   * Chỉ tính các vụ việc ĐÃ CÓ ngày hoàn thành công việc (ngay_hoan_thanh_cong_viec IS NOT NULL).
   */
  async getDashboardStats(dateFrom?: string, dateTo?: string) {
    const qb = this.caseRepo
      .createQueryBuilder('c')
      .leftJoin(
        KgaraGrossProfit,
        'gp',
        'gp.hd_phieu_dich_vu_id = c.hd_phieu_dich_vu_id OR gp.vu_viec_code = c.so_chung_tu',
      )
      .select("TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')", 'month')
      .addSelect(
        'SUM(COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0))',
        'revenue',
      )
      .addSelect(`SUM(${DASHBOARD_COST_SQL})`, 'cost')
      .addSelect(`SUM(${DASHBOARD_PROFIT_SQL})`, 'profit')
      .addSelect(DEBT_TRACKED_PAID_SQL, 'paid')
      .addSelect(
        'SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)',
        'receivable',
      )
      .addSelect(
        'SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)',
        'tienCoThue',
      )
      .addSelect(
        'SUM(CASE WHEN c.exclude_from_debt = true THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)',
        'excludedDebtAmount',
      )
      .addSelect(
        'COUNT(CASE WHEN c.exclude_from_debt = true THEN c.id END)',
        'excludedDebtCaseCount',
      )
      .addSelect(
        `SUM(CASE WHEN c.exclude_from_debt = true THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'excludedDebtCost',
      )
      .addSelect('COUNT(c.id)', 'caseCount')
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueWithInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueNoInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidWithInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidNoInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableWithInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableNoInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueWithInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueNoInvoice',
      )
      .addSelect(
        `SUM(CASE WHEN (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costWithInvoice',
      )
      .addSelect(
        `SUM(CASE WHEN NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costNoInvoice',
      )
      .addSelect(
        "COUNT(CASE WHEN (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN c.id END)",
        'caseCountWithInvoice',
      )
      .addSelect(
        "COUNT(CASE WHEN NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN c.id END)",
        'caseCountNoInvoice',
      )
      // Classification Breakdowns: Sửa chữa chung
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableWithInvoiceSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableNoInvoiceSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueSuaChuaChung',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costSuaChuaChung',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costWithInvoiceSuaChuaChung',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costNoInvoiceSuaChuaChung',
      )
      .addSelect(
        "COUNT(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' THEN c.id END)",
        'caseCountSuaChuaChung',
      )
      // Classification Breakdowns: Ký gửi / Nội bộ
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableWithInvoiceKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableNoInvoiceKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueKyGuiNoiBo',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costKyGuiNoiBo',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costWithInvoiceKyGuiNoiBo',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costNoInvoiceKyGuiNoiBo',
      )
      .addSelect(
        "COUNT(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN c.id END)",
        'caseCountKyGuiNoiBo',
      )
      // Classification Breakdowns: OJ Ngoài
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableWithInvoiceOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableNoInvoiceOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueOj',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costOj',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costWithInvoiceOj',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costNoInvoiceOj',
      )
      .addSelect(
        "COUNT(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN c.id END)",
        'caseCountOj',
      )
      // Classification Breakdowns: Khác / Chưa phân loại
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_co_thue, 0) ELSE 0 END)",
        'tienCoThueOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_da_thanh_toan, 0) ELSE 0 END)",
        'paidOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.exclude_from_debt IS NOT TRUE) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.exclude_from_debt IS NOT TRUE) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableWithInvoiceOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.exclude_from_debt IS NOT TRUE) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN COALESCE(c.tien_con_phai_thanh_toan, 0) ELSE 0 END)",
        'receivableNoInvoiceOther',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI') THEN COALESCE(gp.doanh_thu, c.doanh_thu, c.tien_co_thue, 0) ELSE 0 END)",
        'revenueOther',
      )
      .addSelect(
        `SUM(CASE WHEN c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI') THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costOther',
      )
      .addSelect(
        `SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costWithInvoiceOther',
      )
      .addSelect(
        `SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN ${DASHBOARD_COST_SQL} ELSE 0 END)`,
        'costNoInvoiceOther',
      )
      .addSelect(
        "COUNT(CASE WHEN c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI') THEN c.id END)",
        'caseCountOther',
      )
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
      .andWhere('c.ngay_hoan_thanh_cong_viec IS NOT NULL');

    if (dateFrom) {
      qb.andWhere('c.ngay_hoan_thanh_cong_viec >= :dateFrom', {
        dateFrom,
      });
    }
    if (dateTo) {
      const effectiveDateTo =
        dateTo.length === 10 ? `${dateTo} 23:59:59.999` : dateTo;
      qb.andWhere('c.ngay_hoan_thanh_cong_viec <= :dateTo', {
        dateTo: effectiveDateTo,
      });
    }

    const commissionByMonth = await loadCommissionBuckets(qb);

    qb.groupBy("TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')");
    qb.orderBy('month', 'ASC');

    const result = await qb.getRawMany();

    // 1.1 Truy vấn dòng tiền chi trả chi phí (settlement_type = 'PAYMENT') theo tháng
    const costSettlementsQb = this.settlementRepo
      .createQueryBuilder('s')
      .innerJoin(KgaraCase, 'c', 'c.id = s.case_id')
      .select("TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')", 'month')
      .addSelect('SUM(s.amount)', 'totalPaidCost')
      .addSelect(
        "SUM(CASE WHEN (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostWithInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostNoInvoice',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' THEN s.amount ELSE 0 END)",
        'paidCostSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostWithInvoiceSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification = 'SUA_CHUA_CHUNG' AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostNoInvoiceSuaChuaChung',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN s.amount ELSE 0 END)",
        'paidCostKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostWithInvoiceKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostNoInvoiceKyGuiNoiBo',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN s.amount ELSE 0 END)",
        'paidCostOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostWithInvoiceOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IN ('OJ', 'OJ_NGOAI') AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostNoInvoiceOj',
      )
      .addSelect(
        "SUM(CASE WHEN c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI') THEN s.amount ELSE 0 END)",
        'paidCostOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostWithInvoiceOther',
      )
      .addSelect(
        "SUM(CASE WHEN (c.classification IS NULL OR c.classification NOT IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO', 'SUA_CHUA_CHUNG', 'OJ', 'OJ_NGOAI')) AND NOT (c.raw_data->>'TienThueKH' IS NOT NULL AND (c.raw_data->>'TienThueKH') ~ '^[0-9.]+$' AND (c.raw_data->>'TienThueKH')::numeric > 0) THEN s.amount ELSE 0 END)",
        'paidCostNoInvoiceOther',
      )
      .where("s.settlement_type = 'PAYMENT'")
      .andWhere(DEBT_TRACKED_SQL)
      .andWhere('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('c.ngay_hoan_thanh_cong_viec IS NOT NULL');

    if (dateFrom) {
      costSettlementsQb.andWhere('c.ngay_hoan_thanh_cong_viec >= :dateFrom', {
        dateFrom,
      });
    }
    if (dateTo) {
      const effectiveDateTo =
        dateTo.length === 10 ? `${dateTo} 23:59:59.999` : dateTo;
      costSettlementsQb.andWhere('c.ngay_hoan_thanh_cong_viec <= :dateTo', {
        dateTo: effectiveDateTo,
      });
    }

    costSettlementsQb.groupBy(
      "TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')",
    );
    const rawPaidCost = await costSettlementsQb.getRawMany();
    const paidCostMap = Object.fromEntries(
      rawPaidCost.map((r) => [
        r.month,
        {
          total: Number(r.totalPaidCost) || 0,
          withInvoice: Number(r.paidCostWithInvoice) || 0,
          noInvoice: Number(r.paidCostNoInvoice) || 0,
          suaChuaChung: Number(r.paidCostSuaChuaChung) || 0,
          suaChuaChungWithInvoice:
            Number(r.paidCostWithInvoiceSuaChuaChung) || 0,
          suaChuaChungNoInvoice: Number(r.paidCostNoInvoiceSuaChuaChung) || 0,
          kyGuiNoiBo: Number(r.paidCostKyGuiNoiBo) || 0,
          kyGuiNoiBoWithInvoice: Number(r.paidCostWithInvoiceKyGuiNoiBo) || 0,
          kyGuiNoiBoNoInvoice: Number(r.paidCostNoInvoiceKyGuiNoiBo) || 0,
          oj: Number(r.paidCostOj) || 0,
          ojWithInvoice: Number(r.paidCostWithInvoiceOj) || 0,
          ojNoInvoice: Number(r.paidCostNoInvoiceOj) || 0,
          other: Number(r.paidCostOther) || 0,
          otherWithInvoice: Number(r.paidCostWithInvoiceOther) || 0,
          otherNoInvoice: Number(r.paidCostNoInvoiceOther) || 0,
        },
      ]),
    );

    const trend = result.map((r) => {
      const rev = Number(r.revenue) || 0;
      const cost = Number(r.cost) || 0;
      const profit = Number(r.profit) || 0;
      const paid = Number(r.paid) || 0;
      const receivable = Number(r.receivable) || 0;
      const tienCoThue = Number(r.tienCoThue) || 0;
      const totalBilled =
        tienCoThue > 0
          ? tienCoThue
          : paid + receivable > 0
            ? paid + receivable
            : rev;
      const collectionRate =
        totalBilled > 0
          ? Math.min(100, Math.round((paid / totalBilled) * 1000) / 10)
          : 0;

      const paidCostInfo = addCostBuckets(
        paidCostMap[r.month],
        commissionByMonth.paid[r.month],
      );
      const paidCost = paidCostInfo.total;
      const general = commissionByMonth.general[r.month] ?? emptyCostBuckets();
      // Phải trả, tỷ lệ chi chỉ tính vụ có theo dõi công nợ; cột chi phí vẫn đủ (cho lãi gộp).
      const debtCost = debtTrackedCost(cost, Number(r.excludedDebtCost) || 0);
      const payableCost = unpaidCost(debtCost, general.total, paidCost);
      const costPaymentRate = costPaidRate(debtCost, general.total, paidCost);

      // Invoice / Non-invoice breakdowns for Receivables
      const tienCoThueWithInvoice = Number(r.tienCoThueWithInvoice) || 0;
      const tienCoThueNoInvoice = Number(r.tienCoThueNoInvoice) || 0;
      const paidWithInvoice = Number(r.paidWithInvoice) || 0;
      const paidNoInvoice = Number(r.paidNoInvoice) || 0;
      const receivableWithInvoice = Number(r.receivableWithInvoice) || 0;
      const receivableNoInvoice = Number(r.receivableNoInvoice) || 0;
      const revenueWithInvoice = Number(r.revenueWithInvoice) || 0;
      const revenueNoInvoice = Number(r.revenueNoInvoice) || 0;

      const billedWithInvoice =
        tienCoThueWithInvoice > 0
          ? tienCoThueWithInvoice
          : paidWithInvoice + receivableWithInvoice > 0
            ? paidWithInvoice + receivableWithInvoice
            : revenueWithInvoice;
      const billedNoInvoice =
        tienCoThueNoInvoice > 0
          ? tienCoThueNoInvoice
          : paidNoInvoice + receivableNoInvoice > 0
            ? paidNoInvoice + receivableNoInvoice
            : revenueNoInvoice;

      const rateWithInvoice =
        billedWithInvoice > 0
          ? Math.min(
              100,
              Math.round((paidWithInvoice / billedWithInvoice) * 1000) / 10,
            )
          : 0;
      const rateNoInvoice =
        billedNoInvoice > 0
          ? Math.min(
              100,
              Math.round((paidNoInvoice / billedNoInvoice) * 1000) / 10,
            )
          : 0;

      // Invoice / Non-invoice breakdowns for Payables
      const costWithInvoice = Number(r.costWithInvoice) || 0;
      const costNoInvoice = Number(r.costNoInvoice) || 0;
      const paidCostWithInvoice = paidCostInfo.withInvoice;
      const paidCostNoInvoice = paidCostInfo.noInvoice;
      const payableCostWithInvoice = unpaidCost(
        costWithInvoice,
        general.withInvoice,
        paidCostWithInvoice,
      );
      const payableCostNoInvoice = unpaidCost(
        costNoInvoice,
        general.noInvoice,
        paidCostNoInvoice,
      );
      const costRateWithInvoice = costPaidRate(
        costWithInvoice,
        general.withInvoice,
        paidCostWithInvoice,
      );
      const costRateNoInvoice = costPaidRate(
        costNoInvoice,
        general.noInvoice,
        paidCostNoInvoice,
      );

      // ── Classification Breakdowns ──
      // 1. Sửa chữa chung
      const tcSuaChuaChung = Number(r.tienCoThueSuaChuaChung) || 0;
      const pSuaChuaChung = Number(r.paidSuaChuaChung) || 0;
      const recSuaChuaChung = Number(r.receivableSuaChuaChung) || 0;
      const recWithInvoiceScc =
        Number(r.receivableWithInvoiceSuaChuaChung) || 0;
      const recNoInvoiceScc = Number(r.receivableNoInvoiceSuaChuaChung) || 0;
      const revSuaChuaChung = Number(r.revenueSuaChuaChung) || 0;
      const billedSuaChuaChung =
        tcSuaChuaChung > 0
          ? tcSuaChuaChung
          : pSuaChuaChung + recSuaChuaChung > 0
            ? pSuaChuaChung + recSuaChuaChung
            : revSuaChuaChung;
      const rateSuaChuaChung =
        billedSuaChuaChung > 0
          ? Math.min(
              100,
              Math.round((pSuaChuaChung / billedSuaChuaChung) * 1000) / 10,
            )
          : 0;
      const costSuaChuaChung = Number(r.costSuaChuaChung) || 0;
      const costWithInvoiceScc = Number(r.costWithInvoiceSuaChuaChung) || 0;
      const costNoInvoiceScc = Number(r.costNoInvoiceSuaChuaChung) || 0;
      const paidCostSuaChuaChung = paidCostInfo.suaChuaChung;
      const paidCostWithInvoiceScc = paidCostInfo.suaChuaChungWithInvoice || 0;
      const paidCostNoInvoiceScc = paidCostInfo.suaChuaChungNoInvoice || 0;
      const payableCostSuaChuaChung = unpaidCost(
        costSuaChuaChung,
        general.suaChuaChung,
        paidCostSuaChuaChung,
      );
      const payableCostWithInvoiceScc = unpaidCost(
        costWithInvoiceScc,
        general.suaChuaChungWithInvoice,
        paidCostWithInvoiceScc,
      );
      const payableCostNoInvoiceScc = unpaidCost(
        costNoInvoiceScc,
        general.suaChuaChungNoInvoice,
        paidCostNoInvoiceScc,
      );
      const costRateSuaChuaChung = costPaidRate(
        costSuaChuaChung,
        general.suaChuaChung,
        paidCostSuaChuaChung,
      );

      // 2. Ký gửi / Nội bộ
      const tcKyGuiNoiBo = Number(r.tienCoThueKyGuiNoiBo) || 0;
      const pKyGuiNoiBo = Number(r.paidKyGuiNoiBo) || 0;
      const recKyGuiNoiBo = Number(r.receivableKyGuiNoiBo) || 0;
      const recWithInvoiceKgNb = Number(r.receivableWithInvoiceKyGuiNoiBo) || 0;
      const recNoInvoiceKgNb = Number(r.receivableNoInvoiceKyGuiNoiBo) || 0;
      const revKyGuiNoiBo = Number(r.revenueKyGuiNoiBo) || 0;
      const billedKyGuiNoiBo =
        tcKyGuiNoiBo > 0
          ? tcKyGuiNoiBo
          : pKyGuiNoiBo + recKyGuiNoiBo > 0
            ? pKyGuiNoiBo + recKyGuiNoiBo
            : revKyGuiNoiBo;
      const rateKyGuiNoiBo =
        billedKyGuiNoiBo > 0
          ? Math.min(
              100,
              Math.round((pKyGuiNoiBo / billedKyGuiNoiBo) * 1000) / 10,
            )
          : 0;
      const costKyGuiNoiBo = Number(r.costKyGuiNoiBo) || 0;
      const costWithInvoiceKgNb = Number(r.costWithInvoiceKyGuiNoiBo) || 0;
      const costNoInvoiceKgNb = Number(r.costNoInvoiceKyGuiNoiBo) || 0;
      const paidCostKyGuiNoiBo = paidCostInfo.kyGuiNoiBo;
      const paidCostWithInvoiceKgNb = paidCostInfo.kyGuiNoiBoWithInvoice || 0;
      const paidCostNoInvoiceKgNb = paidCostInfo.kyGuiNoiBoNoInvoice || 0;
      const payableCostKyGuiNoiBo = unpaidCost(
        costKyGuiNoiBo,
        general.kyGuiNoiBo,
        paidCostKyGuiNoiBo,
      );
      const payableCostWithInvoiceKgNb = unpaidCost(
        costWithInvoiceKgNb,
        general.kyGuiNoiBoWithInvoice,
        paidCostWithInvoiceKgNb,
      );
      const payableCostNoInvoiceKgNb = unpaidCost(
        costNoInvoiceKgNb,
        general.kyGuiNoiBoNoInvoice,
        paidCostNoInvoiceKgNb,
      );
      const costRateKyGuiNoiBo = costPaidRate(
        costKyGuiNoiBo,
        general.kyGuiNoiBo,
        paidCostKyGuiNoiBo,
      );

      // 3. OJ Ngoài
      const tcOj = Number(r.tienCoThueOj) || 0;
      const pOj = Number(r.paidOj) || 0;
      const recOj = Number(r.receivableOj) || 0;
      const recWithInvoiceOj = Number(r.receivableWithInvoiceOj) || 0;
      const recNoInvoiceOj = Number(r.receivableNoInvoiceOj) || 0;
      const revOj = Number(r.revenueOj) || 0;
      const billedOj = tcOj > 0 ? tcOj : pOj + recOj > 0 ? pOj + recOj : revOj;
      const rateOj =
        billedOj > 0
          ? Math.min(100, Math.round((pOj / billedOj) * 1000) / 10)
          : 0;
      const costOj = Number(r.costOj) || 0;
      const costWithInvoiceOj = Number(r.costWithInvoiceOj) || 0;
      const costNoInvoiceOj = Number(r.costNoInvoiceOj) || 0;
      const paidCostOj = paidCostInfo.oj;
      const paidCostWithInvoiceOj = paidCostInfo.ojWithInvoice || 0;
      const paidCostNoInvoiceOj = paidCostInfo.ojNoInvoice || 0;
      const payableCostOj = unpaidCost(costOj, general.oj, paidCostOj);
      const payableCostWithInvoiceOj = unpaidCost(
        costWithInvoiceOj,
        general.ojWithInvoice,
        paidCostWithInvoiceOj,
      );
      const payableCostNoInvoiceOj = unpaidCost(
        costNoInvoiceOj,
        general.ojNoInvoice,
        paidCostNoInvoiceOj,
      );
      const costRateOj = costPaidRate(costOj, general.oj, paidCostOj);

      // 4. Khác / Chưa phân loại
      const tcOther = Number(r.tienCoThueOther) || 0;
      const pOther = Number(r.paidOther) || 0;
      const recOther = Number(r.receivableOther) || 0;
      const recWithInvoiceOther = Number(r.receivableWithInvoiceOther) || 0;
      const recNoInvoiceOther = Number(r.receivableNoInvoiceOther) || 0;
      const revOther = Number(r.revenueOther) || 0;
      const billedOther =
        tcOther > 0
          ? tcOther
          : pOther + recOther > 0
            ? pOther + recOther
            : revOther;
      const rateOther =
        billedOther > 0
          ? Math.min(100, Math.round((pOther / billedOther) * 1000) / 10)
          : 0;
      const costOther = Number(r.costOther) || 0;
      const costWithInvoiceOther = Number(r.costWithInvoiceOther) || 0;
      const costNoInvoiceOther = Number(r.costNoInvoiceOther) || 0;
      const paidCostOther = paidCostInfo.other;
      const paidCostWithInvoiceOther = paidCostInfo.otherWithInvoice || 0;
      const paidCostNoInvoiceOther = paidCostInfo.otherNoInvoice || 0;
      const payableCostOther = unpaidCost(
        costOther,
        general.other,
        paidCostOther,
      );
      const payableCostWithInvoiceOther = unpaidCost(
        costWithInvoiceOther,
        general.otherWithInvoice,
        paidCostWithInvoiceOther,
      );
      const payableCostNoInvoiceOther = unpaidCost(
        costNoInvoiceOther,
        general.otherNoInvoice,
        paidCostNoInvoiceOther,
      );
      const costRateOther = costPaidRate(
        costOther,
        general.other,
        paidCostOther,
      );

      return {
        label: r.month,
        revenue: rev,
        cost: cost,
        profit: profit,
        margin: rev > 0 ? (profit / rev) * 100 : 0,
        paid,
        receivable,
        tienCoThue,
        totalBilled,
        collectionRate,
        paidCost,
        payableCost,
        generalCommissionCost: general.total,
        costPaymentRate,
        collectionRateDiff: 0,
        costPaymentRateDiff: 0,
        caseCount: Number(r.caseCount) || 0,
        excludedDebtAmount: Number(r.excludedDebtAmount) || 0,
        excludedDebtCaseCount: Number(r.excludedDebtCaseCount) || 0,
        excludedDebtCost: Number(r.excludedDebtCost) || 0,
        // Invoice breakdowns
        caseCountWithInvoice: Number(r.caseCountWithInvoice) || 0,
        caseCountNoInvoice: Number(r.caseCountNoInvoice) || 0,
        billedWithInvoice,
        paidWithInvoice,
        receivableWithInvoice,
        rateWithInvoice,
        billedNoInvoice,
        paidNoInvoice,
        receivableNoInvoice,
        rateNoInvoice,
        costWithInvoice,
        paidCostWithInvoice,
        payableCostWithInvoice,
        costRateWithInvoice,
        costNoInvoice,
        paidCostNoInvoice,
        payableCostNoInvoice,
        costRateNoInvoice,

        // Classification breakdowns: Sửa chữa chung
        caseCountSuaChuaChung: Number(r.caseCountSuaChuaChung) || 0,
        billedSuaChuaChung,
        paidSuaChuaChung: pSuaChuaChung,
        receivableSuaChuaChung: recSuaChuaChung,
        receivableWithInvoiceSuaChuaChung: recWithInvoiceScc,
        receivableNoInvoiceSuaChuaChung: recNoInvoiceScc,
        rateSuaChuaChung,
        costSuaChuaChung,
        paidCostSuaChuaChung,
        payableCostSuaChuaChung,
        payableCostWithInvoiceSuaChuaChung: payableCostWithInvoiceScc,
        payableCostNoInvoiceSuaChuaChung: payableCostNoInvoiceScc,
        costRateSuaChuaChung,

        // Classification breakdowns: Ký gửi / Nội bộ
        caseCountKyGuiNoiBo: Number(r.caseCountKyGuiNoiBo) || 0,
        billedKyGuiNoiBo,
        paidKyGuiNoiBo: pKyGuiNoiBo,
        receivableKyGuiNoiBo: recKyGuiNoiBo,
        receivableWithInvoiceKyGuiNoiBo: recWithInvoiceKgNb,
        receivableNoInvoiceKyGuiNoiBo: recNoInvoiceKgNb,
        rateKyGuiNoiBo,
        costKyGuiNoiBo,
        paidCostKyGuiNoiBo,
        payableCostKyGuiNoiBo,
        payableCostWithInvoiceKyGuiNoiBo: payableCostWithInvoiceKgNb,
        payableCostNoInvoiceKyGuiNoiBo: payableCostNoInvoiceKgNb,
        costRateKyGuiNoiBo,

        // Classification breakdowns: OJ Ngoài
        caseCountOj: Number(r.caseCountOj) || 0,
        billedOj,
        paidOj: pOj,
        receivableOj: recOj,
        receivableWithInvoiceOj: recWithInvoiceOj,
        receivableNoInvoiceOj: recNoInvoiceOj,
        rateOj,
        costOj,
        paidCostOj,
        payableCostOj,
        payableCostWithInvoiceOj: payableCostWithInvoiceOj,
        payableCostNoInvoiceOj: payableCostNoInvoiceOj,
        costRateOj,

        // Classification breakdowns: Khác / Chưa phân loại
        caseCountOther: Number(r.caseCountOther) || 0,
        billedOther,
        paidOther: pOther,
        receivableOther: recOther,
        receivableWithInvoiceOther: recWithInvoiceOther,
        receivableNoInvoiceOther: recNoInvoiceOther,
        rateOther,
        costOther,
        paidCostOther,
        payableCostOther,
        payableCostWithInvoiceOther: payableCostWithInvoiceOther,
        payableCostNoInvoiceOther: payableCostNoInvoiceOther,
        costRateOther,
      };
    });

    // Tính biến động MoM (Month-over-Month) so với tháng liền kề trước đó
    for (let i = 0; i < trend.length; i++) {
      if (i > 0) {
        trend[i].collectionRateDiff =
          Math.round(
            (trend[i].collectionRate - trend[i - 1].collectionRate) * 10,
          ) / 10;
        trend[i].costPaymentRateDiff =
          Math.round(
            (trend[i].costPaymentRate - trend[i - 1].costPaymentRate) * 10,
          ) / 10;
      }
    }

    // 1.2 Tổng quan Tiến độ thu tiền Khách hàng (Collection Summary - Chỉ tính từ tháng 07/2026 như /garage-customers)
    const effectiveCollectionTrend = trend.filter((t) =>
      dateFrom ? true : t.label >= '2026-07',
    );
    const totalRevenue = effectiveCollectionTrend.reduce(
      (sum, t) => sum + t.revenue,
      0,
    );
    const totalPaid = effectiveCollectionTrend.reduce(
      (sum, t) => sum + t.paid,
      0,
    );
    const totalReceivable = effectiveCollectionTrend.reduce(
      (sum, t) => sum + t.receivable,
      0,
    );
    const totalTienCoThue = effectiveCollectionTrend.reduce(
      (sum, t) => sum + (t.tienCoThue || 0),
      0,
    );
    const totalBilled =
      totalTienCoThue > 0
        ? totalTienCoThue
        : totalPaid + totalReceivable > 0
          ? totalPaid + totalReceivable
          : totalRevenue;
    const overallCollectionRate =
      totalBilled > 0
        ? Math.min(100, Math.round((totalPaid / totalBilled) * 1000) / 10)
        : 0;

    const totalExcludedDebtAmount = effectiveCollectionTrend.reduce(
      (sum, t) => sum + (t.excludedDebtAmount || 0),
      0,
    );
    const totalExcludedDebtCaseCount = effectiveCollectionTrend.reduce(
      (sum, t) => sum + (t.excludedDebtCaseCount || 0),
      0,
    );
    const totalExcludedDebtCost = effectiveCollectionTrend.reduce(
      (sum, t) => sum + (t.excludedDebtCost || 0),
      0,
    );

    const collectionSummary = {
      totalBilled,
      totalTienCoThue,
      totalRevenue,
      totalPaid,
      totalReceivable,
      totalExcludedDebtAmount,
      totalExcludedDebtCaseCount,
      collectionRate: overallCollectionRate,
      baselineMonth: '2026-07',
    };

    // 1.3 Tổng quan Tiến độ trả tiền Nhà cung cấp / Chi phí (Cost Payment Summary - Chỉ tính từ tháng 07/2026)
    // Tổng chi phí của thanh tiến độ = chi phí thuộc công nợ (bỏ vụ không tính công nợ), cùng phạm vi đã chi.
    const totalCost = effectiveCollectionTrend.reduce(
      (sum, t) => sum + debtTrackedCost(t.cost, t.excludedDebtCost || 0),
      0,
    );
    const totalPaidCost = effectiveCollectionTrend.reduce(
      (sum, t) => sum + t.paidCost,
      0,
    );
    const totalGeneralCommission = effectiveCollectionTrend.reduce(
      (sum, t) => sum + t.generalCommissionCost,
      0,
    );
    const totalPayableCost = unpaidCost(
      totalCost,
      totalGeneralCommission,
      totalPaidCost,
    );
    const overallCostPaymentRate = costPaidRate(
      totalCost,
      totalGeneralCommission,
      totalPaidCost,
    );

    const costPaymentSummary = {
      totalCost,
      totalPaidCost,
      totalPayableCost,
      totalExcludedDebtCost,
      paymentRate: overallCostPaymentRate,
      baselineMonth: '2026-07',
    };

    // 1.4 Phân bổ Trạng thái Phiếu dịch vụ (LOẠI TRỪ HỦY) theo từng tháng trong 6 tháng gần nhất
    const sixMonthsAgo = format(subMonths(new Date(), 6), 'yyyy-MM-dd');
    const statusQb = this.caseRepo
      .createQueryBuilder('c')
      .select(
        "TO_CHAR(COALESCE(c.ngay_hoan_thanh_cong_viec, c.ngay_phat_sinh, c.created_at), 'YYYY-MM')",
        'month',
      )
      .addSelect('COALESCE(c.tinh_trang_dich_vu, 0)', 'statusCode')
      .addSelect(
        "COALESCE(NULLIF(c.ten_tinh_trang_dich_vu, ''), 'Khác')",
        'statusName',
      )
      .addSelect(GARAGE_VEHICLE_COUNT_SQL, 'count')
      .addSelect('SUM(COALESCE(c.tien_co_thue, 0))', 'revenue')
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
      .andWhere(
        'COALESCE(c.ngay_hoan_thanh_cong_viec, c.ngay_phat_sinh, c.created_at) >= :sixMonthsAgo',
        { sixMonthsAgo },
      )
      .groupBy('1, 2, 3')
      .orderBy('month', 'DESC')
      .addOrderBy('count', 'DESC');

    const rawStatus = await statusQb.getRawMany();

    // Tổng toàn kỳ theo trạng thái: distinct xe trên cả kỳ (không cộng dồn các tháng)
    const rawStatusOverall = await this.caseRepo
      .createQueryBuilder('c')
      .select('COALESCE(c.tinh_trang_dich_vu, 0)', 'statusCode')
      .addSelect(
        "COALESCE(NULLIF(c.ten_tinh_trang_dich_vu, ''), 'Khác')",
        'statusName',
      )
      .addSelect(GARAGE_VEHICLE_COUNT_SQL, 'count')
      .addSelect('SUM(COALESCE(c.tien_co_thue, 0))', 'revenue')
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
      .andWhere(
        'COALESCE(c.ngay_hoan_thanh_cong_viec, c.ngay_phat_sinh, c.created_at) >= :sixMonthsAgo',
        { sixMonthsAgo },
      )
      .groupBy('1, 2')
      .getRawMany();

    const statusDistributionByMonth: Record<string, any[]> = {};
    const statusTotalCountByMonth: Record<string, number> = {};
    const statusTotalRevenueByMonth: Record<string, number> = {};
    const overallStatusMap: Record<
      string,
      { statusCode: number; statusName: string; count: number; revenue: number }
    > = {};
    let totalStatusCount = 0;
    let totalStatusRevenue = 0;

    for (const s of rawStatus) {
      const m = s.month;
      const cnt = Number(s.count) || 0;
      const rev = Number(s.revenue) || 0;
      const statusCode = Number(s.statusCode) || 0;
      const statusName = s.statusName;

      if (!statusDistributionByMonth[m]) {
        statusDistributionByMonth[m] = [];
        statusTotalCountByMonth[m] = 0;
        statusTotalRevenueByMonth[m] = 0;
      }

      const existingInMonth = statusDistributionByMonth[m].find(
        (item) => item.statusName === statusName,
      );
      if (existingInMonth) {
        existingInMonth.count += cnt;
        existingInMonth.revenue += rev;
      } else {
        statusDistributionByMonth[m].push({
          statusCode,
          statusName,
          count: cnt,
          revenue: rev,
        });
      }
      statusTotalCountByMonth[m] += cnt;
      statusTotalRevenueByMonth[m] += rev;
    }

    for (const s of rawStatusOverall) {
      const cnt = Number(s.count) || 0;
      const rev = Number(s.revenue) || 0;
      const statusCode = Number(s.statusCode) || 0;
      const statusName = s.statusName;
      const key = statusName;
      if (!overallStatusMap[key]) {
        overallStatusMap[key] = {
          statusCode,
          statusName,
          count: 0,
          revenue: 0,
        };
      }
      overallStatusMap[key].count += cnt;
      overallStatusMap[key].revenue += rev;
      totalStatusCount += cnt;
      totalStatusRevenue += rev;
    }

    // Tính tỷ lệ % theo từng tháng
    for (const [m, items] of Object.entries(statusDistributionByMonth)) {
      const mCountTotal = statusTotalCountByMonth[m] || 1;
      const mRevTotal = statusTotalRevenueByMonth[m] || 1;
      for (const item of items) {
        item.percentage =
          Math.round(((item.count as number) / mCountTotal) * 1000) / 10;
        item.revenuePercentage =
          Math.round(((item.revenue as number) / mRevTotal) * 1000) / 10;
      }
    }

    // Tính tỷ lệ % tổng thể toàn kỳ 6 tháng
    const statusDistribution = Object.values(overallStatusMap)
      .map((s) => ({
        statusCode: s.statusCode,
        statusName: s.statusName,
        count: s.count,
        revenue: s.revenue,
        percentage:
          totalStatusCount > 0
            ? Math.round((s.count / totalStatusCount) * 1000) / 10
            : 0,
        revenuePercentage:
          totalStatusRevenue > 0
            ? Math.round((s.revenue / totalStatusRevenue) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.revenue - a.revenue);

    // 1.4.1 Phễu Chuyển đổi Dịch vụ (Conversion Funnel) theo 4 nhóm Phân loại ERP, đếm XE.
    // Tổng toàn kỳ và tổng từng tháng lấy từ truy vấn distinct riêng (không cộng dồn các dòng nhóm).
    const buildFunnelQb = (group: GarageFunnelGroup) => {
      const keys = garageFunnelGroupKeys(group);
      const selects = [...keys, ...buildGarageFunnelSelects()];
      const qb = this.caseRepo
        .createQueryBuilder('c')
        .select(selects[0].expr, selects[0].alias);
      for (const sel of selects.slice(1)) {
        qb.addSelect(sel.expr, sel.alias);
      }
      qb.where('c.kgara_deleted_at IS NULL')
        .andWhere('(c.exclude_from_reports IS NOT TRUE)')
        .andWhere(
          'COALESCE(c.ngay_hoan_thanh_cong_viec, c.ngay_phat_sinh, c.created_at) >= :sixMonthsAgo',
          { sixMonthsAgo },
        );
      if (keys.length > 0) {
        qb.groupBy(keys.map((_, i) => String(i + 1)).join(', '));
      }
      return qb;
    };

    const [
      rawFunnelByMonth,
      rawFunnelByMonthClass,
      rawFunnelByClass,
      rawFunnelTotal,
    ] = await Promise.all([
      buildFunnelQb('month').getRawMany(),
      buildFunnelQb('month-class').getRawMany(),
      buildFunnelQb('class').getRawMany(),
      buildFunnelQb('none').getRawOne(),
    ]);

    const buildFunnelObj = () => ({
      totalIntake: { count: 0, amount: 0 },
      quotation: { count: 0, amount: 0, rate: 0 },
      inProgress: { count: 0, amount: 0, rate: 0 },
      completed: { count: 0, amount: 0, rate: 0 },
      cancelled: { count: 0, amount: 0, rate: 0 },
      byClassification: {
        SUA_CHUA_CHUNG: {
          name: 'Sửa chữa chung',
          totalCount: 0,
          totalAmount: 0,
          quotationCount: 0,
          quotationAmount: 0,
          inProgressCount: 0,
          inProgressAmount: 0,
          completedCount: 0,
          completedAmount: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          completionRate: 0,
          cancellationRate: 0,
        },
        KY_GUI_NOI_BO: {
          name: 'Ký gửi / Nội bộ',
          totalCount: 0,
          totalAmount: 0,
          quotationCount: 0,
          quotationAmount: 0,
          inProgressCount: 0,
          inProgressAmount: 0,
          completedCount: 0,
          completedAmount: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          completionRate: 0,
          cancellationRate: 0,
        },
        OJ_NGOAI: {
          name: 'OJ Ngoài',
          totalCount: 0,
          totalAmount: 0,
          quotationCount: 0,
          quotationAmount: 0,
          inProgressCount: 0,
          inProgressAmount: 0,
          completedCount: 0,
          completedAmount: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          completionRate: 0,
          cancellationRate: 0,
        },
        KHAC: {
          name: 'Khác',
          totalCount: 0,
          totalAmount: 0,
          quotationCount: 0,
          quotationAmount: 0,
          inProgressCount: 0,
          inProgressAmount: 0,
          completedCount: 0,
          completedAmount: 0,
          cancelledCount: 0,
          cancelledAmount: 0,
          completionRate: 0,
          cancellationRate: 0,
        },
      } as Record<string, any>,
    });

    const conversionFunnel = buildFunnelObj();
    const conversionFunnelByMonth: Record<
      string,
      ReturnType<typeof buildFunnelObj>
    > = {};

    const fillFunnelTotals = (
      target: ReturnType<typeof buildFunnelObj>,
      f: any,
    ) => {
      target.totalIntake.count = Number(f.totalCount) || 0;
      target.totalIntake.amount = Number(f.totalAmount) || 0;
      target.quotation.count = Number(f.quotationCount) || 0;
      target.quotation.amount = Number(f.quotationAmount) || 0;
      target.inProgress.count = Number(f.inProgressCount) || 0;
      target.inProgress.amount = Number(f.inProgressAmount) || 0;
      target.completed.count = Number(f.completedCount) || 0;
      target.completed.amount = Number(f.completedAmount) || 0;
      target.cancelled.count = Number(f.cancelledCount) || 0;
      target.cancelled.amount = Number(f.cancelledAmount) || 0;
    };

    const fillFunnelClassification = (
      target: ReturnType<typeof buildFunnelObj>,
      f: any,
    ) => {
      const c = target.byClassification[f.classificationKey || 'KHAC'];
      if (!c) return;
      c.totalCount = Number(f.totalCount) || 0;
      c.totalAmount = Number(f.totalAmount) || 0;
      c.quotationCount = Number(f.quotationCount) || 0;
      c.quotationAmount = Number(f.quotationAmount) || 0;
      c.inProgressCount = Number(f.inProgressCount) || 0;
      c.inProgressAmount = Number(f.inProgressAmount) || 0;
      c.completedCount = Number(f.completedCount) || 0;
      c.completedAmount = Number(f.completedAmount) || 0;
      c.cancelledCount = Number(f.cancelledCount) || 0;
      c.cancelledAmount = Number(f.cancelledAmount) || 0;
    };

    if (rawFunnelTotal) fillFunnelTotals(conversionFunnel, rawFunnelTotal);
    for (const f of rawFunnelByClass)
      fillFunnelClassification(conversionFunnel, f);

    for (const f of rawFunnelByMonth) {
      conversionFunnelByMonth[f.month] = buildFunnelObj();
      fillFunnelTotals(conversionFunnelByMonth[f.month], f);
    }
    for (const f of rawFunnelByMonthClass) {
      if (!conversionFunnelByMonth[f.month]) {
        conversionFunnelByMonth[f.month] = buildFunnelObj();
      }
      fillFunnelClassification(conversionFunnelByMonth[f.month], f);
    }

    // Compute conversion rates
    const computeRates = (target: ReturnType<typeof buildFunnelObj>) => {
      const tot = target.totalIntake.count || 1;
      target.quotation.rate =
        Math.round((target.quotation.count / tot) * 1000) / 10;
      target.inProgress.rate =
        Math.round((target.inProgress.count / tot) * 1000) / 10;
      target.completed.rate =
        Math.round((target.completed.count / tot) * 1000) / 10;
      target.cancelled.rate =
        Math.round((target.cancelled.count / tot) * 1000) / 10;

      for (const c of Object.values(target.byClassification)) {
        const cTot = c.totalCount || 1;
        c.completionRate = Math.round((c.completedCount / cTot) * 1000) / 10;
        c.cancellationRate = Math.round((c.cancelledCount / cTot) * 1000) / 10;
      }
    };

    computeRates(conversionFunnel);
    for (const mFunnel of Object.values(conversionFunnelByMonth)) {
      computeRates(mFunnel);
    }

    // 1.5 Phân bổ Loại Nghiệp vụ (Classification Distribution) theo từng tháng trong 6 tháng gần nhất
    const classificationQb = this.caseRepo
      .createQueryBuilder('c')
      .select("TO_CHAR(c.ngay_hoan_thanh_cong_viec, 'YYYY-MM')", 'month')
      .addSelect(
        `CASE 
          WHEN c.classification = 'SUA_CHUA_CHUNG' THEN 'SUA_CHUA_CHUNG'
          WHEN c.classification IN ('KY_GUI_NOI_BO', 'KY_GUI', 'NOI_BO') THEN 'KY_GUI_NOI_BO'
          WHEN c.classification IN ('OJ', 'OJ_NGOAI') THEN 'OJ_NGOAI'
          ELSE 'KHAC'
        END`,
        'classificationKey',
      )
      .addSelect(GARAGE_VEHICLE_COUNT_SQL, 'count')
      .addSelect('SUM(COALESCE(c.tien_co_thue, 0))', 'revenue')
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
      .andWhere('c.ngay_hoan_thanh_cong_viec IS NOT NULL')
      .andWhere('c.ngay_hoan_thanh_cong_viec >= :sixMonthsAgo', {
        sixMonthsAgo,
      })
      .groupBy('1, 2')
      .orderBy('month', 'DESC')
      .addOrderBy('count', 'DESC');

    const rawClassification = await classificationQb.getRawMany();

    // Tổng toàn kỳ theo phân loại: distinct xe trên cả kỳ (không cộng dồn các tháng)
    const rawClassificationOverall = await this.caseRepo
      .createQueryBuilder('c')
      .select(GARAGE_FUNNEL_CLASSIFICATION_KEY_SQL, 'classificationKey')
      .addSelect(GARAGE_VEHICLE_COUNT_SQL, 'count')
      .addSelect('SUM(COALESCE(c.tien_co_thue, 0))', 'revenue')
      .where('c.kgara_deleted_at IS NULL')
      .andWhere('(c.exclude_from_reports IS NOT TRUE)')
      .andWhere('(c.tinh_trang_dich_vu IS NULL OR c.tinh_trang_dich_vu != 9)')
      .andWhere('c.ngay_hoan_thanh_cong_viec IS NOT NULL')
      .andWhere('c.ngay_hoan_thanh_cong_viec >= :sixMonthsAgo', {
        sixMonthsAgo,
      })
      .groupBy('1')
      .getRawMany();

    const classificationNames: Record<string, string> = {
      SUA_CHUA_CHUNG: 'Sửa chữa chung',
      KY_GUI_NOI_BO: 'Ký gửi / Nội bộ',
      OJ_NGOAI: 'OJ Ngoài',
      KHAC: 'Khác / Chưa phân loại',
    };

    const classificationDistributionByMonth: Record<string, any[]> = {};
    const classificationTotalCountByMonth: Record<string, number> = {};
    const classificationTotalRevenueByMonth: Record<string, number> = {};
    const overallClassificationMap: Record<
      string,
      {
        classificationKey: string;
        classificationName: string;
        count: number;
        revenue: number;
      }
    > = {};
    let totalClassificationCount = 0;
    let totalClassificationRevenue = 0;

    for (const item of rawClassification) {
      const m = item.month;
      const key = item.classificationKey || 'KHAC';
      const name = classificationNames[key] || 'Khác';
      const cnt = Number(item.count) || 0;
      const rev = Number(item.revenue) || 0;

      if (!classificationDistributionByMonth[m]) {
        classificationDistributionByMonth[m] = [];
        classificationTotalCountByMonth[m] = 0;
        classificationTotalRevenueByMonth[m] = 0;
      }

      classificationDistributionByMonth[m].push({
        classificationKey: key,
        classificationName: name,
        count: cnt,
        revenue: rev,
      });
      classificationTotalCountByMonth[m] += cnt;
      classificationTotalRevenueByMonth[m] += rev;
    }

    for (const item of rawClassificationOverall) {
      const key = item.classificationKey || 'KHAC';
      const name = classificationNames[key] || 'Khác';
      const cnt = Number(item.count) || 0;
      const rev = Number(item.revenue) || 0;
      if (!overallClassificationMap[key]) {
        overallClassificationMap[key] = {
          classificationKey: key,
          classificationName: name,
          count: 0,
          revenue: 0,
        };
      }
      overallClassificationMap[key].count += cnt;
      overallClassificationMap[key].revenue += rev;
      totalClassificationCount += cnt;
      totalClassificationRevenue += rev;
    }

    // Tính tỷ lệ % theo từng tháng
    for (const [m, items] of Object.entries(
      classificationDistributionByMonth,
    )) {
      const mCountTotal = classificationTotalCountByMonth[m] || 1;
      const mRevTotal = classificationTotalRevenueByMonth[m] || 1;
      for (const item of items) {
        item.percentage =
          Math.round(((item.count as number) / mCountTotal) * 1000) / 10;
        item.revenuePercentage =
          Math.round(((item.revenue as number) / mRevTotal) * 1000) / 10;
      }
    }

    // Tính tỷ lệ % tổng thể toàn kỳ 6 tháng
    const classificationDistribution = Object.values(overallClassificationMap)
      .map((c) => ({
        classificationKey: c.classificationKey,
        classificationName: c.classificationName,
        count: c.count,
        revenue: c.revenue,
        percentage:
          totalClassificationCount > 0
            ? Math.round((c.count / totalClassificationCount) * 1000) / 10
            : 0,
        revenuePercentage:
          totalClassificationRevenue > 0
            ? Math.round((c.revenue / totalClassificationRevenue) * 1000) / 10
            : 0,
      }))
      .sort((a, b) => b.count - a.count);

    const availableMonths = Object.keys(statusDistributionByMonth)
      .sort()
      .reverse();

    return {
      trend,
      collectionSummary,
      costPaymentSummary,
      statusDistribution,
      statusDistributionByMonth,
      classificationDistribution,
      classificationDistributionByMonth,
      conversionFunnel,
      conversionFunnelByMonth,
      availableMonths,
    };
  }
}
