export const SPREADSHEET_MAX_SHEETS = 10;
export const SPREADSHEET_MAX_ROWS = 10_000;
export const SPREADSHEET_MAX_COLS = 52;
/** 10.000 dòng × 20 cột có công thức và định dạng khoảng 10 MB; trần body riêng của bảng tính ở `main.ts` là 20 MB. */
export const SPREADSHEET_MAX_PAYLOAD_BYTES = 16 * 1024 * 1024;
export const SPREADSHEET_MAX_FREEZE_ROWS = 20;
export const SPREADSHEET_MAX_FREEZE_COLS = 10;
/** Độ dài tối đa của ghi chú trong một ô. */
export const SPREADSHEET_MAX_NOTE_LENGTH = 1000;
export const SPREADSHEET_PIVOT_MAX_ROWS = 3;
export const SPREADSHEET_PIVOT_MAX_COLS = 2;
export const SPREADSHEET_PIVOT_MAX_VALUES = 5;
export const SPREADSHEET_PIVOT_MAX_FILTERS = 9;
/** Tên cột và khóa nhóm; web cắt theo cùng số này. */
export const SPREADSHEET_PIVOT_MAX_KEY_LENGTH = 500;
