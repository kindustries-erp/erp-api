import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { isPgSslDisabled, resolvePgConnection } from './pg-connection.helper';
import { CoreUser } from '../users/entities/core-user.entity';
import { UserPreference } from '@/v2/modules/user-preferences/entities/user-preference.entity';
import { TablePreference } from '@/v2/modules/table-preferences/entities/table-preference.entity';
import { NotificationInbox } from '@/v2/modules/notifications-inbox/entities/notification-inbox.entity';
import { FileAttachment } from '@/v2/modules/file-attachments-management/entities/file-attachment.entity';
import { FileAttachmentSettings } from '@/v2/modules/file-attachments-management/entities/file-attachment-settings.entity';
import { CoreRefreshToken } from '../auth/entities/core-refresh-token.entity';
import { RbacRole } from '@/v2/modules/rbac-roles/entities/rbac-role.entity';
import { RbacPermission } from '@/v2/modules/rbac-roles/entities/rbac-permission.entity';
import { RbacUserRole } from '@/v2/modules/rbac-roles/entities/rbac-user-role.entity';
import { ErpEmployee } from '../employees-core/entities/erp_employee.entity';
import { BusinessPartner } from '@/v2/core/data/business-partners';
import { EmployeeManagement } from '@/v2/modules/employees-management/entities/employee-management.entity';
import { ErpInventoryItem } from '../inventory-core/entities/erp_inventory_item.entity';
import { ErpInventoryTransaction } from '../inventory-core/entities/erp_inventory_transaction.entity';
import { ErpInventoryBalance } from '../inventory-core/entities/erp_inventory_balance.entity';
import { ErpBom } from '../bom-core/entities/erp_bom.entity';
import { ErpBomLine } from '../bom-core/entities/erp_bom_line.entity';
import { ErpModuleCategory } from '../module-config/entities/erp_module_category.entity';
import { ErpModuleAttributeDef } from '../module-config/entities/erp_module_attribute_def.entity';
import { ErpEntityAttributeValue } from '../module-config/entities/erp_entity_attribute_value.entity';
import { ErpPurchaseRequest } from '../purchase-requests-core/entities/erp_purchase_request.entity';
import { ErpPurchaseRequestLine } from '../purchase-requests-core/entities/erp_purchase_request_line.entity';
import { ErpPurchaseOrder } from '../purchase-orders-core/entities/erp_purchase_order.entity';
import { ErpPurchaseOrderLine } from '../purchase-orders-core/entities/erp_purchase_order_line.entity';
import { ErpGoodsReceipt } from '../goods-receipts-core/entities/erp_goods_receipt.entity';
import { ErpGoodsReceiptLine } from '../goods-receipts-core/entities/erp_goods_receipt_line.entity';
import { ErpGoodsIssue } from '../goods-issues-core/entities/erp_goods_issue.entity';
import { ErpGoodsIssueLine } from '../goods-issues-core/entities/erp_goods_issue_line.entity';
import { ErpSalesOrder } from '../sales-orders-core/entities/erp_sales_order.entity';
import { ErpSalesOrderLine } from '../sales-orders-core/entities/erp_sales_order_line.entity';
import { ErpProductionOrder } from '../production-core/entities/erp_production_order.entity';
import { ErpProductionOrderMaterial } from '../production-core/entities/erp_production_order_material.entity';
import { ErpInvoice } from '../erp-invoices-core/entities/erp_invoice.entity';
import { ErpEInvoiceSync } from '../erp-invoices-core/entities/erp_einvoice_sync.entity';
import { ErpInvoiceItem } from '../erp-invoices-core/entities/erp_invoice_item.entity';
import { ErpInvoiceVoucherNetOff } from '../erp-invoices-core/entities/erp_invoice_voucher_netoff.entity';
import { ErpInvoiceAdjustmentNetOff } from '../erp-invoices-core/entities/erp_invoice_adjustment_netoff.entity';
import { CompanyProfile } from '../company-profile/entities/company-profile.entity';
import { CompanyProfileManagement } from '@/v2/modules/company-profile-management/entities/company-profile-management.entity';
import { SysFile } from '../files/entities/sys-file.entity';
import { ErpInventoryTrackingSerial } from '../inventory-core/entities/erp_inventory_tracking_serial.entity';
import { ErpInventoryTrackingLot } from '../inventory-core/entities/erp_inventory_tracking_lot.entity';
import { ErpInventoryTrackingCustom } from '../inventory-core/entities/erp_inventory_tracking_custom.entity';
import { ErpTrackingPolicy } from '../inventory-core/entities/erp_tracking_policy.entity';
import { BranchManagement } from '../v2/modules/branches-management/entities/branch-management.entity';
import { BranchUnit } from '../v2/modules/branches-management/entities/branch-unit.entity';
import { BranchManagementExternalLink } from '../v2/modules/branches-management/entities/branch-management-external-link.entity';
import { BankManagement } from '../v2/modules/banks-management/entities/bank-management.entity';
import { ErpAuditLog } from '../audit-core/entities/erp-audit-log.entity';
import { AuditLog } from '../v2/modules/audit-logs/entities/audit-log.entity';
import { ErpItemType } from '../inventory-core/entities/erp_item_type.entity';
import { ErpUom } from '../inventory-core/entities/erp_uom.entity';
import { ErpVehicle } from '../erp-mfg-core/entities/erp_vehicle.entity';
import { SysTag } from '../tags-core/entities/sys_tag.entity';
import { SysEntityTag } from '../tags-core/entities/sys_entity_tag.entity';
import {
  FinanceBankAccount,
  FinanceBankAccountBalance,
  FinanceCashBook,
  FinanceCashBookBalance,
  FinanceImportBatch,
  FinanceStatementFile,
} from '../v2/modules/cashflow-vouchers-management/entities/finance-masters';
import { ErpBankAccount } from '../bank-transactions-core/entities/erp_bank_account.entity';
import { ErpCashBook } from '../bank-transactions-core/entities/erp_cash_book.entity';
import { ErpBankTransaction } from '../bank-transactions-core/entities/erp_bank_transaction.entity';
import { ErpBankAccountBalance } from '../bank-transactions-core/entities/erp_bank_account_balance.entity';
import { ErpCashBookBalance } from '../bank-transactions-core/entities/erp_cash_book_balance.entity';
import { KgaraAuth } from '../kgara-api-core/entities/kgara_auth.entity';
import { KgaraBranch } from '../kgara-api-core/entities/kgara_branch.entity';
import { KgaraCase } from '../kgara-api-core/entities/kgara_case.entity';
import { KgaraReceivable } from '../kgara-api-core/entities/kgara_receivable.entity';
import { KgaraPayable } from '../kgara-api-core/entities/kgara_payable.entity';
import { KgaraCaseService } from '../kgara-api-core/entities/kgara_case_service.entity';
import { KgaraCaseLinkedInvoice } from '../kgara-api-core/entities/kgara_case_linked_invoice.entity';
import { GwSyncRun } from '../kgara-api-core/entities/kgara_sync_run.entity';
import { KgaraGrossProfit } from '../kgara-api-core/entities/kgara_gross_profit.entity';
import { KgaraCaseSettlement } from '../kgara-api-core/entities/kgara_case_settlement.entity';
import { KgaraOperatingExpense } from '../kgara-api-core/entities/kgara_operating_expense.entity';
import { KgaraCashflowVoucher } from '../kgara-api-core/entities/kgara_cashflow_voucher.entity';
import { ErpChartOfAccount } from '../accounting-core/entities/erp_chart_of_account.entity';
import { ErpJournalEntry } from '../accounting-core/entities/erp_journal_entry.entity';
import { ErpJournalEntryLine } from '../accounting-core/entities/erp_journal_entry_line.entity';
import { ErpSerialLifecycle } from '../inventory-core/entities/erp_serial_lifecycle.entity';
import { CoreNotification } from '../notifications/entities/core-notification.entity';
import { ErpInventoryAdjustment } from '../inventory-adjustments-core/entities/erp_inventory_adjustment.entity';
import { ErpInventoryAdjustmentLine } from '../inventory-adjustments-core/entities/erp_inventory_adjustment_line.entity';
import { SinvoiceDraft } from '../sinvoice/entities/sinvoice-draft.entity';
import { SinvoiceConfig } from '../sinvoice/entities/sinvoice-config.entity';
import { ErpAttachment } from '../erp-attachments-core/entities/erp_attachment.entity';
import { ErpInvoiceAttachment } from '../erp-invoices-core/entities/erp_invoice_attachment.entity';
import { ErpEmailMessage } from '../email-ingest/entities/erp_email_message.entity';
import { ErpEmailAttachment } from '../email-ingest/entities/erp_email_attachment.entity';
import { VinfastPartsCatalog } from '../vinfast-parts/entities/vinfast-parts-catalog.entity';
import { VinfastPartsLedger } from '../vinfast-parts/entities/vinfast-parts-ledger.entity';
import { ErpOperatingExpense } from '../operating-expenses-core/entities/erp_operating_expense.entity';
import { ErpSystemOperation } from '../system-operations-core/entities/erp_system_operation.entity';
import { ErpAiConfig } from '../ai-hub-core/entities/erp-ai-config.entity';
import { ErpAiLog } from '../ai-hub-core/entities/erp-ai-log.entity';
import { ErpAiPromptTemplate } from '../ai-hub-core/entities/erp-ai-prompt-template.entity';
import {
  FinanceInvoice,
  FinanceInvoiceItem,
} from '@/v2/modules/invoices-finance/entities'; // api-v2-module:invoices-finance:entity-imports
import { GarageGoodsReceipt } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt.entity'; // api-v2-module:goods-receipts-garage:entity-imports
import { GarageGoodsReceiptLine } from '@/v2/modules/goods-receipts-garage/entities/garage-goods-receipt-line.entity';
import { GarageInventoryBalance } from '@/v2/modules/goods-receipts-garage/entities/garage-inventory-balance.entity';
import { DebtGarage } from '@/v2/modules/cashflow-garage/entities/debt-garage.entity';
import { DebtAllocationGarage } from '@/v2/modules/cashflow-garage/entities/debt-allocation-garage.entity';
import { CaseGarage } from '@/v2/modules/cases-garage/entities/case-garage.entity';
import { CaseInvoiceLinkGarage } from '@/v2/modules/cases-garage/entities/case-invoice-link-garage.entity';
import { CaseLineGarage } from '@/v2/modules/cases-garage/entities/case-line-garage.entity';
import { CaseInvoiceLineGarage } from '@/v2/modules/cases-garage/entities/case-invoice-line-garage.entity';
import { EinvoiceDraftFinance } from '@/v2/modules/einvoice-drafts-finance/entities/einvoice-draft-finance.entity';
import { CaseProgressLogGarage } from '@/v2/modules/cases-garage/entities/case-progress-log-garage.entity';
import { CashflowVoucherGarage } from '@/v2/modules/cashflow-garage/entities/cashflow-voucher-garage.entity';
import { CashflowPartnerGarage } from '@/v2/modules/cashflow-garage/entities/cashflow-partner-garage.entity';
import { CashflowVoucherCaseSplitGarage } from '@/v2/modules/cashflow-garage/entities/cashflow-voucher-case-split-garage.entity';
import { CashflowVoucherManagement } from '@/v2/modules/cashflow-vouchers-management/entities/cashflow-voucher-management.entity';
import { CashflowInvoiceLink } from '@/v2/modules/cashflow-vouchers-management/entities/cashflow-invoice-link.entity';
import { NetoffAllocation } from '@/v2/modules/netoff-flow-finance/entities/netoff-allocation.entity';
import { ReconciliationBatchFinance } from '@/v2/modules/netoff-flow-finance/entities/reconciliation-batch-finance.entity';
import { ReconciliationBatchGarage } from '@/v2/modules/cashflow-garage/reconciliation/entities/reconciliation-batch-garage.entity';
import { EinvoiceSyncRunFinance } from '@/v2/modules/einvoice-sync-finance/entities/einvoice-sync-run-finance.entity';
import { EinvoiceSyncRunLineFinance } from '@/v2/modules/einvoice-sync-finance/entities/einvoice-sync-run-line-finance.entity';
import { OperatingExpenseGarage } from '@/v2/modules/operating-expenses-garage/entities/operating-expense-garage.entity';
import { VehicleCheckTemplateGarage } from '@/v2/modules/vehicle-check-templates-garage/entities/vehicle-check-template.entity';
import { VehicleReceptionGarage } from '@/v2/modules/cases-garage/entities/vehicle-reception.entity';
import { VehicleReceptionCheckGarage } from '@/v2/modules/cases-garage/entities/vehicle-reception-check.entity';
import { VehicleReceptionPhotoGarage } from '@/v2/modules/cases-garage/entities/vehicle-reception-photo.entity';
import { CommissionSettlementGarage } from '@/v2/modules/cashflow-garage/entities/commission-settlement-garage.entity';
import { DebtDiagnosisConfirmationGarage } from '@/v2/modules/debt-diagnosis-garage/entities/debt-diagnosis-confirmation-garage.entity';
import { ApprovalEvent } from '@/v2/modules/approval-management/entities/approval-event.entity';
import { ApprovalSetting } from '@/v2/modules/approval-management/entities/approval-setting.entity';
import { ProcurementRequest } from '@/v2/modules/procurement-requests-erp/entities/procurement-request.entity';
import { ProcurementRequestLine } from '@/v2/modules/procurement-requests-erp/entities/procurement-request-line.entity';
import { ProcurementOrder } from '@/v2/modules/procurement-orders-erp/entities/procurement-order.entity';
import { ProcurementOrderLine } from '@/v2/modules/procurement-orders-erp/entities/procurement-order-line.entity';
import { ProcurementOrderAcceptance } from '@/v2/modules/procurement-orders-erp/entities/procurement-order-acceptance.entity';
import { GarageProcurementRequest } from '@/v2/modules/procurement-requests-garage/entities/procurement-request.entity';
import { GarageProcurementRequestLine } from '@/v2/modules/procurement-requests-garage/entities/procurement-request-line.entity';
import { GarageProcurementOrder } from '@/v2/modules/procurement-orders-garage/entities/procurement-order.entity';
import { GarageProcurementOrderLine } from '@/v2/modules/procurement-orders-garage/entities/procurement-order-line.entity';
import { GarageProcurementOrderAcceptance } from '@/v2/modules/procurement-orders-garage/entities/procurement-order-acceptance.entity';
import { InventoryMovementsGarageReceiptLine } from '@/v2/modules/inventory-movements-garage-receipts/entities/inventory-movements-garage-receipt-line.entity';
import { InventoryMovementsGarageIssueLine } from '@/v2/modules/inventory-movements-garage-issues/entities/inventory-movements-garage-issue-line.entity';
import { InventoryMovementsGarageAdjustmentLine } from '@/v2/modules/inventory-movements-garage-adjustments/entities/inventory-movements-garage-adjustment-line.entity';
import { InventoryMovementsGarageBalance } from '@/v2/modules/inventory-movements-garage-ledger/entities/inventory-movements-garage-balance.entity';
import { InventoryMovementsGarageTransaction } from '@/v2/modules/inventory-movements-garage-ledger/entities/inventory-movements-garage-transaction.entity';
import { InventoryMovementsGarageCostLayer } from '@/v2/modules/inventory-movements-garage-ledger/entities/inventory-movements-garage-cost-layer.entity';
import { GarageInvoiceStockBalance } from '@/v2/modules/inventory-movements-garage-invoice-ledger/entities/garage-invoice-stock-balance.entity';
import { GarageInvoiceStockTransaction } from '@/v2/modules/inventory-movements-garage-invoice-ledger/entities/garage-invoice-stock-transaction.entity';
import { GarageInvoiceStockCostLayer } from '@/v2/modules/inventory-movements-garage-invoice-ledger/entities/garage-invoice-stock-cost-layer.entity';
import { InvoiceItemLinkGarage } from '@/v2/modules/inventory-movements-garage-invoice-ledger/entities/invoice-item-link-garage.entity';
import { ItemInvoiceAliasGarage } from '@/v2/modules/inventory-movements-garage-invoice-ledger/entities/item-invoice-alias-garage.entity';
import { InventoryMovementsGarageReceipt } from '@/v2/modules/inventory-movements-garage-receipts/entities/inventory-movements-garage-receipt.entity'; // api-v2-module:inventory-movements-garage-receipts:entity-imports
import { InventoryMovementsGarageIssue } from '@/v2/modules/inventory-movements-garage-issues/entities/inventory-movements-garage-issue.entity'; // api-v2-module:inventory-movements-garage-issues:entity-imports
import { InventoryMovementsGarageAdjustment } from '@/v2/modules/inventory-movements-garage-adjustments/entities/inventory-movements-garage-adjustment.entity'; // api-v2-module:inventory-movements-garage-adjustments:entity-imports
import {
  LoanEntity,
  LoanPaymentEntity,
} from '@/v2/modules/loans-tool/entities'; // api-v2-module:loans:entity-imports
import { GarageItem } from '@/v2/modules/items-garage/entities/garage-item.entity'; // api-v2-module:items-garage:entity-imports
import { GarageItemGroup } from '@/v2/modules/items-garage/entities/garage-item-group.entity';
import { AiHubUsageLog } from '@/v2/modules/ai-hub-gateway/entities/ai-hub-usage-log.entity'; // api-v2-module:ai-hub-gateway:entity-imports
import { UsersManagement } from '@/v2/modules/users-management/entities/users-management.entity'; // api-v2-module:users-management:entity-imports
import { AuthSession } from '@/v2/modules/auth-sessions/entities/auth-session.entity'; // api-v2-module:auth-sessions:entity-imports
import { GarageCustomer } from '@/v2/modules/customers-garage/entities/garage-customer.entity';
import { VatRateSetting } from '@/v2/modules/vat-rate-settings/entities/vat-rate-setting.entity';
import { CustomerCareSettingGarage } from '@/v2/modules/customer-care-garage/entities/customer-care-setting-garage.entity';
import { CustomerCareMessageGarage } from '@/v2/modules/customer-care-garage/entities/customer-care-message-garage.entity';
import { CustomerCareFeedbackGarage } from '@/v2/modules/customer-care-garage/entities/customer-care-feedback-garage.entity';
import { CustomerCareOptOutGarage } from '@/v2/modules/customer-care-garage/entities/customer-care-opt-out-garage.entity';
import { SpreadsheetPersonalEntity } from '@/v2/modules/spreadsheet-personal/entities';
import { ChartOfAccount } from '@/v2/modules/chart-of-accounts-management/entities/chart-of-account.entity'; // api-v2-module:chart-of-accounts-management:entity-imports
import { AccountClassificationRule } from '@/v2/modules/chart-of-accounts-management/entities/account-classification-rule.entity';
import { PostingRuleEntity } from '@/v2/modules/posting-rules-finance/entities/posting-rule.entity';
import { PostingRuleLineEntity } from '@/v2/modules/posting-rules-finance/entities/posting-rule-line.entity';
import { JournalEntryEntity } from '@/v2/modules/journal-entries-finance/entities/journal-entry.entity';
import { JournalEntryLineEntity } from '@/v2/modules/journal-entries-finance/entities/journal-entry-line.entity';
// plop:api-v2-entity-imports
const entities = [
  ApprovalEvent,
  ApprovalSetting,
  ProcurementRequest,
  ProcurementRequestLine,
  ProcurementOrder,
  ProcurementOrderLine,
  ProcurementOrderAcceptance,
  GarageProcurementRequest,
  GarageProcurementRequestLine,
  GarageProcurementOrder,
  GarageProcurementOrderLine,
  GarageProcurementOrderAcceptance,
  CoreUser,
  UserPreference,
  TablePreference,
  CoreRefreshToken,
  RbacRole,
  RbacPermission,
  RbacUserRole,
  ErpSystemOperation,
  ErpAiConfig,
  ErpAiLog,
  ErpAiPromptTemplate,
  ErpEmployee,
  BusinessPartner,
  EmployeeManagement,
  ErpOperatingExpense,
  ErpInventoryItem,
  ErpInventoryTransaction,
  ErpInventoryBalance,
  ErpBom,
  ErpBomLine,
  ErpModuleCategory,
  ErpModuleAttributeDef,
  ErpEntityAttributeValue,
  ErpPurchaseRequest,
  ErpPurchaseRequestLine,
  ErpPurchaseOrder,
  ErpPurchaseOrderLine,
  ErpGoodsReceipt,
  ErpGoodsReceiptLine,
  ErpGoodsIssue,
  ErpGoodsIssueLine,
  ErpSalesOrder,
  ErpSalesOrderLine,
  ErpProductionOrder,
  ErpProductionOrderMaterial,
  ErpInvoice,
  ErpEInvoiceSync,
  ErpInvoiceItem,
  ErpInvoiceVoucherNetOff,
  ErpInvoiceAdjustmentNetOff,
  CompanyProfile,
  CompanyProfileManagement,
  SysFile,
  ErpInventoryTrackingSerial,
  ErpInventoryTrackingLot,
  ErpInventoryTrackingCustom,
  ErpTrackingPolicy,
  BranchManagement,
  BranchManagementExternalLink,
  BranchUnit,
  BankManagement,
  ErpAuditLog,
  AuditLog,
  ErpItemType,
  ErpUom,
  ErpVehicle,
  SysTag,
  SysEntityTag,
  ErpBankAccount,
  ErpCashBook,
  ErpBankTransaction,
  ErpBankAccountBalance,
  ErpCashBookBalance,
  KgaraAuth,
  KgaraBranch,
  KgaraCase,
  KgaraReceivable,
  KgaraPayable,
  KgaraCaseService,
  KgaraCaseLinkedInvoice,
  KgaraGrossProfit,
  KgaraCaseSettlement,
  KgaraOperatingExpense,
  KgaraCashflowVoucher,
  GwSyncRun,
  ErpChartOfAccount,
  ErpJournalEntry,
  ErpJournalEntryLine,
  ErpSerialLifecycle,
  CoreNotification,
  ErpInventoryAdjustment,
  ErpInventoryAdjustmentLine,
  SinvoiceDraft,
  SinvoiceConfig,
  ErpAttachment,
  ErpInvoiceAttachment,
  ErpEmailMessage,
  ErpEmailAttachment,
  VinfastPartsCatalog,
  VinfastPartsLedger,
  FinanceInvoice, // api-v2-module:invoices-finance:entities
  NotificationInbox, // api-v2-module:notifications-inbox:entities
  FileAttachment, // api-v2-module:file-attachments:entities
  FileAttachmentSettings,
  FinanceInvoiceItem,
  FinanceBankAccount, // api-v2-module:cashflow-vouchers-management:finance-masters
  FinanceCashBook,
  FinanceBankAccountBalance,
  FinanceCashBookBalance,
  FinanceImportBatch,
  FinanceStatementFile,
  GarageGoodsReceipt, // api-v2-module:goods-receipts-garage:entities
  GarageGoodsReceiptLine,
  DebtGarage,
  DebtAllocationGarage,
  CashflowVoucherGarage,
  CashflowPartnerGarage,
  CashflowVoucherCaseSplitGarage,
  CashflowVoucherManagement,
  CashflowInvoiceLink,
  NetoffAllocation,
  ReconciliationBatchFinance,
  ReconciliationBatchGarage,
  OperatingExpenseGarage,
  VehicleCheckTemplateGarage,
  VehicleReceptionGarage,
  VehicleReceptionCheckGarage,
  VehicleReceptionPhotoGarage,
  CommissionSettlementGarage,
  DebtDiagnosisConfirmationGarage,
  CaseGarage,
  CaseInvoiceLinkGarage,
  CaseInvoiceLineGarage,
  EinvoiceDraftFinance,
  CaseLineGarage,
  CaseProgressLogGarage,
  GarageInventoryBalance,
  InventoryMovementsGarageReceiptLine,
  InventoryMovementsGarageIssueLine,
  InventoryMovementsGarageAdjustmentLine,
  InventoryMovementsGarageBalance,
  InventoryMovementsGarageTransaction,
  InventoryMovementsGarageCostLayer,
  GarageInvoiceStockBalance,
  GarageInvoiceStockTransaction,
  GarageInvoiceStockCostLayer,
  InvoiceItemLinkGarage,
  ItemInvoiceAliasGarage,
  InventoryMovementsGarageReceipt, // api-v2-module:inventory-movements-garage-receipts:entities
  InventoryMovementsGarageIssue, // api-v2-module:inventory-movements-garage-issues:entities
  InventoryMovementsGarageAdjustment, // api-v2-module:inventory-movements-garage-adjustments:entities
  LoanEntity, // api-v2-module:loans:entities
  LoanPaymentEntity,
  GarageItem, // api-v2-module:items-garage:entities
  GarageItemGroup,
  AiHubUsageLog, // api-v2-module:ai-hub-gateway:entities
  UsersManagement, // api-v2-module:users-management:entities
  AuthSession, // api-v2-module:auth-sessions:entities
  GarageCustomer,
  VatRateSetting,
  CustomerCareSettingGarage,
  CustomerCareMessageGarage,
  CustomerCareFeedbackGarage,
  CustomerCareOptOutGarage,
  SpreadsheetPersonalEntity,
  ChartOfAccount, // api-v2-module:chart-of-accounts-management:entities
  AccountClassificationRule,
  PostingRuleEntity,
  PostingRuleLineEntity,
  JournalEntryEntity,
  JournalEntryLineEntity,
  EinvoiceSyncRunFinance,
  EinvoiceSyncRunLineFinance,
  // plop:api-v2-entities
];

const databaseUrl = process.env.DATABASE_URL;

const isSslDisabled = isPgSslDisabled(databaseUrl, process.env.DB_SSL);
// Bỏ sslmode khỏi URL để `ssl` dưới đây có hiệu lực (migration/script không qua main.ts nên không có NODE_TLS_REJECT_UNAUTHORIZED=0)
const connection = databaseUrl
  ? resolvePgConnection(databaseUrl, process.env.DB_SSL)
  : null;

export default new DataSource(
  connection
    ? {
        type: 'postgres',
        url: connection.url,
        schema: 'public',
        entities,
        migrations: [
          __dirname + '/migrations/**/!(*.spec){.ts,.js}',
          __dirname + '/../migrations/**/!(*.spec){.ts,.js}',
        ],
        synchronize: false,
        ssl: isSslDisabled ? false : { rejectUnauthorized: false },
        extra: isSslDisabled ? {} : { ssl: { rejectUnauthorized: false } },
      }
    : {
        type: 'postgres',
        host: process.env.DB_HOST || '127.0.0.1',
        port: Number(process.env.DB_PORT || 5432),
        username: process.env.DB_USER || 'postgres',
        password: process.env.DB_PASSWORD || '',
        database: process.env.DB_DATABASE || 'erp_core',
        schema: 'public',
        entities,
        migrations: [
          __dirname + '/migrations/**/!(*.spec){.ts,.js}',
          __dirname + '/../migrations/**/!(*.spec){.ts,.js}',
        ],
        synchronize: false,
        ssl:
          process.env.DB_SSL === 'true' ? { rejectUnauthorized: false } : false,
        extra:
          process.env.DB_SSL === 'true'
            ? { ssl: { rejectUnauthorized: false } }
            : {},
      },
);
