import JSZip from 'jszip';

import {
  encodeXml,
  readPackageText,
} from '../../xlsx/package/xlsx-package.helper';
import type { SpreadsheetSheetData } from '../types/spreadsheet-sheet.types';

/** Số hiển thị kiểu Việt: `1.080.000`, `-2.500,5`. */
const VI_NUMBER = /^-?\d{1,3}(\.\d{3})*(,\d+)?$/;

/**
 * Excel so điều kiện lọc với chữ hiển thị của ô, mà dấu ngăn nghìn theo ngôn ngữ của máy.
 * Số thì ghi cả cách viết Việt, cách viết Anh và số trần.
 */
function filterTexts(display: string): string[] {
  if (!VI_NUMBER.test(display)) return [display];
  const english = display.replace(/[.,]/g, (c) => (c === '.' ? ',' : '.'));
  return [...new Set([display, english, english.replace(/,/g, '')])];
}

function filterColumnXml(colId: number, allowed: string[]): string {
  const blank = allowed.includes('') ? ' blank="1"' : '';
  const values = [
    ...new Set(allowed.filter((v) => v !== '').flatMap(filterTexts)),
  ]
    .map((v) => `<filter val="${encodeXml(v)}"/>`)
    .join('');
  return `<filterColumn colId="${colId}"><filters${blank}>${values}</filters></filterColumn>`;
}

/** Các cột đang lọc, số thứ tự tính từ cột đầu của vùng lọc. */
function filterColumns(sheet: SpreadsheetSheetData): string {
  if (sheet.filterRow === undefined || sheet.filterRow === null) return '';
  const [first, last] = sheet.filterColRange ?? [0, Number.MAX_SAFE_INTEGER];
  return Object.entries(sheet.columnFilters ?? {})
    .map(([col, allowed]) => ({ col: Number(col), allowed }))
    .filter(
      ({ col, allowed }) =>
        Number.isInteger(col) && col >= first && col <= last && allowed?.length,
    )
    .sort((a, b) => a.col - b.col)
    .map(({ col, allowed }) => filterColumnXml(col - first, allowed))
    .join('');
}

/**
 * Ghi điều kiện lọc vào `<autoFilter>` (exceljs chỉ ghi được vùng lọc). Hàng không khớp không tự ẩn khi mở:
 * nơi gọi phải đưa chúng vào `hiddenRows`; bỏ lọc trong Excel thì hiện lại.
 */
export async function writeColumnFilters(
  xlsx: Buffer,
  sheets: SpreadsheetSheetData[],
): Promise<Buffer> {
  const columns = sheets.map(filterColumns);
  if (!columns.some(Boolean)) return xlsx;
  const zip = await JSZip.loadAsync(xlsx);
  for (const [index, xml] of columns.entries()) {
    if (!xml) continue;
    const path = `xl/worksheets/sheet${index + 1}.xml`;
    zip.file(
      path,
      (await readPackageText(zip, path)).replace(
        /<autoFilter ref="([^"]*)"\s*\/>/,
        (_, ref: string) => `<autoFilter ref="${ref}">${xml}</autoFilter>`,
      ),
    );
  }
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
