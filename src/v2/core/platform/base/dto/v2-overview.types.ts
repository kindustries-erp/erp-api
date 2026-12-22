/**
 * Khung phản hồi chuẩn cho mọi endpoint `GET .../overview` trên V2.
 * Đồng bộ cấu trúc với `V2StatsResponse` (metrics + sections + meta tùy chọn).
 */
export interface V2OverviewResponse<
  TSections extends Record<string, unknown> = Record<string, unknown>,
> {
  /** Các chỉ số KPI số đơn lẻ ở tầng tổng hợp (tiền, số lượng, tỷ lệ). */
  metrics: Record<string, number>;
  /** Các khối dữ liệu chi tiết theo domain (period, funnel, timeHorizons, ...). */
  sections: TSections;
  /** Ngữ cảnh truy vấn đi kèm (dateFrom, dateTo, groupBy, branchId), tùy chọn. */
  meta?: Record<string, unknown>;
}

/** Đóng gói dữ liệu overview theo chuẩn `V2OverviewResponse`. */
export function toV2OverviewResponse<TSections extends Record<string, unknown>>(
  metrics: Record<string, number>,
  sections: TSections,
  meta?: Record<string, unknown>,
): V2OverviewResponse<TSections> {
  return meta ? { metrics, sections, meta } : { metrics, sections };
}
