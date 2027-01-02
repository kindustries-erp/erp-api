import * as ExcelJS from 'exceljs';
import {
  buildInsuranceSettlementSheet,
  INSURANCE_SETTLEMENT_COLUMN_WIDTHS,
} from './insurance-settlement-sheet.builder';
import { placeQuoteLogo, type QuoteLogoImage } from './repair-quote-logo';
import {
  buildInsuranceQuoteSheet,
  INSURANCE_QUOTE_COLUMN_WIDTHS,
} from './repair-quote-insurance-sheet.builder';
import {
  buildRepairQuoteSheet,
  REPAIR_QUOTE_COLUMN_WIDTHS,
} from './repair-quote-sheet.builder';
import type { RepairQuoteCompany } from './repair-quote-sheet.helper';
import type { RepairQuoteInsurance } from './repair-quote-insurance.model';
import type { RepairQuoteModel } from './repair-quote.model';
import { internalPaidAsPayment } from './repair-quote-payment.model';

/** Tên file `<loại>_<số lệnh>.xlsx` (mặc định `BaoGiaSuaChua`), chỉ giữ ký tự an toàn cho `Content-Disposition`. */
export function repairQuoteFileName(
  caseCode: string | null | undefined,
  invoiceLines = false,
  prefix = 'BaoGiaSuaChua',
) {
  const code = (caseCode ?? '').replace(/[^a-zA-Z0-9_-]/g, '_') || 'phieu';
  return `${prefix}_${code}${invoiceLines ? '_HoaDon' : ''}.xlsx`;
}

/** Logo Quyết toán lệnh cao gần bằng bốn dòng đầu công ty, như bản in. */
const SETTLEMENT_LOGO_HEIGHT_PX = 96;

/** Workbook một sheet; có logo thì đặt ở góc phải trên. */
async function toWorkbook(
  name: string,
  build: (sheet: ExcelJS.Worksheet) => void,
  logo: QuoteLogoImage | null | undefined,
  place: (logo: QuoteLogoImage) => ReturnType<typeof placeQuoteLogo>,
): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'ERP';
  workbook.created = new Date();
  const sheet = workbook.addWorksheet(name);
  build(sheet);
  if (logo) {
    const imageId = workbook.addImage({
      buffer: logo.buffer as unknown as ExcelJS.Buffer,
      extension: logo.extension,
    });
    sheet.addImage(imageId, place(logo));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/** Excel "Báo giá sửa chữa"; xe bảo hiểm dùng mẫu tách bên trả. */
export function buildRepairQuoteWorkbook(
  model: RepairQuoteModel,
  company?: RepairQuoteCompany,
  logo?: QuoteLogoImage | null,
): Promise<Buffer> {
  const { insurance } = model;
  return toWorkbook(
    'Bao gia sua chua',
    (sheet) =>
      insurance
        ? buildInsuranceQuoteSheet(sheet, model.party, insurance, company)
        : buildRepairQuoteSheet(sheet, model, company),
    logo,
    (image) =>
      placeQuoteLogo(
        image,
        insurance ? INSURANCE_QUOTE_COLUMN_WIDTHS : REPAIR_QUOTE_COLUMN_WIDTHS,
      ),
  );
}

/** Excel "Quyết toán lệnh" của xe thường: mẫu báo giá, đổi tiêu đề, Nội bộ thanh toán nằm trong Đã TT. */
export function buildCustomerSettlementWorkbook(
  model: RepairQuoteModel,
  company?: RepairQuoteCompany,
  logo?: QuoteLogoImage | null,
): Promise<Buffer> {
  return toWorkbook(
    'Quyet toan lenh',
    (sheet) =>
      buildRepairQuoteSheet(
        sheet,
        { ...model, totals: internalPaidAsPayment(model.totals) },
        company,
        'QUYẾT TOÁN LỆNH',
      ),
    logo,
    (image) => placeQuoteLogo(image, REPAIR_QUOTE_COLUMN_WIDTHS),
  );
}

/** Excel "Quyết toán lệnh" của xe bảo hiểm, cùng bố cục bản in A4. */
export function buildInsuranceSettlementWorkbook(
  party: RepairQuoteModel['party'],
  insurance: RepairQuoteInsurance,
  logo?: QuoteLogoImage | null,
): Promise<Buffer> {
  return toWorkbook(
    'Quyet toan lenh',
    (sheet) => buildInsuranceSettlementSheet(sheet, party, insurance),
    logo,
    (image) =>
      placeQuoteLogo(
        image,
        INSURANCE_SETTLEMENT_COLUMN_WIDTHS,
        SETTLEMENT_LOGO_HEIGHT_PX,
      ),
  );
}
