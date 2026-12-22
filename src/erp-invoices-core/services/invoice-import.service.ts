import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import {
  EinvoiceXmlImportService,
  XmlImportOptions,
  XmlImportResult,
  XmlImportSkippedItem,
} from '@/v2/modules/einvoice-sync-finance';
import { XmlImportErrorItem } from '@/v2/modules/einvoice-sync-finance/helpers/xml-import-files.helper';

import { ErpInvoice } from '../entities/erp_invoice.entity';
import { normalizeInvoiceNo } from '../utils/normalize-invoice-no';

// ---------------------------------------------------------------------------
// Result types (giữ tên cũ cho route V1; dạng do V2 quyết định)
// ---------------------------------------------------------------------------

export type BulkImportSkippedItem = XmlImportSkippedItem;
export type BulkImportErrorItem = XmlImportErrorItem;
export type BulkImportResult = XmlImportResult;

type ImportFile = { filename: string; buffer: Buffer; mimetype?: string };

/**
 * Nhập hóa đơn XML/PDF/ZIP. Từ đợt invoices-v2-actions, ghi vào V2 (`finance_*`) qua
 * `EinvoiceXmlImportService` rồi mirror về `erp_invoices`; V1 chỉ còn route và xem trước ghép PDF.
 */
@Injectable()
export class InvoiceImportService {
  constructor(
    @InjectRepository(ErpInvoice)
    private readonly repository: Repository<ErpInvoice>,
    private readonly xmlImport: EinvoiceXmlImportService,
  ) {}

  bulkImportBuyerXml(files: ImportFile[]): Promise<BulkImportResult> {
    return this.bulkImportMixed(files, 'IN');
  }

  bulkImportSellerXml(files: ImportFile[]): Promise<BulkImportResult> {
    return this.bulkImportMixed(files, 'OUT');
  }

  /** Ủy quyền sang V2: header, dòng hàng, chi nhánh, file, HĐ gốc, hook VinFast/phân loại. */
  bulkImportMixed(
    files: ImportFile[],
    direction: 'IN' | 'OUT',
    options?: XmlImportOptions,
  ): Promise<BulkImportResult> {
    return this.xmlImport.importFiles(files, direction, options);
  }

  async previewPdfMatch(
    filenames: string[],
    direction: 'IN' | 'OUT',
  ): Promise<
    Record<
      string,
      {
        id: string;
        invoiceNo: string;
        serialNo: string | null;
        totalAmount: string | null;
      } | null
    >
  > {
    const result: Record<string, any> = {};
    for (const filename of filenames) {
      const foundInvoice = await this.findInvoiceForOrphanPdf(
        filename,
        direction,
      );

      if (foundInvoice) {
        result[filename] = {
          id: foundInvoice.id,
          invoiceNo: foundInvoice.invoiceNo,
          serialNo: foundInvoice.serialNo ?? null,
          totalAmount: foundInvoice.totalAmount ?? null,
        };
      } else {
        result[filename] = null;
      }
    }
    return result;
  }

  private async findInvoiceForOrphanPdf(
    filename: string,
    direction: 'IN' | 'OUT',
  ) {
    const baseName =
      filename
        .split('/')
        .pop()
        ?.replace(/\.[^.]+$/, '') ?? filename;

    const digitsMatch = baseName.match(/(\d{1,})/g);
    const serialTokens = this.extractSerialTokens(baseName);

    if (!digitsMatch || digitsMatch.length === 0) return null;

    const candidateNumbers = Array.from(
      new Set(digitsMatch.map((n) => n.trim())),
    );

    // Pass 1: exact normalized invoice number match.
    for (const rawNumber of candidateNumbers) {
      const normNo = normalizeInvoiceNo(rawNumber);
      if (!normNo) continue;

      const exactCandidates = await this.repository.find({
        where: { invoiceNoNormalized: normNo, direction } as any,
        order: { createdAt: 'DESC' },
      });
      const exactPicked = this.pickBestCandidate(
        exactCandidates,
        serialTokens,
        candidateNumbers,
      );
      if (exactPicked) return exactPicked;
    }

    // Pass 2: suffix fallback for prefixed invoice numbers (e.g. AB/1781).
    for (const rawNumber of candidateNumbers) {
      const normNo = normalizeInvoiceNo(rawNumber);
      if (!normNo) continue;

      if (normNo.length >= 2) {
        const suffixCandidates = await this.repository
          .createQueryBuilder('inv')
          .where('inv.direction = :direction', { direction })
          .andWhere('inv.invoiceNoNormalized LIKE :suffix', {
            suffix: `%${this.escapeLikeValue(normNo)}`,
          })
          .orderBy('inv.createdAt', 'DESC')
          .limit(20)
          .getMany();

        const suffixPicked = this.pickBestCandidate(
          suffixCandidates,
          serialTokens,
          candidateNumbers,
        );
        if (suffixPicked) return suffixPicked;
      }
    }

    return null;
  }

  private pickBestCandidate(
    candidates: ErpInvoice[],
    serialTokens: string[],
    candidateNumbers: string[],
  ): ErpInvoice | null {
    if (!candidates || candidates.length === 0) return null;

    let bestCandidate = candidates[0];
    let maxScore = -1;

    for (const candidate of candidates) {
      let score = 0;

      // 1. Match serial (+5 points)
      if (candidate.serialNo) {
        const cSerial = candidate.serialNo.toLowerCase();
        if (serialTokens.includes(cSerial)) {
          score += 5;
        }
      }

      // 2. Match tax code (+10 points)
      const taxCode =
        candidate.direction === 'IN'
          ? candidate.sellerTaxCode
          : candidate.buyerTaxCode;
      if (taxCode && candidateNumbers.includes(taxCode)) {
        score += 10;
      }

      if (score > maxScore) {
        maxScore = score;
        bestCandidate = candidate;
      }
    }

    return bestCandidate;
  }

  private extractSerialTokens(baseName: string): string[] {
    return baseName
      .split(/[^a-zA-Z0-9]+/)
      .map((token) => token.trim().toLowerCase())
      .filter(
        (token) =>
          token.length >= 5 && token.length <= 8 && /[a-z]/.test(token),
      );
  }

  private escapeLikeValue(value: string): string {
    return value.replace(/[\\%_]/g, '\\$&');
  }
}
