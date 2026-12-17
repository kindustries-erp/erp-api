import type { DataSource } from 'typeorm';
import {
  adjustRecordedCost,
  adjustRecordedProfit,
  getKgaraCommissions,
} from '@/kgara-api-core/utils/kgara-commission.util';
import {
  addTraceEdge,
  buildGarageCaseMetadata,
  buildInvoiceTraceNodeFields,
  enqueueTraceNode,
  type RawNodeItem,
  type TraceGraphState,
} from './document-traceability-node.helper';

/** Lấy node gốc GARAGE_CASE từ `kgara_cases` và `kgara_gross_profit`. */
export async function fetchGarageCaseNode(
  dataSource: DataSource,
  idOrCode: string,
): Promise<RawNodeItem | null> {
  const rows = await dataSource.query(
    `SELECT c.id, c.so_chung_tu, c.bien_so_xe, c.khach_hang_name, c.khach_hang_code, 
              c.tien_co_thue, c.tien_da_thanh_toan, c.tien_con_phai_thanh_toan,
              c.doanh_thu, c.chi_phi, c.loi_nhuan, c.tinh_trang_dich_vu, c.ten_tinh_trang_dich_vu,
              c.ngay_phat_sinh, c.hd_phieu_dich_vu_id, c.raw_data,
              gp.id as gross_profit_id, gp.doanh_thu as gp_doanh_thu, gp.chi_phi as gp_chi_phi, gp.loi_nhuan as gp_loi_nhuan
       FROM kgara_cases c
       LEFT JOIN kgara_gross_profit gp ON (gp.hd_phieu_dich_vu_id = c.hd_phieu_dich_vu_id OR gp.vu_viec_code = c.so_chung_tu)
       WHERE (c.id::text = $1 OR c.so_chung_tu = $1 OR c.hd_phieu_dich_vu_id = $1)
         AND c.kgara_deleted_at IS NULL
       LIMIT 1`,
    [idOrCode],
  );
  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  const kgaraCommissions = getKgaraCommissions({
    tinhTrangDichVu: r.tinh_trang_dich_vu,
    rawData: r.raw_data,
  });
  const amount = Number(r.doanh_thu ?? r.gp_doanh_thu ?? r.tien_co_thue ?? 0);
  const status =
    r.ten_tinh_trang_dich_vu ||
    (r.tinh_trang_dich_vu === 3
      ? 'Hoàn tất'
      : r.tinh_trang_dich_vu === 9
        ? 'Đã hủy'
        : 'Đang xử lý');
  const statusVariant =
    r.tinh_trang_dich_vu === 3
      ? 'default'
      : r.tinh_trang_dich_vu === 9
        ? 'danger'
        : 'secondary';

  return {
    id: r.id,
    docType: 'GARAGE_CASE',
    docNo: r.so_chung_tu || `PDV-${r.id.slice(0, 8)}`,
    title: `Sổ báo giá ${r.bien_so_xe ? '(' + r.bien_so_xe + ')' : ''}`.trim(),
    date: r.ngay_phat_sinh
      ? new Date(r.ngay_phat_sinh).toISOString().slice(0, 10)
      : null,
    amount,
    status,
    statusVariant,
    partnerName: r.khach_hang_name || r.khach_hang_code,
    depth: 0,
    metadata: buildGarageCaseMetadata({
      row: r,
      revenue:
        r.doanh_thu != null
          ? Number(r.doanh_thu)
          : r.gp_doanh_thu != null
            ? Number(r.gp_doanh_thu)
            : null,
      cost: adjustRecordedCost(
        r.chi_phi != null
          ? Number(r.chi_phi)
          : r.gp_chi_phi != null
            ? Number(r.gp_chi_phi)
            : null,
        kgaraCommissions,
      ),
      profit: adjustRecordedProfit(
        r.loi_nhuan != null
          ? Number(r.loi_nhuan)
          : r.gp_loi_nhuan != null
            ? Number(r.gp_loi_nhuan)
            : null,
        kgaraCommissions,
      ),
      kgaraCommissions,
    }),
  };
}

/** Mở rộng hóa đơn và dòng tiền (on-system / off-system) từ node GARAGE_CASE. */
export async function expandGarageCaseNode(
  dataSource: DataSource,
  caseId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const { nodes } = state;
  const caseNode = nodes.get(caseId);
  const caseCode = caseNode?.docNo;

  // 1. Linked Invoices (Tier 1)
  const invRows = await dataSource.query(
    `SELECT DISTINCT i.id, i.invoice_no, i.serial_no, i.direction, i.invoice_date, i.total_amount, i.pre_vat_amount, i.vat_rate, i.vat_amount, i.discount_amount, i.description, i.status, i.seller_name, i.buyer_name, i.buyer_personal_name, i.purchase_order_id, i.sales_order_id, i.journal_entry_id, l."linkType" as link_type
       FROM erp_invoices i
       LEFT JOIN kgara_case_linked_invoice l ON l."invoiceId" = i.id
       WHERE (l."caseDbId"::text = $1 OR ($2 != '' AND i.settlement_order = $2) OR i.settlement_order = $1)
         AND i.is_deleted = false`,
    [caseId, caseCode || ''],
  );

  const connectedViaInvoiceTxnIds = new Set<string>();

  for (const r of invRows) {
    const inv = buildInvoiceTraceNodeFields(r);
    if (!nodes.has(r.id)) {
      nodes.set(r.id, {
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
            : 'secondary',
        partnerName: inv.partnerName,
        depth: currentDepth + 1,
        metadata: inv.metadata,
      });
      enqueueTraceNode(state, {
        id: r.id,
        type: 'INVOICE',
        depth: currentDepth + 1,
      });
    }

    const isOut = r.direction === 'OUT' || r.link_type === 'OUT';
    addTraceEdge(state, {
      id: `e-case-${caseId}-inv-${r.id}`,
      source: caseId,
      target: r.id,
      relationType: isOut ? 'INVOICED_FROM' : 'EXPENSE_FOR',
      label: isOut ? 'Doanh thu dịch vụ (HĐ Bán)' : 'Chi phí vật tư (HĐ Mua)',
      isTransitive: currentDepth > 0,
    });

    const netOffTxns = await dataSource.query(
      `SELECT bank_transaction_id FROM erp_invoice_voucher_netoff WHERE invoice_id = $1`,
      [r.id],
    );
    for (const t of netOffTxns) {
      if (t.bank_transaction_id) {
        connectedViaInvoiceTxnIds.add(t.bank_transaction_id);
      }
    }
  }

  // 2. Direct Settlements (Tier 2 & Tier 3 via kgara_case_settlements)
  const settlementRows = await dataSource.query(
    `SELECT s.id as settlement_id, s.amount, s.settlement_type, s.source_channel, s.category, s.trans_date, s.partner_name, s.note,
              s.receipt_number, s.cashflow_voucher_id,
              COALESCE(NULLIF(TRIM(s.receipt_number), ''), vg.voucher_code, kv.voucher_code) AS resolved_voucher_no,
              t.id as txn_id, t.source_type, t.trans_date as txn_date, t.debit_amount, t.credit_amount, t.reference_number, t.correspondent_name,
              b.bank_name, b.account_number, c.name as cash_book_name
       FROM kgara_case_settlements s
       LEFT JOIN erp_bank_transactions t ON s.bank_transaction_id = t.id AND t.is_deleted = false
       LEFT JOIN erp_bank_accounts b ON t.bank_account_id = b.id
       LEFT JOIN erp_cash_books c ON t.cash_book_id = c.id
       LEFT JOIN cashflow_vouchers_garage vg ON s.cashflow_voucher_id = vg.id AND vg.is_deleted = false
       LEFT JOIN kgara_cashflow_vouchers kv ON s.cashflow_voucher_id = kv.id
       WHERE s.case_id::text = $1`,
    [caseId],
  );

  for (const s of settlementRows) {
    const isReceipt = s.settlement_type === 'RECEIPT';
    const sAmt = Number(s.amount || 0);

    if (s.source_channel === 'ON_SYSTEM' && s.txn_id) {
      const isAlsoViaInvoice = connectedViaInvoiceTxnIds.has(s.txn_id);

      if (!nodes.has(s.txn_id)) {
        const isCredit = Number(s.credit_amount || 0) > 0;
        const sourceLabel =
          s.source_type === 'BANK'
            ? `${s.bank_name || 'Ngân hàng'} - ${s.account_number || ''}`.trim()
            : s.cash_book_name || 'Sổ quỹ';

        nodes.set(s.txn_id, {
          id: s.txn_id,
          docType: 'BANK_TXN',
          docNo:
            s.reference_number ||
            (isCredit ? 'GBC' : 'UNC') + `-${s.txn_id.slice(0, 8)}`,
          title: `${s.source_type === 'BANK' ? (isCredit ? 'Giấy báo có' : 'Ủy nhiệm chi') : 'Phiếu ' + (isCredit ? 'thu' : 'chi')} (${sourceLabel})`,
          date: s.txn_date
            ? new Date(s.txn_date).toISOString().slice(0, 10)
            : null,
          amount: isCredit
            ? Number(s.credit_amount)
            : Number(s.debit_amount || 0),
          netOffAmount: sAmt,
          status: 'RECORDED',
          statusVariant: 'default',
          partnerName: s.correspondent_name || s.partner_name,
          depth: currentDepth + 1,
        });
        enqueueTraceNode(state, {
          id: s.txn_id,
          type: 'BANK_TXN',
          depth: currentDepth + 1,
        });
      }

      addTraceEdge(state, {
        id: `e-case-${caseId}-txn-${s.txn_id}`,
        source: caseId,
        target: s.txn_id,
        relationType: 'NET_OFF',
        label: isAlsoViaInvoice
          ? `Đã gắn qua HĐ (${sAmt.toLocaleString('vi-VN')} ₫)`
          : isReceipt
            ? `Thu trực tiếp: ${sAmt.toLocaleString('vi-VN')} ₫`
            : `Chi trực tiếp: ${sAmt.toLocaleString('vi-VN')} ₫`,
        amount: sAmt,
        isTransitive: isAlsoViaInvoice || currentDepth > 0,
      });
    } else {
      const manualId = `manual-${s.settlement_id}`;
      const resolvedDocNo =
        (s.resolved_voucher_no && String(s.resolved_voucher_no).trim()) ||
        (s.receipt_number && String(s.receipt_number).trim()) ||
        '';
      if (!nodes.has(manualId)) {
        nodes.set(manualId, {
          id: manualId,
          docType: 'BANK_TXN',
          docNo: resolvedDocNo,
          title: `${isReceipt ? 'Khoản thu ngoài ERP' : 'Khoản chi ngoài ERP'} (${s.partner_name || 'Nội bộ'})`,
          date: s.trans_date
            ? new Date(s.trans_date).toISOString().slice(0, 10)
            : null,
          amount: sAmt,
          netOffAmount: sAmt,
          status: 'MANUAL_NOTE',
          statusVariant: 'outline',
          partnerName: s.partner_name,
          depth: currentDepth + 1,
          metadata: {
            isOffSystem: true,
            settlementType: s.settlement_type,
            note: s.note,
            category: s.category,
          },
        });
      }

      addTraceEdge(state, {
        id: `e-case-${caseId}-manual-${s.settlement_id}`,
        source: caseId,
        target: manualId,
        relationType: 'NET_OFF',
        label: `${isReceipt ? 'Thu ngoài ERP' : 'Chi ngoài ERP'}: ${sAmt.toLocaleString('vi-VN')} ₫`,
        amount: sAmt,
        isTransitive: currentDepth > 0,
      });
    }
  }
}

/** Lấy node gốc INVENTORY_ITEM từ `erp_inventory_items`. */
export async function fetchInventoryItemNode(
  dataSource: DataSource,
  id: string,
): Promise<RawNodeItem | null> {
  const rows = await dataSource.query(
    `SELECT i.id, i.sku, i.item_name, i.status, u.name as uom_name, it.name as item_type_name
       FROM erp_inventory_items i
       LEFT JOIN erp_uoms u ON u.id = i.uom_id
       LEFT JOIN erp_item_types it ON it.id = i.item_type_id
       WHERE i.id = $1 AND i.is_deleted = false LIMIT 1`,
    [id],
  );
  if (!rows || rows.length === 0) return null;
  const r = rows[0];
  return {
    id: r.id,
    docType: 'INVENTORY_ITEM',
    docNo: r.sku,
    title: r.item_name,
    status: r.status,
    partnerName:
      `${r.item_type_name || ''}${r.uom_name ? ' — ĐVT: ' + r.uom_name : ''}`.trim(),
    depth: 0,
    metadata: {
      sku: r.sku,
      itemName: r.item_name,
    },
  };
}

/** Mở rộng phiếu nhập/xuất kho và lệnh sản xuất liên quan đến mặt hàng kho. */
export async function expandInventoryItemNode(
  dataSource: DataSource,
  itemId: string,
  currentDepth: number,
  state: TraceGraphState,
): Promise<void> {
  const { nodes } = state;

  // 1. Goods Receipts
  const grRows = await dataSource.query(
    `SELECT gr.id, gr.receipt_no, gr.receipt_date, gr.status, gr.purchase_order_id, gr.production_order_id,
              SUM(l.qty_received) as item_qty,
              COALESCE(SUM(l.amount), 0) as item_amount
       FROM erp_goods_receipt_lines l
       JOIN erp_goods_receipts gr ON gr.id = l.goods_receipt_id
       WHERE l.item_id = $1 AND gr.is_deleted = false
       GROUP BY gr.id, gr.receipt_no, gr.receipt_date, gr.status, gr.purchase_order_id, gr.production_order_id
       ORDER BY gr.receipt_date DESC LIMIT 15`,
    [itemId],
  );

  for (const gr of grRows) {
    if (!nodes.has(gr.id)) {
      nodes.set(gr.id, {
        id: gr.id,
        docType: 'GOODS_RECEIPT',
        docNo: gr.receipt_no,
        title: `Phiếu nhập kho (${gr.receipt_no})`,
        date: gr.receipt_date
          ? new Date(gr.receipt_date).toISOString().slice(0, 10)
          : null,
        amount: Number(gr.item_amount || 0),
        status: gr.status,
        statusVariant:
          gr.status === 'CONFIRMED' || gr.status === 'POSTED'
            ? 'default'
            : 'secondary',
        partnerName: `SL nhập: +${Number(gr.item_qty || 0)}`,
        depth: currentDepth + 1,
        metadata: {
          purchaseOrderId: gr.purchase_order_id,
          productionOrderId: gr.production_order_id,
        },
      });
      enqueueTraceNode(state, {
        id: gr.id,
        type: 'GOODS_RECEIPT',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-gr-${gr.id}-item-${itemId}`,
      source: gr.id,
      target: itemId,
      relationType: 'RECEIPT_OF',
      label: `Nhập kho (+${Number(gr.item_qty || 0)})`,
      amount: Number(gr.item_qty || 0),
      isTransitive: currentDepth > 0,
    });
  }

  // 2. Goods Issues
  const giRows = await dataSource.query(
    `SELECT gi.id, gi.issue_no, gi.issue_date, gi.status, gi.sales_order_id, gi.production_order_id,
              SUM(l.qty_issued) as item_qty,
              COALESCE(SUM(l.amount), 0) as item_amount
       FROM erp_goods_issue_lines l
       JOIN erp_goods_issues gi ON gi.id = l.goods_issue_id
       WHERE l.item_id = $1 AND gi.is_deleted = false
       GROUP BY gi.id, gi.issue_no, gi.issue_date, gi.status, gi.sales_order_id, gi.production_order_id
       ORDER BY gi.issue_date DESC LIMIT 15`,
    [itemId],
  );

  for (const gi of giRows) {
    if (!nodes.has(gi.id)) {
      nodes.set(gi.id, {
        id: gi.id,
        docType: 'GOODS_ISSUE',
        docNo: gi.issue_no,
        title: `Phiếu xuất kho (${gi.issue_no})`,
        date: gi.issue_date
          ? new Date(gi.issue_date).toISOString().slice(0, 10)
          : null,
        amount: Number(gi.item_amount || 0),
        status: gi.status,
        statusVariant:
          gi.status === 'CONFIRMED' || gi.status === 'POSTED'
            ? 'default'
            : 'secondary',
        partnerName: `SL xuất: -${Number(gi.item_qty || 0)}`,
        depth: currentDepth + 1,
        metadata: {
          salesOrderId: gi.sales_order_id,
          productionOrderId: gi.production_order_id,
        },
      });
      enqueueTraceNode(state, {
        id: gi.id,
        type: 'GOODS_ISSUE',
        depth: currentDepth + 1,
      });
    }

    addTraceEdge(state, {
      id: `e-item-${itemId}-gi-${gi.id}`,
      source: itemId,
      target: gi.id,
      relationType: 'ISSUE_OF',
      label: `Xuất kho (-${Number(gi.item_qty || 0)})`,
      amount: Number(gi.item_qty || 0),
      isTransitive: currentDepth > 0,
    });
  }

  // 3. Production Orders
  const poRows = await dataSource.query(
    `SELECT p.id, p.reference_no as "orderNo", p.planned_start_date as "orderDate", p.status, 'FG' as role, p.qty_to_produce as qty
       FROM erp_production_orders p
       WHERE p.finished_good_item_id = $1 AND p.is_deleted = false
       UNION
       SELECT p.id, p.reference_no as "orderNo", p.planned_start_date as "orderDate", p.status, 'COMPONENT' as role, SUM(m.qty_required) as qty
       FROM erp_production_orders p
       JOIN erp_production_order_materials m ON p.id = m.production_order_id
       WHERE m.item_id = $1 AND p.is_deleted = false
       GROUP BY p.id, p.reference_no, p.planned_start_date, p.status
       ORDER BY "orderDate" DESC LIMIT 15`,
    [itemId],
  );

  for (const po of poRows) {
    if (!nodes.has(po.id)) {
      nodes.set(po.id, {
        id: po.id,
        docType: 'PRODUCTION_ORDER',
        docNo: po.orderNo || `PO-${po.id.slice(0, 8)}`,
        title: `Lệnh sản xuất (${po.orderNo || ''})`,
        date: po.orderDate
          ? new Date(po.orderDate).toISOString().slice(0, 10)
          : null,
        amount: Number(po.qty || 0),
        status: po.status,
        statusVariant: po.status === 'COMPLETED' ? 'default' : 'secondary',
        partnerName:
          po.role === 'FG'
            ? `Thành phẩm: ${po.qty}`
            : `Nguyên vật liệu: ${po.qty}`,
        depth: currentDepth + 1,
      });
      enqueueTraceNode(state, {
        id: po.id,
        type: 'PRODUCTION_ORDER',
        depth: currentDepth + 1,
      });
    }

    const isFg = po.role === 'FG';
    addTraceEdge(state, {
      id: isFg
        ? `e-po-${po.id}-item-${itemId}`
        : `e-item-${itemId}-po-${po.id}`,
      source: isFg ? po.id : itemId,
      target: isFg ? itemId : po.id,
      relationType: isFg ? 'OUTPUT_OF' : 'MATERIAL_FOR',
      label: isFg ? 'Thành phẩm sản xuất' : 'Vật tư định mức',
      isTransitive: currentDepth > 0,
    });
  }
}
