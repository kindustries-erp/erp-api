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
