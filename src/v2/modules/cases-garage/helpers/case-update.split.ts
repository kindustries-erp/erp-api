import type { UpdateCaseDto } from '../dto/case-write.dto';
import type { CaseConfigInput } from '../services/case-config-command.service';
import { CASE_ERP_FIELD_KEYS } from './case-erp-field.helper';

/**
 * Tách body `PATCH :id`: field ERP đi qua lệnh ghi cấu hình (ghi sang V1, không sinh sửa đè), phần còn
 * lại đi luồng sửa header. `config` hoặc `rest` là null khi không có gì để ghi.
 */
export function splitCaseUpdate(dto: UpdateCaseDto): {
  config: CaseConfigInput | null;
  rest: UpdateCaseDto | null;
} {
  const erp: Record<string, unknown> = {};
  const rest: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(dto)) {
    if (value === undefined) continue;
    (CASE_ERP_FIELD_KEYS.has(key) ? erp : rest)[key] = value;
  }
  // Cờ "đã bỏ phân loại" do server suy ra. Chỉ gửi cờ `true` được hiểu là bỏ phân loại.
  const cleared = erp.classificationManuallyCleared === true;
  delete erp.classificationManuallyCleared;
  if (
    cleared &&
    erp.classification === undefined &&
    erp.categoryId === undefined
  ) {
    erp.classification = null;
  }
  return {
    config: Object.keys(erp).length ? (erp as CaseConfigInput) : null,
    rest: Object.keys(rest).length ? (rest as UpdateCaseDto) : null,
  };
}
