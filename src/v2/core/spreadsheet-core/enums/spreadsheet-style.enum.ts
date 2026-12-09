/**
 * Giá trị chuỗi của các enum trùng với dữ liệu JSON đã lưu trong cột `sheets`,
 * nên đổi từ literal union sang enum không cần migrate dữ liệu.
 */
export enum SpreadsheetCellFormat {
  GENERAL = 'general',
  NUMBER = 'number',
  CURRENCY_VND = 'currency_vnd',
  PERCENT = 'percent',
  DATE = 'date',
}

export enum SpreadsheetCellAlign {
  LEFT = 'left',
  CENTER = 'center',
  RIGHT = 'right',
}

export enum SpreadsheetCellVerticalAlign {
  TOP = 'top',
  MIDDLE = 'middle',
  BOTTOM = 'bottom',
}

export enum SpreadsheetBorderLineStyle {
  THIN = 'thin',
  MEDIUM = 'medium',
}
