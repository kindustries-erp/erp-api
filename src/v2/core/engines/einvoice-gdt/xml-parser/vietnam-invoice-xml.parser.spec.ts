import { parseVietnamInvoiceXml } from './vietnam-invoice-xml.parser';

describe('vietnam-invoice-xml.parser', () => {
  it('should parse TT78 XML and uppercase unit', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <SHDon>123456</SHDon>
      <KHHDOn>1C24TAA</KHHDOn>
      <NLap>2026-09-28</NLap>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>CONG TY TNHH ABC</Ten>
        <MST>0101234567</MST>
      </NBan>
      <NMua>
        <Ten>CONG TY TNHH XYZ</Ten>
        <MST>0309876543</MST>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <STT>1</STT>
          <THHDVu>Dau nhot oto</THHDVu>
          <DVTinh>can</DVTinh>
          <SLuong>5</SLuong>
          <DGia>200000</DGia>
          <ThTien>1000000</ThTien>
          <TSuat>10%</TSuat>
          <TThue>100000</TThue>
        </HHDVu>
        <HHDVu>
          <STT>2</STT>
          <THHDVu>Loc gio dong co</THHDVu>
          <DVTinh>bộ</DVTinh>
          <SLuong>2</SLuong>
          <DGia>150000</DGia>
          <ThTien>300000</ThTien>
          <TSuat>10%</TSuat>
          <TThue>30000</TThue>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>1300000</TgTCThue>
        <TgTThue>130000</TgTThue>
        <TgTTTBSo>1430000</TgTTTBSo>
      </TToan>
    </NDHDon>
  </DLHDon>
</HDon>`;

    const parsed = parseVietnamInvoiceXml(xml);
    expect(parsed).not.toBeNull();
    expect(parsed?.invoiceNo).toBe('123456');
    expect(parsed?.items).toHaveLength(2);
    expect(parsed?.items[0].unit).toBe('CAN');
    expect(parsed?.items[1].unit).toBe('BỘ');
  });

  it('should parse VinFast XML and uppercase unit', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<Invoice>
  <InvoiceNumber>789012</InvoiceNumber>
  <SerialNo>1C24VFA</SerialNo>
  <InvoiceDate>2026-09-28</InvoiceDate>
  <SellerName>CONG TY CO PHAN SAN XUAT VA KINH DOANH VINFAST</SellerName>
  <SellerTaxCode>0108926276</SellerTaxCode>
  <InvoiceDetails>
    <Row>
      <ItemName>EEP63012001AB - Bo pin dien</ItemName>
      <Unit>cái</Unit>
      <Quantity>1</Quantity>
      <UnitPrice>50000000</UnitPrice>
      <AmountBeforeTax>50000000</AmountBeforeTax>
      <VATRate>10</VATRate>
      <VATAmount>5000000</VATAmount>
    </Row>
  </InvoiceDetails>
  <TotalBeforeTax>50000000</TotalBeforeTax>
  <TaxAmount>5000000</TaxAmount>
  <TotalAmount>55000000</TotalAmount>
</Invoice>`;

    const parsed = parseVietnamInvoiceXml(xml);
    expect(parsed).not.toBeNull();
    expect(parsed?.invoiceNo).toBe('789012');
    expect(parsed?.items).toHaveLength(1);
    expect(parsed?.items[0].itemCode).toBe('VF-EEP63012001AB');
    expect(parsed?.items[0].unit).toBe('CÁI');
  });

  it('should parse TT78 personal customer invoice with HVTNMHang and empty Ten/MST', () => {
    const xml = `<?xml version="1.0" encoding="utf-8"?>
<HDon>
  <DLHDon>
    <TTChung>
      <SHDon>1208</SHDon>
      <KHHDOn>C26TGA</KHHDOn>
      <NLap>2026-07-13</NLap>
    </TTChung>
    <NDHDon>
      <NBan>
        <Ten>CÔNG TY CỔ PHẦN GREENWAY AUTOMOTIVES - CHI NHÁNH NAM SÀI GÒN</Ten>
        <MST>0318334886-003</MST>
      </NBan>
      <NMua>
        <Ten/>
        <MST/>
        <DChi>Buôn Kŏ Hneh , Cư Mgar, Daklak</DChi>
        <SDThoai>0777030927</SDThoai>
        <HVTNMHang>NGUYỄN THỊ THÙY TRANG</HVTNMHang>
      </NMua>
      <DSHHDVu>
        <HHDVu>
          <STT>1</STT>
          <THHDVu>MỨC KHẤU TRỪ VÀ GIẢM TRỪ THEO QUY ĐỊNH CỦA BẢO HIỂM CHO XE 47A49851 QT GR-PDV2606-0028</THHDVu>
          <DVTinh>Chiếc</DVTinh>
          <SLuong>1</SLuong>
          <DGia>2905926</DGia>
          <ThTien>2905926</ThTien>
        </HHDVu>
      </DSHHDVu>
      <TToan>
        <TgTCThue>2905926</TgTCThue>
        <TgTThue>232474</TgTThue>
        <TgTTTBSo>3138400</TgTTTBSo>
      </TToan>
    </NDHDon>
  </DLHDon>
</HDon>`;

    const parsed = parseVietnamInvoiceXml(xml);
    expect(parsed).not.toBeNull();
    expect(parsed?.invoiceNo).toBe('1208');
    expect(parsed?.buyerName).toBeNull();
    expect(parsed?.buyerTaxCode).toBeNull();
    expect(parsed?.buyerPersonalName).toBe('NGUYỄN THỊ THÙY TRANG');
    expect(parsed?.buyerAddress).toBe('Buôn Kŏ Hneh , Cư Mgar, Daklak');
    expect(parsed?.totalAmount).toBe(3138400);
  });

  describe('số liệu dòng hàng', () => {
    const parseLines = (lines: string) =>
      parseVietnamInvoiceXml(
        `<HDon><DLHDon><TTChung><SHDon>1</SHDon><KHHDon>C26TAA</KHHDon><NLap>2026-09-28</NLap></TTChung><NDHDon><NBan><Ten>A</Ten><MST>0101</MST></NBan><NMua><Ten>B</Ten></NMua><DSHHDVu>${lines}</DSHHDVu></NDHDon></DLHDon></HDon>`,
      ).items;

    it('đọc tiền thuế và thành tiền trong TTKhac', () => {
      const [line] = parseLines(
        `<HHDVu><TChat>1</TChat><THHDVu>Lốp</THHDVu><SLuong>1</SLuong><DGia>1000</DGia><ThTien>1000</ThTien><TSuat>8%</TSuat><TTKhac><TTin><TTruong>VATAmount</TTruong><DLieu>81</DLieu></TTin><TTin><TTruong>Amount</TTruong><DLieu>1081</DLieu></TTin></TTKhac></HHDVu>`,
      );
      expect(line).toMatchObject({
        vatRate: 0.08,
        vatAmount: 81,
        totalAmount: 1081,
        computedFields: [],
        lineKind: 'GOODS',
      });
    });

    it('đọc thẻ ThTCThue, giữ nhãn KCT và loại dòng chiết khấu', () => {
      const [free, discount] = parseLines(
        `<HHDVu><STT>1</STT><THHDVu>Phí</THHDVu><ThTien>500</ThTien><TSuat>KCT</TSuat><ThTCThue>500</ThTCThue></HHDVu><HHDVu><STT>2</STT><TChat>3</TChat><THHDVu>CK</THHDVu><ThTien>50</ThTien><TSuat>8%</TSuat></HHDVu>`,
      );
      expect(free).toMatchObject({
        vatRateLabel: 'KCT',
        totalAmount: 500,
        computedFields: [],
      });
      expect(discount).toMatchObject({
        lineKind: 'DISCOUNT',
        vatAmount: 4,
        totalAmount: 54,
        computedFields: ['vatAmount', 'totalAmount'],
      });
    });
  });

  it('lấy số HĐ gốc từ dòng hàng bất kỳ khi XML không có thẻ liên quan', () => {
    const parsed = parseVietnamInvoiceXml(
      `<HDon><DLHDon><TTChung><SHDon>1745</SHDon><KHHDon>C26TGA</KHHDon><NLap>2026-09-28</NLap></TTChung><NDHDon><DSHHDVu><HHDVu><STT>1</STT><THHDVu>THAY THẾ CÒI XE</THHDVu></HHDVu><HHDVu><STT>2</STT><TChat>4</TChat><THHDVu>Hóa đơn thay thế cho hóa đơn điện tử mẫu 1 ký hiệu C26TGA số 1739 lập ngày 25/09/2026</THHDVu></HHDVu></DSHHDVu></NDHDon></DLHDon></HDon>`,
    );
    expect(parsed).toMatchObject({
      relatedInvoiceNo: '1739',
      relatedSerialNo: 'C26TGA',
    });
  });
});
