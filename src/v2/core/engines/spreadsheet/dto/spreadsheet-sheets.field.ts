import { applyDecorators } from '@nestjs/common';
import { Transform, Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { SpreadsheetSheetDto } from './spreadsheet-sheet.dto';

type RawSheets = { cells?: unknown }[] | undefined;

/**
 * Trường `sheets` của mọi DTO bảng tính. `class-transformer` chậm theo bình phương số khóa của một object (10.000 dòng
 * mất khoảng 17 giây), nên `cells` bị loại khỏi bước chuyển đổi (`@Exclude` ở `SpreadsheetSheetDto`) và gắn lại nguyên
 * bản ở đây. Việc kiểm tra `cells` vẫn chạy sau đó như các trường khác.
 */
export const SpreadsheetSheetsField = () =>
  applyDecorators(
    ValidateNested({ each: true }),
    Type(() => SpreadsheetSheetDto),
    Transform(
      ({ value, obj, key }) => {
        const raw = (obj as Record<string, RawSheets>)[key];
        if (!Array.isArray(value) || !Array.isArray(raw)) return value;
        value.forEach((sheet, i) => {
          if (
            sheet instanceof SpreadsheetSheetDto &&
            raw[i]?.cells !== undefined
          )
            sheet.cells = raw[i].cells as SpreadsheetSheetDto['cells'];
        });
        return value;
      },
      { toClassOnly: true },
    ),
  );
