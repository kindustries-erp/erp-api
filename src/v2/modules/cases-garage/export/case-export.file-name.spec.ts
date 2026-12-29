import type { ExportCasesDto } from '../dto/case-export.dto';
import { buildCaseExportFileName } from './case-export.file-name';

const NOW = new Date(2026, 0, 5, 7, 8, 9);
const name = (dto: Partial<ExportCasesDto>) =>
  buildCaseExportFileName({ mode: 'by-period', ...dto }, NOW);

describe('buildCaseExportFileName', () => {
  it('theo bộ lọc hiện tại', () => {
    expect(name({ mode: 'by-current-filter', classification: 'KHAC' })).toBe(
      'Bang_ke_phieu_dich_vu_theo_bo_loc_20260105_070809.xlsx',
    );
  });

  it.each([
    [undefined, 'Tat_ca_phan_loai'],
    ['ALL', 'Tat_ca_phan_loai'],
    ['KY_GUI_NOI_BO', 'Ky_gui_noi_bo'],
    ['SUA_CHUA_CHUNG', 'Sua_chua_chung'],
    ['OJ', 'OJ'],
    ['OJ_NGOAI', 'OJ'],
    ['KHAC', 'Khac'],
  ])('theo kỳ: phân loại %s', (classification, label) => {
    expect(name({ classification })).toBe(
      `Bang_ke_phieu_dich_vu_${label}_Ket_thuc_20260105_070809.xlsx`,
    );
  });

  it('báo cáo lợi nhuận kèm khoảng ngày', () => {
    expect(
      name({
        template: 'profit',
        date_from: '2026-12-01',
        date_to: '2026-12-31',
      }),
    ).toBe(
      'Bao_cao_loi_nhuan_chi_tiet_2026-12-01_2026-12-31_20260105_070809.xlsx',
    );
  });

  it('mọi trạng thái', () => {
    expect(name({ status: 'all' })).toContain('_Tat_ca_trang_thai_');
  });

  it('mã lạ bị làm sạch để không chèn được vào header', () => {
    expect(name({ classification: 'a"; x\r\n/..' })).toMatch(
      /^[A-Za-z0-9_.-]+$/,
    );
  });
});
