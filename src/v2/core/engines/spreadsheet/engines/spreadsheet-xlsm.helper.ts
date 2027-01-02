import type * as ExcelJS from 'exceljs';
import JSZip from 'jszip';

import {
  addContentTypes,
  nextRelId,
  readPackageText,
} from '../../xlsx/package/xlsx-package.helper';
import { SPREADSHEET_HIGHLIGHT_VBA_BASE64 } from '../assets/spreadsheet-highlight.vba';

const XLSX_MAIN =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml';
const XLSM_MAIN = 'application/vnd.ms-excel.sheet.macroEnabled.main+xml';
const CT_VBA = 'application/vnd.ms-office.vbaProject';
const REL_VBA =
  'http://schemas.microsoft.com/office/2006/relationships/vbaProject';

/** Tên bật/tắt tô sáng; macro đổi giá trị khi bấm Ctrl+Shift+H. */
const FLAG_NAME = 'ERP_HIGHLIGHT';
const HIGHLIGHT_ARGB = 'FFD9F2EE';
/** Tô thêm vài hàng dưới dữ liệu để vẫn thấy khi điền tiếp. */
const EXTRA_ROWS = 50;

/** Tô hàng và cột của ô đang chọn bằng định dạng có điều kiện, không đè màu có sẵn. */
export function applyActiveCellHighlight(
  ws: ExcelJS.Worksheet,
  lastRow: number,
  lastColumn: number,
): void {
  ws.addConditionalFormatting({
    ref: `A1:${ws.getColumn(lastColumn).letter}${lastRow + EXTRA_ROWS}`,
    rules: [
      {
        type: 'expression',
        priority: 1,
        formulae: [
          `AND(${FLAG_NAME},OR(CELL("row")=ROW(),CELL("col")=COLUMN()))`,
        ],
        style: {
          fill: {
            type: 'pattern',
            pattern: 'solid',
            bgColor: { argb: HIGHLIGHT_ARGB },
          },
        },
      },
    ],
  });
}

/** Khai tên bật/tắt ngay trong XML: exceljs chỉ nhận tên trỏ tới vùng ô. */
function declareFlag(xml: string): string {
  const name = `<definedName name="${FLAG_NAME}">TRUE</definedName>`;
  return xml.includes('<definedNames>')
    ? xml.replace('<definedNames>', `<definedNames>${name}`)
    : xml.replace('</sheets>', `</sheets><definedNames>${name}</definedNames>`);
}

/** Gắn mã module VBA vào thẻ mở của một phần tử, thay giá trị cũ nếu có. */
const withCodeName = (tag: string, codeName: string) =>
  tag
    .replace(/\scodeName="[^"]*"/, '')
    .replace(/^<(\w+)/, `<$1 codeName="${codeName}"`);

function nameWorkbook(xml: string): string {
  return /<workbookPr\b/.test(xml)
    ? xml.replace(/<workbookPr\b[^>]*>/, (t) => withCodeName(t, 'ThisWorkbook'))
    : xml.replace(
        /(<workbook\b[^>]*>)/,
        '$1<workbookPr codeName="ThisWorkbook"/>',
      );
}

function nameSheet(xml: string): string {
  return /<sheetPr\b/.test(xml)
    ? xml.replace(/<sheetPr\b[^>]*>/, (t) => withCodeName(t, 'Sheet1'))
    : xml.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr codeName="Sheet1"/>');
}

/**
 * Đổi file .xlsx thành .xlsm: gắn `vbaProject.bin` cố định. Macro chỉ vẽ lại màn hình khi đổi ô,
 * nguồn ở `scripts/spreadsheet-vba/ThisWorkbook.cls`.
 */
export async function attachHighlightMacro(xlsx: Buffer): Promise<Buffer> {
  const zip = await JSZip.loadAsync(xlsx);
  const edit = async (path: string, change: (xml: string) => string) =>
    zip.file(path, change(await readPackageText(zip, path)));

  zip.file('xl/vbaProject.bin', SPREADSHEET_HIGHLIGHT_VBA_BASE64, {
    base64: true,
  });
  await edit('[Content_Types].xml', (xml) =>
    addContentTypes(xml.replace(XLSX_MAIN, XLSM_MAIN), [
      ['/xl/vbaProject.bin', CT_VBA],
    ]),
  );
  await edit('xl/_rels/workbook.xml.rels', (xml) =>
    xml.replace(
      '</Relationships>',
      `<Relationship Id="${nextRelId(xml)}" Type="${REL_VBA}" Target="vbaProject.bin"/></Relationships>`,
    ),
  );
  await edit('xl/workbook.xml', (xml) => declareFlag(nameWorkbook(xml)));
  await edit('xl/worksheets/sheet1.xml', nameSheet);
  return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
