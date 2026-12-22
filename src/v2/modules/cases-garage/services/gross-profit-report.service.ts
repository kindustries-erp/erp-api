import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { buildPagination } from '@/common/utils/paginated-result';
import { toMoney } from '@/v2/core/flows/debts';
import type {
  GrossProfitReportItem,
  GrossProfitReportResponse,
} from '../dto/gross-profit-report.types';
import { readLegacyGrossProfit } from '../legacy-source/legacy-gross-profit.reader';

export interface GrossProfitReportFilter {
  /** Chi nhánh ERP (không bắt buộc), lọc theo `branch_id` của vụ việc khớp. */
  branchId?: string;
  /** Lọc theo kỳ báo cáo của dòng lợi nhuận gộp (`report_from >= from`), như V1. */
  from?: string;
  /** Lọc theo kỳ báo cáo của dòng lợi nhuận gộp (`report_to <= to`), như V1. */
  to?: string;
  page?: number;
  pageSize?: number;
}

type Row = Record<string, unknown>;
const num = (v: unknown) => toMoney(v as string | number | null);
const numOrNull = (v: unknown) => (v == null ? null : num(v));
const str = (v: unknown) => (typeof v === 'string' ? v : null);
const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

/**
 * Báo cáo lợi nhuận gộp theo vụ việc v2. Số theo quy tắc v2 (chiết khấu giảm doanh thu, chỉ phiếu
 * hoàn thành mới ghi nhận), nên khớp tab Phiếu dịch vụ. Đi từ `kgara_gross_profit`, nối vụ việc theo mã chứng từ
 * (`vu_viec_code = case_code`) và CHỈ với vụ việc đang hoạt động: `hd_phieu_dich_vu_id` của hai bảng
 * thuộc hai không gian ID khác nhau nên không dùng để nối, còn mã chỉ duy nhất khi bỏ vụ việc đã xóa.
 * Phân trang và tổng bằng SQL (V1 kéo toàn bộ về rồi cộng bằng JS).
 */
@Injectable()
export class GrossProfitReportService {
  constructor(@InjectDataSource() private readonly ds: DataSource) {}

  async getReport(
    f: GrossProfitReportFilter,
  ): Promise<GrossProfitReportResponse> {
    const page = Math.max(1, Math.floor(f.page ?? 1) || 1);
    const pageSize = Math.min(
      200,
      Math.max(1, Math.floor(f.pageSize ?? 20) || 20),
    );

    const { totals, rows } = await readLegacyGrossProfit(
      this.ds,
      f,
      page,
      pageSize,
    );

    const t = totals[0] ?? {};
    const rowCount = Number(t.cnt) || 0;
    return {
      items: rows.map(toItem),
      pagination: buildPagination(page, pageSize, rowCount),
      extraData: {
        totals: {
          revenue: num(t.revenue),
          cost: num(t.cost),
          profit: num(t.profit),
          generalCommission: num(t.general_commission),
          rowCount,
        },
      },
    };
  }
}

export function toItem(r: Row): GrossProfitReportItem {
  const date = (v: unknown) => (v == null ? null : iso(v));
  return {
    id: str(r.id) ?? '',
    createdAt: iso(r.created_at),
    updatedAt: iso(r.updated_at),
    caseCode: str(r.vu_viec_code),
    caseName: str(r.vu_viec_name),
    customerName: str(r.ten_khach_hang),
    revenue: numOrNull(r.revenue),
    cost: numOrNull(r.cost),
    profit: numOrNull(r.profit),
    generalCommission: num(r.general_commission),
    case:
      r.case_id == null
        ? null
        : {
            id: str(r.case_id) ?? '',
            caseCode: str(r.case_code) ?? '',
            licensePlate: str(r.license_plate),
            customerName: str(r.customer_name),
            issuedAt: date(r.issued_at),
            completedAt: date(r.completed_at),
            statusName: str(r.status_name),
          },
  };
}
