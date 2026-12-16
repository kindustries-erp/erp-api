import { NotFoundException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';

import { InvoiceAiHandler } from '../../../ai-hub-core/handlers/invoice-ai.handler';
import { ErpModuleCategory } from '../../../module-config/entities/erp_module_category.entity';
import { ErpInvoice } from '../../entities/erp_invoice.entity';
import { InvoiceCategoryAutopostService } from './invoice-category-autopost.service';
import { InvoiceCategoryMemoryService } from './invoice-category-memory.service';

describe('InvoiceCategoryAutopostService', () => {
  let service: InvoiceCategoryAutopostService;
  let mockInvoiceRepo: any;
  let mockCategoryRepo: any;
  let mockInvoiceAiHandler: any;
  let mockCategoryMemory: any;

  beforeEach(async () => {
    mockInvoiceRepo = {
      findOne: jest.fn(),
      save: jest.fn().mockImplementation((inv) => Promise.resolve(inv)),
    };
    mockCategoryRepo = { findOne: jest.fn() };
    mockInvoiceAiHandler = { classifyInvoiceCategory: jest.fn() };
    mockCategoryMemory = { recall: jest.fn().mockResolvedValue(null) };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvoiceCategoryAutopostService,
        { provide: getRepositoryToken(ErpInvoice), useValue: mockInvoiceRepo },
        {
          provide: getRepositoryToken(ErpModuleCategory),
          useValue: mockCategoryRepo,
        },
        { provide: InvoiceAiHandler, useValue: mockInvoiceAiHandler },
        { provide: InvoiceCategoryMemoryService, useValue: mockCategoryMemory },
      ],
    }).compile();

    service = module.get(InvoiceCategoryAutopostService);
  });

  it('classifyAndAutoPost stores the category given by the AI', async () => {
    mockInvoiceRepo.findOne.mockResolvedValue({
      id: 'inv-4',
      sellerTaxCode: '0312650437',
    });
    mockInvoiceAiHandler.classifyInvoiceCategory.mockResolvedValue({
      categoryCode: 'OPEX_LOGISTICS',
      confidence: 0.95,
      reason: 'Grab shipping fee',
    });
    mockCategoryRepo.findOne.mockResolvedValue({ id: 'cat-grab' });

    const res = await service.classifyAndAutoPost('inv-4');

    expect(res.categoryCode).toBe('OPEX_LOGISTICS');
    expect(res.isFallback).toBe(false);
    expect(mockInvoiceRepo.save).toHaveBeenCalledWith(
      expect.objectContaining({ categoryId: 'cat-grab' }),
    );
  });

  it('classifyAndAutoPost reports the fallback reason and stores nothing', async () => {
    mockInvoiceRepo.findOne.mockResolvedValue({ id: 'inv-m4' });
    mockInvoiceAiHandler.classifyInvoiceCategory.mockResolvedValue({
      categoryCode: null,
      confidence: 0,
      reason: 'AI Failure: timeout',
      fallbackReason: 'AI_ERROR',
    });

    const res = await service.classifyAndAutoPost('inv-m4');

    expect(res.isFallback).toBe(true);
    expect(res.fallbackReason).toBe('AI_ERROR');
    expect(mockInvoiceRepo.save).not.toHaveBeenCalled();
  });

  describe('setCategoryAndAutoPost', () => {
    it('saves the chosen category', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ id: 'i1' });
      mockCategoryRepo.findOne.mockResolvedValue({ id: 'c1' });

      await service.setCategoryAndAutoPost('i1', 'c1');

      expect(mockInvoiceRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ categoryId: 'c1' }),
      );
    });

    it('rejects an unknown category without saving', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ id: 'i1' });
      mockCategoryRepo.findOne.mockResolvedValue(null);

      await expect(service.setCategoryAndAutoPost('i1', 'x')).rejects.toThrow(
        NotFoundException,
      );
      expect(mockInvoiceRepo.save).not.toHaveBeenCalled();
    });

    it('bulkSetCategory collects errors per invoice', async () => {
      mockInvoiceRepo.findOne
        .mockResolvedValueOnce({ id: 'i1' })
        .mockResolvedValueOnce({ id: 'i1' })
        .mockResolvedValueOnce(null);

      const res = await service.bulkSetCategory(['i1', 'i2'], null);

      expect(res).toMatchObject({ updated: 1, total: 2 });
      expect(res.errors.map((e) => e.id)).toEqual(['i2']);
    });
  });

  describe('batch helpers', () => {
    const unposted = {
      id: 'inv-b1',
      invoiceNo: '42',
      direction: 'IN',
      branchId: 'branch-1',
      preVatAmount: '100000',
      vatAmount: '10000',
      totalAmount: '110000',
      postingStatus: 'UNPOSTED',
      invoiceDate: '2026-09-25',
      sellerName: 'Grab',
      items: [{ description: 'Cước Grab', quantity: 1, totalAmount: 110000 }],
    };

    it('classifyInvoiceOnly calls the AI with items and does not write', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue(unposted);
      mockInvoiceAiHandler.classifyInvoiceCategory.mockResolvedValue({
        categoryCode: 'OPEX_LOGISTICS',
        confidence: 0.9,
        reason: 'ok',
      });

      const res = await service.classifyInvoiceOnly('inv-b1');

      expect(res.categoryCode).toBe('OPEX_LOGISTICS');
      expect(mockInvoiceAiHandler.classifyInvoiceCategory).toHaveBeenCalledWith(
        expect.objectContaining({
          invoiceNo: '42',
          items: [expect.objectContaining({ description: 'Cước Grab' })],
        }),
        'low',
        undefined,
      );
      expect(mockInvoiceRepo.save).not.toHaveBeenCalled();
    });

    it('classifyInvoiceOnly forwards a model override to the AI handler', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue(unposted);
      mockInvoiceAiHandler.classifyInvoiceCategory.mockResolvedValue({
        categoryCode: null,
        confidence: 0,
        reason: 'x',
      });

      await service.classifyInvoiceOnly('inv-b1', 'ag/gemini-3.8-flash-low');

      expect(mockInvoiceAiHandler.classifyInvoiceCategory).toHaveBeenCalledWith(
        expect.any(Object),
        'low',
        'ag/gemini-3.8-flash-low',
      );
    });

    it('classifyAndAutoPost skips the AI when a preClassified result is given', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ ...unposted });
      mockCategoryRepo.findOne.mockResolvedValue({
        id: 'cat-log',
        code: 'OPEX_LOGISTICS',
      });

      const res = await service.classifyAndAutoPost('inv-b1', {
        categoryCode: 'OPEX_LOGISTICS',
        confidence: 0.9,
        reason: 'pre',
      });

      expect(
        mockInvoiceAiHandler.classifyInvoiceCategory,
      ).not.toHaveBeenCalled();
      expect(res.categoryCode).toBe('OPEX_LOGISTICS');
      expect(res.reason).toBe('pre');
    });
  });

  describe('seller memory', () => {
    const inv = {
      id: 'inv-mem',
      invoiceNo: '9',
      direction: 'IN',
      branchId: 'branch-1',
      sellerTaxCode: '0312650437',
      preVatAmount: '100000',
      vatAmount: '10000',
      totalAmount: '110000',
      postingStatus: 'UNPOSTED',
      invoiceDate: '2026-09-25',
      items: [],
    };

    it('uses the remembered category and skips the AI', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ ...inv });
      mockCategoryMemory.recall.mockResolvedValue({
        categoryCode: 'OPEX_LOGISTICS',
        confidence: 0.95,
        reason: 'Theo lịch sử',
        fromMemory: true,
      });
      mockCategoryRepo.findOne.mockResolvedValue({
        id: 'cat-log',
        code: 'OPEX_LOGISTICS',
      });

      const res = await service.classifyAndAutoPost('inv-mem');

      expect(mockCategoryMemory.recall).toHaveBeenCalledWith('0312650437');
      expect(
        mockInvoiceAiHandler.classifyInvoiceCategory,
      ).not.toHaveBeenCalled();
      expect(res.categoryCode).toBe('OPEX_LOGISTICS');
    });

    it('falls through to the AI when nothing is remembered', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ ...inv });
      mockInvoiceAiHandler.classifyInvoiceCategory.mockResolvedValue({
        categoryCode: null,
        confidence: 0,
        reason: 'x',
        fallbackReason: 'AI_ERROR',
      });

      const res = await service.classifyAndAutoPost('inv-mem');

      expect(mockInvoiceAiHandler.classifyInvoiceCategory).toHaveBeenCalled();
      expect(res.isFallback).toBe(true);
    });

    it('classifyInvoiceOnly also prefers memory', async () => {
      mockInvoiceRepo.findOne.mockResolvedValue({ ...inv });
      mockCategoryMemory.recall.mockResolvedValue({
        categoryCode: 'OPEX_ADMIN',
        confidence: 0.95,
        reason: 'mem',
        fromMemory: true,
      });
      const r = await service.classifyInvoiceOnly('inv-mem');
      expect(r.fromMemory).toBe(true);
      expect(
        mockInvoiceAiHandler.classifyInvoiceCategory,
      ).not.toHaveBeenCalled();
    });
  });
});
