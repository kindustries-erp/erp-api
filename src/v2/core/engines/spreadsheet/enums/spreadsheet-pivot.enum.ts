/** Giá trị chuỗi trùng với web và với JSON lưu trong `sheets[].pivot`. */
export enum SpreadsheetPivotAggregate {
  SUM = 'sum',
  COUNT = 'count',
  COUNT_DISTINCT = 'count_distinct',
  AVERAGE = 'average',
  MAX = 'max',
  MIN = 'min',
}

export enum SpreadsheetPivotDateGroup {
  DAY = 'day',
  MONTH = 'month',
  QUARTER = 'quarter',
  YEAR = 'year',
}

export enum SpreadsheetPivotShowAs {
  VALUE = 'value',
  PERCENT_TOTAL = 'percent_total',
  PERCENT_ROW = 'percent_row',
  PERCENT_COLUMN = 'percent_column',
}

export enum SpreadsheetPivotSort {
  LABEL_ASC = 'label_asc',
  LABEL_DESC = 'label_desc',
  VALUE_DESC = 'value_desc',
  VALUE_ASC = 'value_asc',
}

/** Kiểu bảng như Report Layout của Excel. */
export enum SpreadsheetPivotLayout {
  TABULAR = 'tabular',
  OUTLINE = 'outline',
  COMPACT = 'compact',
}

export enum SpreadsheetPivotSubtotalPosition {
  BOTTOM = 'bottom',
  TOP = 'top',
}

/** Tổng cộng nằm ở đâu khi `grandTotal` bật. */
export enum SpreadsheetPivotGrandTotalScope {
  BOTH = 'both',
  RIGHT_COLUMN = 'right_column',
  BOTTOM_ROW = 'bottom_row',
}
