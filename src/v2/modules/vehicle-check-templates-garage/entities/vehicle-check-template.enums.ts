/** Loại dòng trong cây cấu hình: khối kiểm tra, hạng mục trong khối, hoặc góc chụp ảnh. */
export enum CheckTemplateKind {
  SECTION = 'SECTION',
  ITEM = 'ITEM',
  PHOTO_ANGLE = 'PHOTO_ANGLE',
}

/** Kiểu kết quả của khối: OK/NG (kiểm tra), Có/K (vật dụng, cờ), đánh dấu (đèn cảnh báo). */
export enum CheckResultType {
  OK_NG = 'OK_NG',
  YES_NO = 'YES_NO',
  CHECK = 'CHECK',
}

/** Kết quả một hạng mục. `NA`: không áp dụng. */
export enum CheckResult {
  OK = 'OK',
  NG = 'NG',
  YES = 'YES',
  NO = 'NO',
  CHECKED = 'CHECKED',
  NA = 'NA',
}

/** Kiểu thân xe, ứng với 3 sheet của mẫu phiếu Excel. */
export enum VehicleBodyType {
  SEDAN_4D = 'SEDAN_4D',
  HATCHBACK_5D = 'HATCHBACK_5D',
  MINIVAN = 'MINIVAN',
}

/** Kết quả hợp lệ theo kiểu khối (NA luôn hợp lệ). */
export const RESULTS_BY_TYPE: Record<CheckResultType, CheckResult[]> = {
  [CheckResultType.OK_NG]: [CheckResult.OK, CheckResult.NG, CheckResult.NA],
  [CheckResultType.YES_NO]: [CheckResult.YES, CheckResult.NO, CheckResult.NA],
  [CheckResultType.CHECK]: [CheckResult.CHECKED, CheckResult.NA],
};
