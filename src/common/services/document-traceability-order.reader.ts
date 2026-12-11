import type { DataSource } from 'typeorm';
import {
  BANK_GARAGE_CASE_SQL,
  bankCaseEdgeId,
  bankCaseEdgeLabel,
  garageCaseStatus,
  type BankGarageCaseRow,
} from './document-traceability-garage-case.helper';
import {
  expandInvoiceCashflowLinks,
  expandTxnCashflowLinks,
} from './document-traceability-cashflow-link.reader';
import {
  addTraceEdge,
  buildInvoiceTraceNodeFields,
  enqueueTraceNode,
  type RawNodeItem,
  type TraceGraphState,
} from './document-traceability-node.helper';

/** Lấy node gốc INVOICE từ bảng `erp_invoices`. */
export async function fetchInvoiceNode(
  dataSource: DataSource,
  id: string,
): Promise<RawNodeItem | null> {
  const rows = await dataSource.query(
    `SELECT id, invoice_no, serial_no, direction, invoice_date, total_amount, pre_vat_amount, vat_rate, vat_amount, discount_amount, description, status, seller_name, buyer_name, buyer_personal_name, purchase_order_id, sales_order_id, journal_entry_id, tax_invoice_status, related_invoice_no, related_serial_no
       FROM erp_invoices WHERE id = $1 AND is_deleted = false LIMIT 1`,
    [id],
  );
  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  const inv = buildInvoiceTraceNodeFields(r);

  return {
    id: r.id,
    docType: 'INVOICE',
    docNo: r.invoice_no,
    title: inv.title,
    date: r.invoice_date,
    amount: inv.amount,
    status: r.status,
    statusVariant:
      r.status === 'CONFIRMED' || r.status === 'ACTIVE'
        ? 'default'
        : r.status === 'CANCELLED'
          ? 'danger'
          : 'secondary',
    partnerName: inv.partnerName,
    depth: 0,
    metadata: inv.metadata,
  };
}

/** Lấy node gốc BANK_TXN từ `erp_bank_transactions`. */
export async function fetchBankTransactionNode(
  dataSource: DataSource,
  id: string,
): Promise<RawNodeItem | null> {
  const rows = await dataSource.query(
    `SELECT t.id, t.source_type, t.trans_date, t.debit_amount, t.credit_amount, t.reference_number, t.description, t.correspondent_name, b.bank_name, b.account_number, c.name as cash_book_name
       FROM erp_bank_transactions t
       LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
       LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
       WHERE t.id = $1 AND t.is_deleted = false LIMIT 1`,
    [id],
  );
  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  const isCredit = Number(r.credit_amount || 0) > 0;
  const amount = isCredit
    ? Number(r.credit_amount)
    : Number(r.debit_amount || 0);
  const sourceLabel =
    r.source_type === 'BANK'
      ? `${r.bank_name || 'Ngân hàng'} - ${r.account_number || ''}`.trim()
      : r.cash_book_name || 'Sổ quỹ';

  return {
    id: r.id,
    docType: 'BANK_TXN',
    docNo:
      r.reference_number || (isCredit ? 'GBC' : 'UNC') + `-${r.id.slice(0, 8)}`,
    title: `${r.source_type === 'BANK' ? (isCredit ? 'Giấy báo có' : 'Ủy nhiệm chi') : 'Phiếu ' + (isCredit ? 'thu' : 'chi')} (${sourceLabel})`,
    date: r.trans_date
      ? new Date(r.trans_date).toISOString().slice(0, 10)
      : null,
    amount,
    status: 'RECORDED',
    statusVariant: 'default',
    partnerName: r.correspondent_name,
    depth: 0,
    metadata: {
      sourceType: r.source_type,
      isCredit,
      description: r.description,
    },
  };
}

/** Mở rộng các nhánh liên kết từ node INVOICE (PO, SO, Net-off, GL, Garage, điều chỉnh/thay thế). */
export async function expandInvoiceNode(
  dataSource: DataSource,
  invoiceId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const { nodes } = state;
  const invNode = nodes.get(invoiceId);
  const meta = invNode?.metadata || {};

  // 1. Purchase Order (Upstream)
  if (meta.purchaseOrderId) {
    const poId = meta.purchaseOrderId as string;
    if (!nodes.has(poId)) {
      const poRows = await dataSource.query(
        `SELECT po.id, po.po_no, po.order_date, po.total_amount, po.status, p.name as supplier_name
           FROM erp_purchase_orders po
           LEFT JOIN erp_business_partners p ON po.supplier_id = p.id
           WHERE po.id = $1 AND po.is_deleted = false LIMIT 1`,
        [poId],
      );
      if (poRows && poRows.length > 0) {
        const po = poRows[0];
        nodes.set(po.id, {
          id: po.id,
          docType: 'PURCHASE_ORDER',
          docNo: po.po_no,
          title: `Đơn mua hàng (PO)`,
          date: po.order_date,
          amount: Number(po.total_amount || 0),
          status: po.status,
          statusVariant: po.status === 'COMPLETED' ? 'default' : 'secondary',
          partnerName: po.supplier_name,
          depth: currentDepth + 1,
        });
        enqueueTraceNode(state, {
          id: po.id,
          type: 'PURCHASE_ORDER',
          depth: currentDepth + 1,
        });
      }
    }
    addTraceEdge(state, {
      id: `e-po-${poId}-inv-${invoiceId}`,
      source: poId,
      target: invoiceId,
      relationType: 'INVOICED_FROM',
      label: 'Xuất hóa đơn từ PO',
      isTransitive: currentDepth > 0,
    });
  }

  // 2. Sales Order (Upstream)
  if (meta.salesOrderId) {
    const soId = meta.salesOrderId as string;
    if (!nodes.has(soId)) {
      const soRows = await dataSource.query(
        `SELECT so.id, so.order_no, so.order_date, so.total_amount, so.status, p.name as customer_name
           FROM erp_sales_orders so
           LEFT JOIN erp_business_partners p ON so.customer_id = p.id
           WHERE so.id = $1 AND so.is_deleted = false LIMIT 1`,
        [soId],
      );
      if (soRows && soRows.length > 0) {
        const so = soRows[0];
        nodes.set(so.id, {
          id: so.id,
          docType: 'SALES_ORDER',
          docNo: so.order_no,
          title: `Đơn bán hàng (SO)`,
          date: so.order_date,
          amount: Number(so.total_amount || 0),
          status: so.status,
          statusVariant: so.status === 'COMPLETED' ? 'default' : 'secondary',
          partnerName: so.customer_name,
          depth: currentDepth + 1,
        });
        enqueueTraceNode(state, {
          id: so.id,
          type: 'SALES_ORDER',
          depth: currentDepth + 1,
        });
      }
    }
    addTraceEdge(state, {
      id: `e-so-${soId}-inv-${invoiceId}`,
      source: soId,
      target: invoiceId,
      relationType: 'INVOICED_FROM',
      label: 'Xuất hóa đơn từ SO',
      isTransitive: currentDepth > 0,
    });
  }

  // 3. Bank Transaction Net-Offs
  const netOffRows = await dataSource.query(
    `SELECT n.id as netoff_id, n.net_off_amount, t.id as txn_id, t.source_type, t.trans_date, t.debit_amount, t.credit_amount, t.reference_number, t.correspondent_name, b.bank_name, b.account_number, c.name as cash_book_name
       FROM erp_invoice_voucher_netoff n
       JOIN erp_bank_transactions t ON n.bank_transaction_id = t.id
       LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
       LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
       WHERE n.invoice_id = $1 AND t.is_deleted = false`,
    [invoiceId],
  );

  for (const r of netOffRows) {
    const isCredit = Number(r.credit_amount || 0) > 0;
    const totalTxnAmount = isCredit
      ? Number(r.credit_amount)
      : Number(r.debit_amount || 0);
    const netOffAmt = Number(r.net_off_amount || 0);
    const sourceLabel =
      r.source_type === 'BANK'
        ? `${r.bank_name || 'Ngân hàng'} - ${r.account_number || ''}`.trim()
        : r.cash_book_name || 'Sổ quỹ';

    if (!nodes.has(r.txn_id)) {
      nodes.set(r.txn_id, {
        id: r.txn_id,
        docType: 'BANK_TXN',
        docNo:
          r.reference_number ||
          (isCredit ? 'GBC' : 'UNC') + `-${r.txn_id.slice(0, 8)}`,
        title: `${r.source_type === 'BANK' ? (isCredit ? 'Giấy báo có' : 'Ủy nhiệm chi') : 'Phiếu ' + (isCredit ? 'thu' : 'chi')} (${sourceLabel})`,
        date: r.trans_date
          ? new Date(r.trans_date).toISOString().slice(0, 10)
          : null,
        amount: totalTxnAmount,
        netOffAmount: netOffAmt,
        status: 'MATCHED',
        statusVariant: 'default',
        partnerName: r.correspondent_name,
        depth: currentDepth + 1,
      });
      enqueueTraceNode(state, {
        id: r.txn_id,
        type: 'BANK_TXN',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-inv-${invoiceId}-txn-${r.txn_id}`,
      source: invoiceId,
      target: r.txn_id,
      relationType: 'NET_OFF',
      label: `Cấn trừ: ${netOffAmt.toLocaleString('vi-VN')} ₫`,
      amount: netOffAmt,
      isTransitive: currentDepth > 0,
    });
  }

  // 3b. Dòng tiền chỉ liên kết (không cấn trừ)
  await expandInvoiceCashflowLinks(dataSource, invoiceId, currentDepth, state);

  // 4. Accounting Journal Entry (GL)
  if (meta.journalEntryId) {
    const glId = meta.journalEntryId as string;
    if (!nodes.has(glId)) {
      const glRows = await dataSource.query(
        `SELECT id, entry_no, date, description, status FROM erp_journal_entries WHERE id = $1 AND is_deleted = false LIMIT 1`,
        [glId],
      );
      if (glRows && glRows.length > 0) {
        const gl = glRows[0];
        nodes.set(gl.id, {
          id: gl.id,
          docType: 'JOURNAL_ENTRY',
          docNo: gl.entry_no,
          title: `Bút toán sổ cái (${gl.entry_no})`,
          date: gl.date ? new Date(gl.date).toISOString().slice(0, 10) : null,
          amount: invNode?.amount || 0,
          status: gl.status || 'POSTED',
          statusVariant: 'default',
          depth: currentDepth + 1,
        });
      }
    }
    addTraceEdge(state, {
      id: `e-inv-${invoiceId}-gl-${glId}`,
      source: invoiceId,
      target: glId,
      relationType: 'JOURNAL_POSTED',
      label: 'Hạch toán sổ cái',
      isTransitive: currentDepth > 0,
    });
  }

  // 5. Garage Cases (Linked upstream or via settlement_order)
  const caseRows = await dataSource.query(
    `SELECT DISTINCT c.id, c.so_chung_tu, c.bien_so_xe, c.khach_hang_name, c.tien_co_thue, c.doanh_thu, c.tinh_trang_dich_vu, c.ten_tinh_trang_dich_vu, c.ngay_phat_sinh, l."linkType" as link_type
       FROM kgara_cases c
       LEFT JOIN kgara_case_linked_invoice l ON (l."caseDbId" = c.id OR l.gross_profit_id IN (SELECT id FROM kgara_gross_profit WHERE hd_phieu_dich_vu_id = c.hd_phieu_dich_vu_id))
       JOIN erp_invoices i ON (l."invoiceId" = i.id OR i.settlement_order = c.so_chung_tu OR i.settlement_order = c.id::text)
       WHERE i.id = $1 AND c.kgara_deleted_at IS NULL`,
    [invoiceId],
  );

  for (const c of caseRows) {
    if (!nodes.has(c.id)) {
      const status =
        c.ten_tinh_trang_dich_vu ||
        (c.tinh_trang_dich_vu === 3
          ? 'Hoàn tất'
          : c.tinh_trang_dich_vu === 9
            ? 'Đã hủy'
            : 'Đang xử lý');
      nodes.set(c.id, {
        id: c.id,
        docType: 'GARAGE_CASE',
        docNo: c.so_chung_tu || `PDV-${c.id.slice(0, 8)}`,
        title:
          `Sổ báo giá ${c.bien_so_xe ? '(' + c.bien_so_xe + ')' : ''}`.trim(),
        date: c.ngay_phat_sinh
          ? new Date(c.ngay_phat_sinh).toISOString().slice(0, 10)
          : null,
        amount: Number(c.doanh_thu || c.tien_co_thue || 0),
        status,
        statusVariant:
          c.tinh_trang_dich_vu === 3
            ? 'default'
            : c.tinh_trang_dich_vu === 9
              ? 'danger'
              : 'secondary',
        partnerName: c.khach_hang_name,
        depth: currentDepth + 1,
      });

      enqueueTraceNode(state, {
        id: c.id,
        type: 'GARAGE_CASE',
        depth: currentDepth + 1,
      });
    }

    const isOut =
      invNode?.metadata?.direction === 'OUT' || c.link_type === 'OUT';
    addTraceEdge(state, {
      id: `e-case-${c.id}-inv-${invoiceId}`,
      source: c.id,
      target: invoiceId,
      relationType: isOut ? 'INVOICED_FROM' : 'EXPENSE_FOR',
      label: isOut ? 'HĐ Doanh thu dịch vụ' : 'HĐ Chi phí vật tư',
      isTransitive: currentDepth > 0,
    });
  }

  // 6. Related Original Invoices (Adjustment / Replacement)
  if (meta.relatedInvoiceNo) {
    const origRows = await dataSource.query(
      `SELECT id, invoice_no, serial_no, direction, invoice_date, total_amount, pre_vat_amount, vat_rate, vat_amount, discount_amount, description, status, seller_name, buyer_name, buyer_personal_name, purchase_order_id, sales_order_id, journal_entry_id, tax_invoice_status, related_invoice_no, related_serial_no
         FROM erp_invoices
         WHERE invoice_no = $1 AND ($2::text IS NULL OR serial_no = $2) AND direction = $3 AND is_deleted = false LIMIT 1`,
      [
        meta.relatedInvoiceNo,
        meta.relatedSerialNo || null,
        meta.direction || 'OUT',
      ],
    );
    if (origRows && origRows.length > 0) {
      const orig = origRows[0];
      const inv = buildInvoiceTraceNodeFields(orig, 'HĐ gốc');
      if (!nodes.has(orig.id)) {
        nodes.set(orig.id, {
          id: orig.id,
          docType: 'INVOICE',
          docNo: orig.invoice_no,
          title: inv.title,
          date: orig.invoice_date,
          amount: inv.amount,
          status: orig.status,
          statusVariant:
            orig.status === 'CONFIRMED' || orig.status === 'ACTIVE'
              ? 'default'
              : 'secondary',
          partnerName: inv.partnerName,
          depth: currentDepth + 1,
          metadata: inv.metadata,
        });
        enqueueTraceNode(state, {
          id: orig.id,
          type: 'INVOICE',
          depth: currentDepth + 1,
        });
      }
      const isAdjustment = meta.taxInvoiceStatus === 3;
      addTraceEdge(state, {
        id: `e-inv-${invoiceId}-rel-${orig.id}`,
        source: invoiceId,
        target: orig.id,
        relationType: isAdjustment ? 'ADJUSTS' : 'REPLACES',
        label: isAdjustment ? 'Điều chỉnh cho HĐ gốc' : 'Thay thế cho HĐ gốc',
        isTransitive: currentDepth > 0,
      });
    }
  }

  // 7. Invoices that Adjust/Replace this Invoice
  if (invNode?.docNo) {
    const adjRows = await dataSource.query(
      `SELECT id, invoice_no, serial_no, direction, invoice_date, total_amount, pre_vat_amount, vat_rate, vat_amount, discount_amount, description, status, seller_name, buyer_name, buyer_personal_name, purchase_order_id, sales_order_id, journal_entry_id, tax_invoice_status, related_invoice_no, related_serial_no
         FROM erp_invoices
         WHERE related_invoice_no = $1 AND ($2::text IS NULL OR related_serial_no = $2) AND direction = $3 AND is_deleted = false`,
      [invNode.docNo, meta.serialNo || null, meta.direction || 'OUT'],
    );
    for (const adj of adjRows) {
      const isAdjustment = adj.tax_invoice_status === 3;
      const inv = buildInvoiceTraceNodeFields(
        adj,
        isAdjustment ? 'HĐ điều chỉnh' : 'HĐ thay thế',
      );
      if (!nodes.has(adj.id)) {
        nodes.set(adj.id, {
          id: adj.id,
          docType: 'INVOICE',
          docNo: adj.invoice_no,
          title: inv.title,
          date: adj.invoice_date,
          amount: inv.amount,
          status: adj.status,
          statusVariant: 'default',
          partnerName: inv.partnerName,
          depth: currentDepth + 1,
          metadata: inv.metadata,
        });
        enqueueTraceNode(state, {
          id: adj.id,
          type: 'INVOICE',
          depth: currentDepth + 1,
        });
      }
      addTraceEdge(state, {
        id: `e-inv-${adj.id}-rel-${invoiceId}`,
        source: adj.id,
        target: invoiceId,
        relationType: isAdjustment ? 'ADJUSTS' : 'REPLACES',
        label: isAdjustment ? 'Điều chỉnh cho HĐ này' : 'Thay thế cho HĐ này',
        isTransitive: currentDepth > 0,
      });
    }
  }
}

/** Mở rộng các nhánh liên kết từ node BANK_TXN (HĐ cấn trừ và Bút toán). */
export async function expandBankTransactionNode(
  dataSource: DataSource,
  txnId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const { nodes } = state;
  const invRows = await dataSource.query(
    `SELECT n.id as netoff_id, n.net_off_amount, i.id as invoice_id, i.invoice_no, i.serial_no, i.direction, i.invoice_date, i.total_amount, i.pre_vat_amount, i.vat_rate, i.vat_amount, i.discount_amount, i.description, i.status, i.seller_name, i.buyer_name, i.buyer_personal_name, i.purchase_order_id, i.sales_order_id, i.journal_entry_id
       FROM erp_invoice_voucher_netoff n
       JOIN erp_invoices i ON n.invoice_id = i.id
       WHERE n.bank_transaction_id = $1 AND i.is_deleted = false`,
    [txnId],
  );

  for (const r of invRows) {
    const inv = buildInvoiceTraceNodeFields(r);
    const netOffAmt = Number(r.net_off_amount || 0);

    if (!nodes.has(r.invoice_id)) {
      nodes.set(r.invoice_id, {
        id: r.invoice_id,
        docType: 'INVOICE',
        docNo: r.invoice_no,
        title: inv.title,
        date: r.invoice_date,
        amount: inv.amount,
        netOffAmount: netOffAmt,
        status: r.status,
        statusVariant:
          r.status === 'CONFIRMED' || r.status === 'ACTIVE'
            ? 'default'
            : 'secondary',
        partnerName: inv.partnerName,
        depth: currentDepth + 1,
        metadata: inv.metadata,
      });
      enqueueTraceNode(state, {
        id: r.invoice_id,
        type: 'INVOICE',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-inv-${r.invoice_id}-txn-${txnId}`,
      source: r.invoice_id,
      target: txnId,
      relationType: 'NET_OFF',
      label: `Cấn trừ: ${netOffAmt.toLocaleString('vi-VN')} ₫`,
      amount: netOffAmt,
      isTransitive: currentDepth > 0,
    });
  }

  // Hóa đơn chỉ liên kết (không cấn trừ)
  await expandTxnCashflowLinks(dataSource, txnId, currentDepth, state);

  const glRows = await dataSource.query(
    `SELECT id, entry_no, date, description, status FROM erp_journal_entries
       WHERE source_id = $1 AND is_deleted = false LIMIT 1`,
    [txnId],
  );

  if (glRows && glRows.length > 0) {
    const gl = glRows[0];
    if (!nodes.has(gl.id)) {
      nodes.set(gl.id, {
        id: gl.id,
        docType: 'JOURNAL_ENTRY',
        docNo: gl.entry_no,
        title: `Bút toán dòng tiền (${gl.entry_no})`,
        date: gl.date ? new Date(gl.date).toISOString().slice(0, 10) : null,
        status: gl.status || 'POSTED',
        statusVariant: 'default',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-txn-${txnId}-gl-${gl.id}`,
      source: txnId,
      target: gl.id,
      relationType: 'JOURNAL_POSTED',
      label: 'Hạch toán sổ cái',
      isTransitive: currentDepth > 0,
    });
  }

  // 3. Expand Garage Cases settled directly on this bank transaction
  const caseRows: BankGarageCaseRow[] = await dataSource.query(
    BANK_GARAGE_CASE_SQL,
    [txnId],
  );

  for (const c of caseRows) {
    if (!nodes.has(c.id)) {
      const { status, statusVariant } = garageCaseStatus(c);
      nodes.set(c.id, {
        id: c.id,
        docType: 'GARAGE_CASE',
        docNo: c.so_chung_tu || `PDV-${c.id.slice(0, 8)}`,
        title:
          `Sổ báo giá ${c.bien_so_xe ? '(' + c.bien_so_xe + ')' : ''}`.trim(),
        date: c.ngay_phat_sinh
          ? new Date(c.ngay_phat_sinh).toISOString().slice(0, 10)
          : null,
        amount: Number(c.doanh_thu || c.tien_co_thue || 0),
        status,
        statusVariant,
        partnerName: c.khach_hang_name ?? undefined,
        depth: currentDepth + 1,
      });
      enqueueTraceNode(state, {
        id: c.id,
        type: 'GARAGE_CASE',
        depth: currentDepth + 1,
      });
    }

    const settled = Number(c.settled_amount || 0);
    addTraceEdge(state, {
      id: bankCaseEdgeId(c.id, txnId),
      source: c.id,
      target: txnId,
      relationType: 'NET_OFF',
      label: bankCaseEdgeLabel(settled, !!c.is_receipt),
      amount: settled,
      isTransitive: currentDepth > 0,
    });
  }
}

/** Mở rộng Goods Receipts từ node PURCHASE_ORDER. */
export async function expandPurchaseOrderNode(
  dataSource: DataSource,
  poId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const grRows = await dataSource.query(
    `SELECT gr.id, gr.receipt_no, gr.receipt_date, gr.status,
              COALESCE((SELECT SUM(amount) FROM erp_goods_receipt_lines rl WHERE rl.goods_receipt_id = gr.id), 0) as total_amount
       FROM erp_goods_receipts gr
       WHERE gr.purchase_order_id = $1 AND gr.is_deleted = false`,
    [poId],
  );

  for (const gr of grRows) {
    if (!state.nodes.has(gr.id)) {
      state.nodes.set(gr.id, {
        id: gr.id,
        docType: 'GOODS_RECEIPT',
        docNo: gr.receipt_no,
        title: `Phiếu nhập kho (NK)`,
        date: gr.receipt_date,
        amount: Number(gr.total_amount || 0),
        status: gr.status,
        statusVariant: gr.status === 'COMPLETED' ? 'default' : 'secondary',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-po-${poId}-gr-${gr.id}`,
      source: poId,
      target: gr.id,
      relationType: 'RECEIPT_OF',
      label: 'Nhập kho',
      isTransitive: currentDepth > 0,
    });
  }
}

/** Mở rộng Goods Issues từ node SALES_ORDER. */
export async function expandSalesOrderNode(
  dataSource: DataSource,
  soId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const giRows = await dataSource.query(
    `SELECT gi.id, gi.issue_no, gi.issue_date, gi.status,
              COALESCE((SELECT SUM(amount) FROM erp_goods_issue_lines il WHERE il.goods_issue_id = gi.id), 0) as total_amount
       FROM erp_goods_issues gi
       WHERE gi.sales_order_id = $1 AND gi.is_deleted = false`,
    [soId],
  );

  for (const gi of giRows) {
    if (!state.nodes.has(gi.id)) {
      state.nodes.set(gi.id, {
        id: gi.id,
        docType: 'GOODS_ISSUE',
        docNo: gi.issue_no,
        title: `Phiếu xuất kho (XK)`,
        date: gi.issue_date,
        amount: Number(gi.total_amount || 0),
        status: gi.status,
        statusVariant: gi.status === 'COMPLETED' ? 'default' : 'secondary',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-so-${soId}-gi-${gi.id}`,
      source: soId,
      target: gi.id,
      relationType: 'ISSUE_OF',
      label: 'Xuất kho',
      isTransitive: currentDepth > 0,
    });
  }
}
