import { Injectable } from '@nestjs/common';

import {
  buildSpreadsheetWorkbookBuffer,
  sanitizeSpreadsheetSheetName,
  type SpreadsheetExportFormat,
  type SpreadsheetSheetData,
} from '@/v2/core/engines/spreadsheet';

/** Thin adapter: logic xuất xlsx nằm ở engine thuần của spreadsheet-core. */
@Injectable()
export class SpreadsheetPersonalExportService {
  sanitizeSheetName(name: string, usedNames: Set<string>): string {
    return sanitizeSpreadsheetSheetName(name, usedNames);
  }

  buildWorkbookBuffer(
    sheets: SpreadsheetSheetData[],
    format?: SpreadsheetExportFormat,
  ): Promise<Buffer> {
    return buildSpreadsheetWorkbookBuffer(
      sheets,
      'ERP Spreadsheet Personal',
      format,
    );
  }
}
