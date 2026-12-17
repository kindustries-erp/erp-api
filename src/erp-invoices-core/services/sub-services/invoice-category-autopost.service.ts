import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

import { ErpInvoice } from '../../entities/erp_invoice.entity';
import { ErpModuleCategory } from '../../../module-config/entities/erp_module_category.entity';
import {
  ClassifyInvoiceCategoryResult,
  InvoiceAiHandler,
} from '../../../ai-hub-core/handlers/invoice-ai.handler';
import { InvoiceCategoryMemoryService } from './invoice-category-memory.service';
import { buildClassifyInvoiceInput } from '../../helpers/invoice-classify-input.helper';

/**
 * Phân loại hóa đơn V1 (tay hoặc AI). Chỉ lưu phân loại: sổ cũ không còn nhận bút toán,
 * hạch toán đi qua Nhật ký chung (v2).
 */
@Injectable()
export class InvoiceCategoryAutopostService {
  private readonly logger = new Logger(InvoiceCategoryAutopostService.name);

  constructor(
    @InjectRepository(ErpInvoice)
    private readonly invoiceRepo: Repository<ErpInvoice>,
    @InjectRepository(ErpModuleCategory)
    private readonly categoryRepo: Repository<ErpModuleCategory>,
    private readonly invoiceAiHandler: InvoiceAiHandler,
    private readonly categoryMemory: InvoiceCategoryMemoryService,
  ) {}

  /** Hóa đơn kèm phân loại và dòng hàng, trả về sau khi đổi phân loại. */
  private async loadClassified(invoiceId: string): Promise<ErpInvoice> {
    const invoice = await this.invoiceRepo.findOne({
      where: { id: invoiceId, isDeleted: false },
      relations: ['category', 'items'],
    });
    if (!invoice) {
      throw new NotFoundException(`Invoice ${invoiceId} không tìm thấy`);
    }
    return invoice;
  }

  /**
   * Đổi phân loại của một hóa đơn.
   */
  async setCategoryAndAutoPost(
    invoiceId: string,
    categoryId: string | null,
  ): Promise<ErpInvoice> {
    const invoice = await this.invoiceRepo.findOne({
      where: { id: invoiceId, isDeleted: false },
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice ${invoiceId} không tìm thấy`);
    }

    if (categoryId) {
      const category = await this.categoryRepo.findOne({
        where: { id: categoryId, isDeleted: false },
      });
      if (!category) {
        throw new NotFoundException(`Category ${categoryId} không tồn tại`);
      }
    }

    invoice.categoryId = categoryId;
    await this.invoiceRepo.save(invoice);

    return this.loadClassified(invoiceId);
  }

  /**
   * Đổi phân loại hàng loạt.
   */
  async bulkSetCategory(
    invoiceIds: string[],
    categoryId: string | null,
  ): Promise<{
    updated: number;
    total: number;
    errors: Array<{ id: string; error: string }>;
  }> {
    if (!invoiceIds || invoiceIds.length === 0) {
      return { updated: 0, total: 0, errors: [] };
    }

    let updated = 0;
    const errors: Array<{ id: string; error: string }> = [];

    for (const id of invoiceIds) {
      try {
        await this.setCategoryAndAutoPost(id, categoryId);
        updated++;
      } catch (err: any) {
        errors.push({ id, error: err?.message || 'Unknown error' });
      }
    }

    return { updated, total: invoiceIds.length, errors };
  }

  /**
   * Chỉ phân loại bằng AI (không ghi DB). Dùng cho batch muốn chạy AI song song rồi truyền kết quả
   * vào `classifyAndAutoPost(id, preClassified)` để lưu tuần tự.
   */
  async classifyInvoiceOnly(
    invoiceId: string,
    modelOverride?: string,
  ): Promise<ClassifyInvoiceCategoryResult> {
    const invoice = await this.invoiceRepo.findOne({
      where: { id: invoiceId, isDeleted: false },
      relations: ['items'],
    });
    if (!invoice) {
      throw new NotFoundException(`Invoice ${invoiceId} không tìm thấy`);
    }
    return this.classifyWithMemory(invoice, modelOverride);
  }

  /** Ưu tiên danh mục theo lịch sử người bán (không tốn AI); không có thì hỏi AI. */
  private async classifyWithMemory(
    invoice: ErpInvoice,
    modelOverride?: string,
  ): Promise<ClassifyInvoiceCategoryResult> {
    const remembered = await this.categoryMemory.recall(invoice.sellerTaxCode);
    if (remembered) return remembered;
    return this.invoiceAiHandler.classifyInvoiceCategory(
      buildClassifyInvoiceInput(invoice),
      'low',
      modelOverride,
    );
  }

  /**
   * Gọi AI 9router phân loại hóa đơn đầu vào rồi lưu phân loại.
   * Nếu truyền `preClassified` thì dùng kết quả đó, không gọi AI nữa.
   */
  async classifyAndAutoPost(
    invoiceId: string,
    preClassified?: ClassifyInvoiceCategoryResult,
  ): Promise<{
    invoice: ErpInvoice;
    categoryCode: string | null;
    confidence: number;
    reason: string;
    isFallback: boolean;
    fallbackReason: string | null;
  }> {
    const invoice = await this.invoiceRepo.findOne({
      where: { id: invoiceId, isDeleted: false },
      relations: ['items', 'category'],
    });

    if (!invoice) {
      throw new NotFoundException(`Invoice ${invoiceId} không tìm thấy`);
    }

    // Nếu hóa đơn đã có categoryId từ trước, dùng luôn category đó
    let categoryCode = invoice.category?.code || null;
    let confidence = 1.0;
    let reason = 'Đã có phân loại thủ công';
    let fallbackReason: string | null = null;

    if (!categoryCode) {
      const aiResult =
        preClassified ?? (await this.classifyWithMemory(invoice));

      categoryCode = aiResult.categoryCode;
      confidence = aiResult.confidence;
      reason = aiResult.reason;
      fallbackReason = aiResult.categoryCode
        ? null
        : (aiResult.fallbackReason ?? null);

      // Nếu AI phân loại thành công -> gán categoryId vào invoice
      if (categoryCode) {
        const foundCategory = await this.categoryRepo.findOne({
          where: { moduleKey: 'INVOICE', code: categoryCode, isDeleted: false },
        });
        if (foundCategory) {
          invoice.categoryId = foundCategory.id;
          await this.invoiceRepo.save(invoice);
        }
      }
    }

    const updatedInvoice = await this.loadClassified(invoiceId);
    const isFallback = !categoryCode;

    return {
      invoice: updatedInvoice,
      categoryCode,
      confidence,
      reason,
      isFallback,
      fallbackReason,
    };
  }
}
