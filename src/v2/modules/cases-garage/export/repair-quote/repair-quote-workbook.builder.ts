import * as ExcelJS from 'exceljs';
import { placeQuoteLogo, type QuoteLogoImage } from './repair-quote-logo';
import {
  buildRepairQuoteSheet,
  type RepairQuoteCompany,
} from './repair-quote-sheet.builder';
import type { RepairQuoteModel } from './repair-quote.model';

/** Tên file `BaoGiaSuaChua_<số lệnh>.xlsx`, chỉ giữ ký tự an toàn cho `Content-Disposition`. */
export function repairQuoteFileName(
  caseCode: string | null | undefined,
  invoiceLines = false,
) {
  const code = (caseCode ?? '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'phieu';
  return `BaoGiaSuaChua_${code}${invoiceLines ? '_HoaDon' : ''}.xlsx`;
}

/** Workbook một sheet "Báo giá sửa chữa"; có logo thì đặt ở góc phải trên. */
export async function buildRepairQuoteWorkbook(
  model: RepairQuoteModel,
  company?: RepairQuoteCompany,
  logo?: QuoteLogoImage | null,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet('Bao gia sua chua');
  buildRepairQuoteSheet(sheet, model, company);
  if (logo) {
    const imageId = workbook.addImage({
      buffer: logo.buffer as unknown as ExcelJS.Buffer,
      extension: logo.extension,
    });
    sheet.addImage(imageId, placeQuoteLogo(logo));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}
