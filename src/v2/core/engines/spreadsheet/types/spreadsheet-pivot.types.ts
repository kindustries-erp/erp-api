import type {
  SpreadsheetPivotAggregate,
  SpreadsheetPivotDateGroup,
  SpreadsheetPivotShowAs,
  SpreadsheetPivotSort,
} from '../enums/spreadsheet-pivot.enum';

/** Cột nguồn (0-based trong sheet nguồn) kèm tên tiêu đề lúc chọn. */
export interface SpreadsheetPivotField {
  col: number;
  title: string;
  dateGroup?: SpreadsheetPivotDateGroup;
}

export interface SpreadsheetPivotValueField {
  col: number;
  title: string;
  aggregate: SpreadsheetPivotAggregate;
}

export interface SpreadsheetPivotFilterField extends SpreadsheetPivotField {
  /** Khóa các giá trị bị bỏ; chuỗi rỗng là ô trống. */
  excluded: string[];
}

/**
 * Cấu hình pivot của một sheet. Web tính ra ô và gửi kèm trong `cells`, API chỉ lưu và xuất.
 */
export interface SpreadsheetPivot {
  sourceSheetId: string;
  range: { minRow: number; maxRow: number; minCol: number; maxCol: number };
  rows: SpreadsheetPivotField[];
  cols: SpreadsheetPivotField[];
  values: SpreadsheetPivotValueField[];
  filters: SpreadsheetPivotFilterField[];
  options: {
    showAs: SpreadsheetPivotShowAs;
    sort: SpreadsheetPivotSort;
    grandTotal: boolean;
    subtotal: boolean;
  };
  /** Nhóm đang thu gọn, mỗi phần tử là JSON của đường dẫn khóa. */
  collapsed?: string[];
}
