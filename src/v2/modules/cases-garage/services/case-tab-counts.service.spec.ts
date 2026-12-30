import { createSqlCapture } from '@/common/testing/sql-capture.testing';
import appDataSource from '@/db/data-source';
import { CaseGarage } from '../entities/case-garage.entity';
import { CaseTabCountsService } from './case-tab-counts.service';
import { CaseListQueryService } from './case-list-query.service';

const PERIOD = {
  start: new Date('2026-11-30T17:00:00Z'),
  end: new Date('2026-12-31T16:59:59.999Z'),
};

async function run() {
  const cap = await createSqlCapture(appDataSource.options.entities as never[]);
  cap.respond((sql) => {
    if (sql.includes('vehicle_receptions_garage')) return [{ count: 3 }];
    return [{ cnt: sql.includes('"workshop_tracked_at" IS NOT') ? '9' : '70' }];
  });
  const service = new CaseTabCountsService(
    cap.dataSource,
    new CaseListQueryService(
      cap.dataSource.getRepository(CaseGarage),
      {} as never,
    ),
  );
  const counts = await service.count(PERIOD);
  const find = (text: string) =>
    cap.calls.find(({ sql }) => sql.includes(text))!;
  return {
    counts,
    receptions: find('vehicle_receptions_garage'),
    cases: find('BETWEEN'),
    workshop: find('"workshop_tracked_at" IS NOT'),
  };
}

describe('CaseTabCountsService', () => {
  it('bảng xưởng gồm xe đã đưa vào bảng và phiếu tiếp nhận còn chờ', async () => {
    const { counts } = await run();
    expect(counts).toEqual({ receptions: 3, cases: 70, workshop: 12 });
  });

  it('phiếu dịch vụ: theo Kỳ, bỏ OJ, không lọc trạng thái nên gồm cả phiếu hủy', async () => {
    const { cases } = await run();
    expect(cases.sql).toMatch(/NOT \("c"\."origin" = \$\d+ AND/);
    expect(cases.sql).toContain(`CASE WHEN "c"."status" = 'COMPLETED'`);
    expect(cases.sql).not.toMatch(/"status" (NOT )?IN/);
    expect(cases.params).toEqual(
      expect.arrayContaining(['OJ', PERIOD.start, PERIOD.end]),
    );
  });

  it('bảng xưởng: bỏ xe chưa đưa vào bảng, xe đã xong và đã hủy', async () => {
    const { workshop } = await run();
    expect(workshop.sql).toContain('"c"."status" NOT IN');
    expect(workshop.params).toEqual(
      expect.arrayContaining(['COMPLETED', 'CANCELLED']),
    );
  });

  it('tiếp nhận: bỏ phiếu đã xóa và đã gắn phiếu dịch vụ', async () => {
    const { receptions } = await run();
    expect(receptions.sql).toContain('is_deleted = false');
    expect(receptions.sql).toContain('case_id IS NULL');
  });

  it('không lọc chi nhánh, vì các tab mở ra đều hiện mọi chi nhánh', async () => {
    const { cases, workshop } = await run();
    expect(cases.sql).not.toContain('branch_id');
    expect(workshop.sql).not.toContain('branch_id');
  });
});
