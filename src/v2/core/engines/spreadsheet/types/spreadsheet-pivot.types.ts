import type {
  SpreadsheetPivotAggregate,
  SpreadsheetPivotDateGroup,
  SpreadsheetPivotGrandTotalScope,
  SpreadsheetPivotLayout,
  SpreadsheetPivotShowAs,
  SpreadsheetPivotSort,
  SpreadsheetPivotSubtotalPosition,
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
  range: {
    minRow: number;
    maxRow: number;
    minCol: number;
    maxCol: number;
    exact?: boolean;
  };
  rows: SpreadsheetPivotField[];
  cols: SpreadsheetPivotField[];
  values: SpreadsheetPivotValueField[];
  filters: SpreadsheetPivotFilterField[];
  options: {
    showAs: SpreadsheetPivotShowAs;
    sort: SpreadsheetPivotSort;
    grandTotal: boolean;
    subtotal: boolean;
    layout?: SpreadsheetPivotLayout;
    subtotalPosition?: SpreadsheetPivotSubtotalPosition;
    grandTotalScope?: SpreadsheetPivotGrandTotalScope;
    repeatLabels?: boolean;
    blankRows?: boolean;
  };
  /** Nhóm đang thu gọn, mỗi phần tử là JSON của đường dẫn khóa. */
  collapsed?: string[];
}
