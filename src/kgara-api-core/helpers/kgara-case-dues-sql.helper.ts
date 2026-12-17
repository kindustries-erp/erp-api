/**
 * Biểu thức SQL phần phải thu của phiếu (alias `case`): KH, BH đúng số KGara (cùng công thức với
 * `getCaseReceivableDues`) và HH chung chưa phân bên. Dùng cho lọc, sắp xếp, dòng tổng của danh sách.
 */
import { unassignedGeneralCommissionSql } from '../utils/kgara-commission.sql';

export const CASE_DUE_BH_SQL =
  'CASE WHEN ("case"."raw_data" ->> \'TienThanhToanBH\') IS NOT NULL AND ("case"."raw_data" ->> \'TienThanhToanBH\') ~ \'^[0-9.]+$\' THEN ("case"."raw_data" ->> \'TienThanhToanBH\')::numeric WHEN COALESCE(("case"."raw_data" ->> \'XeLamBaoHiem\')::boolean, false) IS TRUE AND ("case"."raw_data" ->> \'TienBaoHiemDuyet\') IS NOT NULL AND ("case"."raw_data" ->> \'TienBaoHiemDuyet\') ~ \'^[0-9.]+$\' THEN ("case"."raw_data" ->> \'TienBaoHiemDuyet\')::numeric ELSE 0 END';

export const CASE_DUE_KH_SQL =
  'CASE WHEN ("case"."raw_data" ->> \'TienThanhToanKH\') IS NOT NULL AND ("case"."raw_data" ->> \'TienThanhToanKH\') ~ \'^[0-9.]+$\' THEN ("case"."raw_data" ->> \'TienThanhToanKH\')::numeric WHEN COALESCE(("case"."raw_data" ->> \'XeLamBaoHiem\')::boolean, false) IS FALSE THEN COALESCE("case"."tien_co_thue", 0) ELSE GREATEST(0, COALESCE("case"."tien_co_thue", 0) - CASE WHEN ("case"."raw_data" ->> \'TienThanhToanBH\') IS NOT NULL AND ("case"."raw_data" ->> \'TienThanhToanBH\') ~ \'^[0-9.]+$\' THEN ("case"."raw_data" ->> \'TienThanhToanBH\')::numeric WHEN ("case"."raw_data" ->> \'TienBaoHiemDuyet\') IS NOT NULL AND ("case"."raw_data" ->> \'TienBaoHiemDuyet\') ~ \'^[0-9.]+$\' THEN ("case"."raw_data" ->> \'TienBaoHiemDuyet\')::numeric ELSE 0 END) END';

export const CASE_DUE_UNASSIGNED_SQL = unassignedGeneralCommissionSql(
  {
    khSql: CASE_DUE_KH_SQL,
    bhSql: CASE_DUE_BH_SQL,
    totalSql: 'COALESCE("case"."tien_co_thue", 0)',
  },
  'case',
);
