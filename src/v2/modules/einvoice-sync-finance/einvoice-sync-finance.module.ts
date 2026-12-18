import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';

import { CompanyProfile } from '@/company-profile/entities/company-profile.entity';
import { R2Module } from '@/r2/r2.module';
import { BranchManagement } from '@/v2/modules/branches-management/entities/branch-management.entity';
import { FileAttachmentsModule } from '@/v2/modules/file-attachments-management/file-attachments-management.module';
import { FinanceInvoice } from '@/v2/modules/invoices-finance/entities/finance-invoice.entity';
import { FinanceInvoiceItem } from '@/v2/modules/invoices-finance/entities/finance-invoice-item.entity';
import { LegacyInvoiceMirror } from '@/v2/modules/invoices-finance/legacy-mirror/legacy-invoice-mirror';
import { NotificationsInboxModule } from '@/v2/modules/notifications-inbox';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';
import { SinvoiceConfig } from '@/sinvoice/entities/sinvoice-config.entity';

import { InvoiceSyncHookRegistry } from './invoice-sync-hook.registry';
import { EinvoiceGdtSyncJob } from './jobs/einvoice-gdt-sync.job';
import { OriginalPdfFetcher } from './original-pdf/original-pdf-fetcher';
import { OriginalPdfHookRegistrar } from './original-pdf/original-pdf-hook.registrar';
import { OriginalPdfProvidersModule } from './original-pdf/original-pdf-providers.module';
import { SinvoiceOriginalPdfClient } from './original-pdf/sinvoice-original-pdf.client';
import { EinvoiceBranchResolver } from './services/einvoice-branch-resolver.service';
import { EinvoiceDetailSyncService } from './services/einvoice-detail-sync.service';
import { EinvoiceGdtSyncService } from './services/einvoice-gdt-sync.service';
import { EinvoiceInvoiceStore } from './services/einvoice-invoice-store.service';
import { EinvoiceOriginalPdfBatchService } from './services/einvoice-original-pdf-batch.service';
import { EinvoiceOriginalPdfService } from './services/einvoice-original-pdf.service';
import { EinvoiceXmlImportService } from './services/einvoice-xml-import.service';
import { EinvoiceXmlInvoiceStore } from './services/einvoice-xml-invoice-store.service';
import { EinvoiceSyncLock } from './services/einvoice-sync-lock.service';
import { EinvoiceSyncNotifier } from './services/einvoice-sync-notifier.service';
import { EinvoiceSyncProgress } from './services/einvoice-sync-progress.service';
import { GdtSessionService } from './services/gdt-session.service';

/**
 * Đồng bộ hóa đơn từ Cổng HĐĐT trên V2: ghi `finance_invoices`, mirror về bảng V1 cùng transaction,
 * cron `einvoice-gdt-sync` và hook sau đồng bộ. Không có route riêng: route portal của V1 ủy quyền sang đây.
 */
@Module({
  imports: [
    TypeOrmModule.forFeature([
      FinanceInvoice,
      FinanceInvoiceItem,
      CompanyProfile,
      BranchManagement,
      RbacPermission,
      RbacUserRole,
      SinvoiceConfig,
    ]),
    R2Module,
    OriginalPdfProvidersModule,
    FileAttachmentsModule,
    NotificationsInboxModule,
  ],
  providers: [
    GdtSessionService,
    EinvoiceBranchResolver,
    LegacyInvoiceMirror,
    EinvoiceInvoiceStore,
    EinvoiceXmlInvoiceStore,
    EinvoiceXmlImportService,
    EinvoiceDetailSyncService,
    EinvoiceSyncLock,
    EinvoiceSyncProgress,
    InvoiceSyncHookRegistry,
    EinvoiceSyncNotifier,
    EinvoiceGdtSyncService,
    EinvoiceGdtSyncJob,
    SinvoiceOriginalPdfClient,
    OriginalPdfFetcher,
    EinvoiceOriginalPdfService,
    EinvoiceOriginalPdfBatchService,
    OriginalPdfHookRegistrar,
  ],
  exports: [
    GdtSessionService,
    EinvoiceGdtSyncService,
    EinvoiceXmlImportService,
    EinvoiceSyncProgress,
    InvoiceSyncHookRegistry,
    EinvoiceOriginalPdfService,
    EinvoiceOriginalPdfBatchService,
  ],
})
export class EinvoiceSyncFinanceModule {}
