import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';

import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { R2Service } from '@/r2/r2.service';
import { FlowEventBus } from '@/v2/core/platform/flow-events';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { LegacyFileRegistrarService } from '@/v2/modules/file-attachments-management/services/legacy-file-registrar.service';
import { LegacyInvoiceMirror } from '@/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';
import { NotificationsPublisherService } from '@/v2/modules/notifications-inbox';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';
import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';
import {
  InvoiceProviderDetectorService,
  ProviderAdapterRegistry,
} from '@/v2/core/engines/einvoice-gdt/original-pdf';

import { InvoiceSyncHookRegistry } from './invoice-sync-hook.registry';
import { EinvoiceGdtSyncJob } from './jobs/einvoice-gdt-sync.job';
import { OriginalPdfFetcher } from './original-pdf/original-pdf-fetcher';
import { OriginalPdfHookRegistrar } from './original-pdf/original-pdf-hook.registrar';
import { SinvoiceOriginalPdfClient } from './original-pdf/sinvoice-original-pdf.client';
import { EinvoiceOriginalPdfBatchService } from './services/einvoice-original-pdf-batch.service';
import { EinvoiceOriginalPdfService } from './services/einvoice-original-pdf.service';
import { EinvoiceBranchResolver } from './services/einvoice-branch-resolver.service';
import { EinvoiceDetailSyncService } from './services/einvoice-detail-sync.service';
import { EinvoiceGdtSyncService } from './services/einvoice-gdt-sync.service';
import { EinvoiceInvoiceStore } from './services/einvoice-invoice-store.service';
import { EinvoiceSyncLock } from './services/einvoice-sync-lock.service';
import { EinvoiceSyncNotifier } from './services/einvoice-sync-notifier.service';
import { EinvoiceSyncProgress } from './services/einvoice-sync-progress.service';
import { EinvoiceXmlImportService } from './services/einvoice-xml-import.service';
import { EinvoiceXmlInvoiceStore } from './services/einvoice-xml-invoice-store.service';
import { GdtSessionService } from './services/gdt-session.service';

describe('EinvoiceSyncFinance DI', () => {
  it('khởi tạo toàn bộ provider của module không lỗi DI', async () => {
    const repo = (entity: unknown) => ({
      provide: getRepositoryToken(entity as any),
      useValue: {},
    });
    const mod = await Test.createTestingModule({
      providers: [
        FlowEventBus,
        GdtSessionService,
        EinvoiceBranchResolver,
        LegacyInvoiceMirror,
        EinvoiceInvoiceStore,
        EinvoiceDetailSyncService,
        EinvoiceSyncLock,
        EinvoiceSyncProgress,
        InvoiceSyncHookRegistry,
        EinvoiceSyncNotifier,
        EinvoiceGdtSyncService,
        EinvoiceGdtSyncJob,
        EinvoiceXmlInvoiceStore,
        EinvoiceXmlImportService,
        SinvoiceOriginalPdfClient,
        OriginalPdfFetcher,
        EinvoiceOriginalPdfService,
        EinvoiceOriginalPdfBatchService,
        OriginalPdfHookRegistrar,
        repo(SinvoiceConfig),
        { provide: InvoiceProviderDetectorService, useValue: {} },
        { provide: ProviderAdapterRegistry, useValue: {} },
        repo(CompanyProfile),
        repo(BranchManagement),
        repo(RbacPermission),
        repo(RbacUserRole),
        { provide: DataSource, useValue: {} },
        { provide: R2Service, useValue: {} },
        { provide: LegacyFileRegistrarService, useValue: {} },
        { provide: NotificationsPublisherService, useValue: {} },
      ],
    }).compile();

    expect(mod.get(EinvoiceGdtSyncJob).jobName).toBe('einvoice-gdt-sync');
    expect(mod.get(GdtSessionService).client).toBeDefined();
    expect(mod.get(EinvoiceOriginalPdfBatchService)).toBeDefined();
    mod.get(OriginalPdfHookRegistrar).onModuleInit();
    expect(mod.get(InvoiceSyncHookRegistry).names()).toContain('original-pdf');
    expect(mod.get(EinvoiceXmlImportService)).toBeDefined();
  });
});
