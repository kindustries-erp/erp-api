import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  CASHFLOW_CLASSIFICATIONS,
  CASHFLOW_PURPOSES,
} from '@/v2/modules/cashflow-vouchers-management/constants/cashflow-attributes.constants';

import {
  RECON_CLASSIFICATION_LABELS,
  RECON_PURPOSE_LABELS,
} from './reconciliation-finance-labels';

const WEB_LABELS = join(
  __dirname,
  '../../../../../../erp-web/src/v2/core/cashflow-vouchers/locales/cashflowAttributeLabels.ts',
);

describe('nhãn phân loại/mục đích trong file đối chiếu', () => {
  it('đủ nhãn cho mọi mã', () => {
    expect(Object.keys(RECON_CLASSIFICATION_LABELS).sort()).toEqual(
      [...CASHFLOW_CLASSIFICATIONS].sort(),
    );
    expect(Object.keys(RECON_PURPOSE_LABELS).sort()).toEqual(
      [...CASHFLOW_PURPOSES].sort(),
    );
  });

  // CI của erp-api không có repo web bên cạnh.
  (existsSync(WEB_LABELS) ? it : it.skip)('khớp chữ với web', () => {
    const web = readFileSync(WEB_LABELS, 'utf8');
    for (const label of [
      ...Object.values(RECON_CLASSIFICATION_LABELS),
      ...Object.values(RECON_PURPOSE_LABELS),
    ]) {
      expect(web.includes(`"${label}"`) || web.includes(`'${label}'`)).toBe(
        true,
      );
    }
  });
});
