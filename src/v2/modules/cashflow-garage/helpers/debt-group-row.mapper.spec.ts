import {
  toDebtGroupBreakdownRow,
  toDebtGroupCaseRow,
  toDebtGroupRow,
  toTextArray,
} from './debt-group-row.mapper';

describe('debt-group-row.mapper', () => {
  it('dòng nhóm: chuẩn hóa tiền, phần đối tượng, ngày', () => {
    const row = toDebtGroupRow({
      group_by: 'customer',
      group_key: 'OJ|KH1',
      group_label: 'An',
      license_plates: ['51A-1', '51A-2'],
      chassis_numbers: 'RLNVF1234',
      vehicle_brand_names: 'VinFast',
      vehicle_model_names: 'VF8',
      customer_names: 'An',
      customer_codes: 'KH001',
      account_key: 'OJ',
      case_count: 3,
      total_amount: '1000.50',
      paid_amount: '400',
      balance_amount: '600.5',
      customer_balance: '100.5',
      insurer_balance: '500',
      latest_date: new Date('2026-10-01T00:00:00Z'),
      aging_61_90: null,
    });
    expect(row).toMatchObject({
      groupBy: 'customer',
      groupKey: 'OJ|KH1',
      licensePlates: ['51A-1', '51A-2'],
      chassisNumbers: 'RLNVF1234',
      vehicleBrandNames: 'VinFast',
      vehicleModelNames: 'VF8',
      customerNames: 'An',
      customerCodes: 'KH001',
      caseCount: 3,
      totalAmount: 1000.5,
      balanceAmount: 600.5,
      customerBalance: 100.5,
      insurerBalance: 500,
      supplierBalance: 0,
      commissionBalance: 0,
      latestDate: '2026-10-01',
      aging61_90: 0,
    });
  });

  it('số hóa đơn: null khi không được xem, số khi có', () => {
    expect(toDebtGroupRow({ invoice_required: null })).toMatchObject({
      invoiceRequired: null,
      invoicedAmount: null,
      invoiceMissing: null,
      invoiceStatus: null,
    });
    expect(
      toDebtGroupCaseRow({
        invoice_required: '12',
        invoiced_amount: '8',
        invoice_missing: '4',
        invoice_status: 'PARTIAL',
      }),
    ).toMatchObject({
      invoiceRequired: 12,
      invoicedAmount: 8,
      invoiceMissing: 4,
      invoiceStatus: 'PARTIAL',
    });
  });

  it('mảng biển số dạng chuỗi postgres hoặc trống', () => {
    expect(toTextArray('{51A-1,"30F 2"}')).toEqual(['51A-1', '30F 2']);
    expect(toTextArray('{}')).toEqual([]);
    expect(toTextArray(undefined)).toEqual([]);
  });

  it('dòng phiếu và dòng bảng phụ', () => {
    expect(
      toDebtGroupCaseRow({
        case_id: 'c1',
        case_code: 'P1',
        balance_amount: '5',
      }),
    ).toMatchObject({ caseId: 'c1', caseCode: 'P1', balanceAmount: 5 });
    expect(
      toDebtGroupBreakdownRow({
        group_by: 'party',
        group_key: 'SUPPLIER|N1',
        party_type: 'SUPPLIER',
        supplier_balance: '9',
      }),
    ).toMatchObject({ partyType: 'SUPPLIER', supplierBalance: 9 });
  });
});
