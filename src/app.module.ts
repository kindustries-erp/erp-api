import { ReportsCoreModule } from './reports-core/reports-core.module';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { AuthModule } from './auth/auth.module';
import { CoreUser } from './users/entities/core-user.entity';
import { UserPreference } from './v2/modules/user-preferences/entities/user-preference.entity';
import { TablePreference } from './v2/modules/table-preferences/entities/table-preference.entity';
import { NotificationInbox } from './v2/modules/notifications-inbox/entities/notification-inbox.entity';
import { RbacRole } from '@/v2/modules/rbac-roles/entities/rbac-role.entity';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';
import { EmployeesCoreModule } from './employees-core/employees-core.module';
import { BusinessPartnersManagementModule } from './v2/modules/business-partners-management/business-partners-management.module';
import { EmployeesManagementModule } from './v2/modules/employees-management/employees-management.module';
import { InventoryCoreModule } from './inventory-core/inventory-core.module';
import { BomCoreModule } from './bom-core/bom-core.module';
import { ModuleConfigModule } from './module-config/module-config.module';
import { PurchaseRequestsCoreModule } from './purchase-requests-core/purchase-requests-core.module';
import { PurchaseOrdersCoreModule } from './purchase-orders-core/purchase-orders-core.module';
import { GoodsReceiptsCoreModule } from './goods-receipts-core/goods-receipts-core.module';
import { GoodsIssuesCoreModule } from './goods-issues-core/goods-issues-core.module';
import { SalesOrdersCoreModule } from './sales-orders-core/sales-orders-core.module';
import { ProductionCoreModule } from './production-core/production-core.module';
import { BranchesManagementModule } from './v2/modules/branches-management/branches-management.module';
import { BanksManagementModule } from './v2/modules/banks-management/banks-management.module';
import { TablePreferencesModule } from './v2/modules/table-preferences/table-preferences.module';
import { UserPreferencesModule } from './v2/modules/user-preferences/user-preferences.module';
import { CalendarEventsModule } from './v2/modules/calendar-events-management/calendar-events.module';
import { NotificationsInboxModule } from './v2/modules/notifications-inbox/notifications-inbox.module';
import { ApprovalsInboxModule } from './v2/modules/approvals-inbox/approvals-inbox.module';
import { FileAttachmentsModule } from './v2/modules/file-attachments-management/file-attachments-management.module';
import { SchedulerJobsModule } from './v2/modules/scheduler-jobs/scheduler-jobs.module';
import { SalesServiceOrdersCoreModule } from './sales-service-orders-core/sales-service-orders-core.module';
import { InventoryStockCoreModule } from './inventory-stock-core/inventory-stock-core.module';
import { ErpMfgCoreModule } from './erp-mfg-core/erp-mfg-core.module';
import { AuditCoreModule } from './audit-core/audit-core.module';
import { UsersAdminModule } from './users-admin/users-admin.module';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { AuditLogsV2Module } from './v2/modules/audit-logs/audit-logs-v2.module';
import { FlowEventsModule } from './v2/core/platform/flow-events';
import { GlobalAuditInterceptor as GlobalAuditInterceptorV1 } from './audit-core/interceptors/global-audit.interceptor';
import { GlobalAuditInterceptor as GlobalAuditInterceptorV2 } from './v2/modules/audit-logs/interceptors/global-audit.interceptor';
import { RbacRolesModule } from './v2/modules/rbac-roles/rbac-roles.module';
import { BasicMastersCoreModule } from './basic-masters-core/basic-masters-core.module';
import { DocumentDependenciesCoreModule } from './document-dependencies-core/document-dependencies-core.module';
import { ErpInvoicesCoreModule } from './erp-invoices-core/erp-invoices-core.module';
import { ErpAttachmentsCoreModule } from './erp-attachments-core/erp-attachments-core.module';
import { CompanyProfileModule } from './company-profile/company-profile.module';
import { FilesModule } from './files/files.module';
import { ScheduleModule } from '@nestjs/schedule';
import { CommonModule } from './common/common.module';
import { TagsCoreModule } from './tags-core/tags-core.module';
import { BankTransactionsCoreModule } from './bank-transactions-core/bank-transactions-core.module';
import { KgaraApiCoreModule } from './kgara-api-core/kgara-api-core.module';
import { AccountingCoreModule } from './accounting-core/accounting-core.module';
import { PublicWarrantyModule } from './public-warranty/public-warranty.module';
import { NotificationsModule } from './notifications/notifications.module';
import { DashboardCoreModule } from './dashboard-core/dashboard-core.module';
import { InventoryAdjustmentsCoreModule } from './inventory-adjustments-core/inventory-adjustments-core.module';
import { SinvoiceModule } from './sinvoice/sinvoice.module';
import { EmailIngestModule } from './email-ingest/email-ingest.module';
import { OperatingExpensesCoreModule } from './operating-expenses-core/operating-expenses-core.module';
import { VinfastPartsModule } from './vinfast-parts/vinfast-parts.module';
import { AppConfigModule } from './app-config/app-config.module';
import { SystemOperationsCoreModule } from './system-operations-core/system-operations-core.module';
import { AiHubCoreModule } from './ai-hub-core/ai-hub-core.module';
import { FinanceInvoicesModule } from './v2/modules/invoices-finance/invoices-finance.module'; // api-v2-module:invoices-finance:app-imports
import { InvoiceDebtsFinanceModule } from './v2/modules/invoice-debts-finance/invoice-debts-finance.module'; // api-v2-module:invoice-debts-finance:app-imports
import { EinvoiceSyncFinanceModule } from './v2/modules/einvoice-sync-finance/einvoice-sync-finance.module';
import { InventoryMovementsGarageInvoiceLedgerModule } from './v2/modules/inventory-movements-garage-invoice-ledger/inventory-movements-garage-invoice-ledger.module';
import { AdminDashboardModule } from './v2/modules/admin-dashboard/admin-dashboard.module';
import { GarageGoodsReceiptsCoreModule } from './v2/modules/goods-receipts-garage/goods-receipts-garage-core.module'; // api-v2-module:goods-receipts-garage:app-imports
import { ProcurementRequestsModule } from './v2/modules/procurement-requests-erp/procurement-requests-erp.module'; // procurement:pr-module
import { ProcurementOrdersModule } from './v2/modules/procurement-orders-erp/procurement-orders-erp.module'; // procurement:po-module
import { GarageProcurementRequestsModule } from './v2/modules/procurement-requests-garage/procurement-requests-garage.module'; // procurement:garage-pr-module
import { GarageProcurementOrdersModule } from './v2/modules/procurement-orders-garage/procurement-orders-garage.module'; // procurement:garage-po-module
import { InventoryMovementsGarageReceiptsModule } from './v2/modules/inventory-movements-garage-receipts/inventory-movements-garage-receipts.module'; // api-v2-module:inventory-movements-garage-receipts:app-imports
import { InventoryMovementsGarageVouchersModule } from './v2/modules/inventory-movements-garage-vouchers/inventory-movements-garage-vouchers.module'; // api-v2-module:inventory-movements-garage-vouchers:app-imports
import { InventoryMovementsGarageIssuesModule } from './v2/modules/inventory-movements-garage-issues/inventory-movements-garage-issues.module'; // api-v2-module:inventory-movements-garage-issues:app-imports
import { InventoryMovementsGarageTransfersModule } from './v2/modules/inventory-movements-garage-transfers/inventory-movements-garage-transfers.module'; // api-v2-module:inventory-movements-garage-transfers:app-imports
import { GoodsReceiptInvoicesGarageModule } from './v2/modules/goods-receipt-invoices-garage/goods-receipt-invoices-garage.module'; // api-v2-module:goods-receipt-invoices-garage:app-imports
import { WarehousesGarageModule } from './v2/modules/warehouses-garage/warehouses-garage.module'; // api-v2-module:warehouses-garage:app-imports
import { InventoryMovementsGarageAdjustmentsModule } from './v2/modules/inventory-movements-garage-adjustments/inventory-movements-garage-adjustments.module'; // api-v2-module:inventory-movements-garage-adjustments:app-imports
import { LoansModule } from './v2/modules/loans-tool/loans.module'; // api-v2-module:loans:app-imports
import { SpreadsheetPersonalModule } from './v2/modules/spreadsheet-personal/spreadsheet-personal.module';
import { ItemsGarageModule } from './v2/modules/items-garage/items-garage.module'; // api-v2-module:items-garage:app-imports
import { AiHubGatewayModule } from './v2/modules/ai-hub-gateway/ai-hub-gateway.module'; // api-v2-module:ai-hub-gateway:app-imports
import { AiHubGarageModule } from './v2/modules/ai-hub-garage/ai-hub-garage.module'; // api-v2-module:ai-hub-garage:app-imports
import { CashflowGarageModule } from './v2/modules/cashflow-garage/cashflow-garage.module'; // api-v2-module:cashflow-garage:app-imports
import { CaseSettlementProcessGarageModule } from './v2/modules/case-settlement-process-garage/case-settlement-process-garage.module';
import { DebtInvoicesGarageModule } from './v2/modules/debt-invoices-garage/debt-invoices-garage.module';
import { DebtDiagnosisGarageModule } from './v2/modules/debt-diagnosis-garage/debt-diagnosis-garage.module';
import { ReconciliationGarageModule } from './v2/modules/cashflow-garage/reconciliation/reconciliation-garage.module';
import { CashflowVouchersManagementModule } from './v2/modules/cashflow-vouchers-management/cashflow-vouchers-management.module'; // api-v2-module:cashflow-vouchers-management:app-imports
import { EinvoiceDraftsFinanceModule } from './v2/modules/einvoice-drafts-finance/einvoice-drafts-finance.module'; // api-v2-module:einvoice-drafts-finance:app-imports
import { CashflowLinksFlowFinanceModule } from './v2/modules/cashflow-links-flow-finance/cashflow-links-flow-finance.module'; // api-v2-module:cashflow-links-flow-finance:app-imports
import { NetoffFlowFinanceModule } from './v2/modules/netoff-flow-finance/netoff-flow-finance.module';
import { CasesGarageModule } from './v2/modules/cases-garage/cases-garage.module'; // api-v2-module:cases-garage:app-imports
import { OperatingExpensesGarageModule } from './v2/modules/operating-expenses-garage/operating-expenses-garage.module'; // api-v2-module:operating-expenses-garage:app-imports
import { VehicleCheckTemplatesGarageModule } from './v2/modules/vehicle-check-templates-garage/vehicle-check-templates-garage.module';
import { UsersManagementModule } from './v2/modules/users-management/users-management.module'; // api-v2-module:users-management:app-imports
import { AuthSessionsModule } from './v2/modules/auth-sessions/auth-sessions.module'; // api-v2-module:auth-sessions:app-imports
import { CompanyProfileManagementModule } from './v2/modules/company-profile-management/company-profile-management.module'; // api-v2-module:company-profile-management:app-imports
import { VatRateSettingsModule } from './v2/modules/vat-rate-settings/vat-rate-settings.module'; // api-v2-module:vat-rate-settings:app-imports
import {
  isPgSslDisabled,
  resolvePgConnection,
} from './db/pg-connection.helper';
import { GarageCustomersModule } from './v2/modules/customers-garage/garage-customers.module';
import { CustomerCareGarageModule } from './v2/modules/customer-care-garage/customer-care-garage.module';
import { ChartOfAccountsManagementModule } from './v2/modules/chart-of-accounts-management/chart-of-accounts-management.module'; // api-v2-module:chart-of-accounts-management:app-imports
import { FixedAssetsFinanceModule } from './v2/modules/fixed-assets-finance/fixed-assets-finance.module';
import { AttendanceManagementModule } from './v2/modules/attendance-management/attendance-management.module';
import { PayrollFinanceModule } from './v2/modules/payroll-finance/payroll-finance.module';
import { SocialInsuranceFinanceModule } from './v2/modules/social-insurance-finance/social-insurance-finance.module';
import { JournalEntriesFinanceModule } from './v2/modules/journal-entries-finance/journal-entries-finance.module';
import { FinancialStatementsFinanceModule } from './v2/modules/financial-statements-finance/financial-statements-finance.module';
import { PostingRulesFinanceModule } from './v2/modules/posting-rules-finance/posting-rules-finance.module';
import { PostingFlowFinanceModule } from './v2/modules/posting-flow-finance/posting-flow-finance.module';
// plop:api-v2-imports

@Module({
  imports: [
    ScheduleModule.forRoot(),
    SystemOperationsCoreModule,
    ReportsCoreModule,
    CommonModule,
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        const databaseUrl = configService.get<string>('DATABASE_URL');
        const dbSsl = configService.get<string>('DB_SSL');
        const isSslDisabled = isPgSslDisabled(databaseUrl, dbSsl);

        if (databaseUrl) {
          return {
            type: 'postgres' as const,
            schema: 'public',
            url: resolvePgConnection(databaseUrl, dbSsl).url,
            entities: [
              CoreUser,
              UserPreference,
              TablePreference,
              NotificationInbox,
              RbacRole,
              RbacPermission,
              RbacUserRole,
            ],
            synchronize: false,
            ssl: isSslDisabled ? false : { rejectUnauthorized: false },
            extra: isSslDisabled ? {} : { ssl: { rejectUnauthorized: false } },
            autoLoadEntities: true,
            retryAttempts: 2,
          };
        }

        return {
          type: 'postgres' as const,
          schema: 'public',
          host: configService.get<string>('DB_HOST', '127.0.0.1'),
          port: Number(configService.get<number>('DB_PORT', 5432)),
          username: configService.get<string>('DB_USER', 'postgres'),
          password: configService.get<string>('DB_PASSWORD', ''),
          database: configService.get<string>('DB_DATABASE', 'erp_core'),
          entities: [
            CoreUser,
            UserPreference,
            TablePreference,
            NotificationInbox,
            RbacRole,
            RbacPermission,
            RbacUserRole,
          ],
          synchronize: false,
          ssl:
            configService.get<string>('DB_SSL') === 'true'
              ? { rejectUnauthorized: false }
              : false,
          extra:
            configService.get<string>('DB_SSL') === 'true'
              ? { ssl: { rejectUnauthorized: false } }
              : {},
          autoLoadEntities: true,
          retryAttempts: 2,
        };
      },
    }),
    AuthModule,
    EmployeesCoreModule,
    BusinessPartnersManagementModule,
    EmployeesManagementModule,
    InventoryCoreModule,
    ErpInvoicesCoreModule,
    ErpAttachmentsCoreModule,
    ErpMfgCoreModule,
    BomCoreModule,
    ModuleConfigModule,
    PurchaseRequestsCoreModule,
    PurchaseOrdersCoreModule,
    GoodsReceiptsCoreModule,
    GoodsIssuesCoreModule,
    SalesOrdersCoreModule,
    ProductionCoreModule,
    BranchesManagementModule,
    BanksManagementModule,
    TablePreferencesModule,
    UserPreferencesModule,
    CalendarEventsModule,
    SchedulerJobsModule,
    NotificationsInboxModule, // api-v2-module:notifications-inbox:module
    ApprovalsInboxModule, // api-v2-module:approvals-inbox:module
    FileAttachmentsModule, // api-v2-module:file-attachments:module
    SalesServiceOrdersCoreModule,
    InventoryStockCoreModule,
    ErpMfgCoreModule,
    AuditCoreModule,
    AuditLogsV2Module,
    FlowEventsModule,
    UsersAdminModule,
    RbacRolesModule,
    BasicMastersCoreModule,
    DocumentDependenciesCoreModule,
    ErpInvoicesCoreModule,
    CompanyProfileModule,
    FilesModule,
    TagsCoreModule,
    BankTransactionsCoreModule,
    KgaraApiCoreModule,
    AccountingCoreModule,
    PublicWarrantyModule,
    NotificationsModule,
    DashboardCoreModule,
    InventoryAdjustmentsCoreModule,
    SinvoiceModule,
    EmailIngestModule,
    OperatingExpensesCoreModule,
    VinfastPartsModule,
    AppConfigModule,
    AiHubCoreModule,
    FinanceInvoicesModule, // api-v2-module:invoices-finance:app-modules
    InvoiceDebtsFinanceModule, // api-v2-module:invoice-debts-finance:app-modules
    EinvoiceSyncFinanceModule,
    InventoryMovementsGarageInvoiceLedgerModule,
    AdminDashboardModule,
    GarageGoodsReceiptsCoreModule, // api-v2-module:goods-receipts-garage:app-modules
    ProcurementRequestsModule, // procurement:pr-module-register
    ProcurementOrdersModule, // procurement:po-module-register
    GarageProcurementRequestsModule, // procurement:garage-pr-module-register
    GarageProcurementOrdersModule, // procurement:garage-po-module-register
    InventoryMovementsGarageReceiptsModule, // api-v2-module:inventory-movements-garage-receipts:app-modules
    InventoryMovementsGarageVouchersModule, // api-v2-module:inventory-movements-garage-vouchers:app-modules
    InventoryMovementsGarageIssuesModule, // api-v2-module:inventory-movements-garage-issues:app-modules
    InventoryMovementsGarageTransfersModule, // api-v2-module:inventory-movements-garage-transfers:app-modules
    GoodsReceiptInvoicesGarageModule, // api-v2-module:goods-receipt-invoices-garage:app-modules
    WarehousesGarageModule, // api-v2-module:warehouses-garage:app-modules
    InventoryMovementsGarageAdjustmentsModule, // api-v2-module:inventory-movements-garage-adjustments:app-modules
    LoansModule, // api-v2-module:loans:app-modules
    SpreadsheetPersonalModule,
    ItemsGarageModule, // api-v2-module:items-garage:app-modules
    AiHubGatewayModule, // api-v2-module:ai-hub-gateway:app-modules
    AiHubGarageModule, // api-v2-module:ai-hub-garage:app-modules
    CashflowGarageModule, // api-v2-module:cashflow-garage:app-modules
    DebtDiagnosisGarageModule,
    DebtInvoicesGarageModule,
    CaseSettlementProcessGarageModule,
    ReconciliationGarageModule,
    CashflowVouchersManagementModule, // api-v2-module:cashflow-vouchers-management:app-modules
    EinvoiceDraftsFinanceModule, // api-v2-module:einvoice-drafts-finance:app-modules
    CashflowLinksFlowFinanceModule, // api-v2-module:cashflow-links-flow-finance:app-modules
    NetoffFlowFinanceModule,
    CasesGarageModule, // api-v2-module:cases-garage:app-modules
    OperatingExpensesGarageModule, // api-v2-module:operating-expenses-garage:app-modules
    VehicleCheckTemplatesGarageModule,
    UsersManagementModule, // api-v2-module:users-management:app-modules
    AuthSessionsModule, // api-v2-module:auth-sessions:app-modules
    CompanyProfileManagementModule, // api-v2-module:company-profile-management:app-modules
    VatRateSettingsModule, // api-v2-module:vat-rate-settings:app-modules
    GarageCustomersModule,
    CustomerCareGarageModule,
    ChartOfAccountsManagementModule, // api-v2-module:chart-of-accounts-management:app-modules
    JournalEntriesFinanceModule,
    FixedAssetsFinanceModule,
    AttendanceManagementModule,
    PayrollFinanceModule,
    SocialInsuranceFinanceModule,
    FinancialStatementsFinanceModule,
    PostingRulesFinanceModule,
    PostingFlowFinanceModule,
    // plop:api-v2-modules
  ],
  controllers: [AppController],
  providers: [
    AppService,
    // V1 ghi route ngoài /api/v2 vào `erp_audit_logs`; V2 chỉ ghi /api/v2 vào `audit_logs`.
    {
      provide: APP_INTERCEPTOR,
      useClass: GlobalAuditInterceptorV1,
    },
    {
      provide: APP_INTERCEPTOR,
      useClass: GlobalAuditInterceptorV2,
    },
  ],
})
export class AppModule {}
