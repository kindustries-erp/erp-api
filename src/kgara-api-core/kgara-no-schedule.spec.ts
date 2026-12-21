import * as fs from 'fs';
import * as path from 'path';

/** KGara đã ngừng: không được gắn lại lịch chạy nền cho phần đồng bộ (KINDU-5634). */
const SRC = path.resolve(__dirname, '..');
const SCHEDULE = /@Cron\(|@Interval\(|@Timeout\(|addCronJob\(|addInterval\(/;

function sourceFiles(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /(?<!\.spec)\.ts$/.test(entry.name) ? [full] : [];
  });
}

describe('KGara không có lịch chạy tự động', () => {
  it('không file nào vừa đặt lịch vừa đụng tới KGara', () => {
    const offenders = sourceFiles(SRC).filter((file) => {
      const source = fs.readFileSync(file, 'utf8');
      return SCHEDULE.test(source) && /kgara/i.test(source);
    });
    expect(offenders).toEqual([]);
  });

  it('bộ dò bắt được khai báo lịch', () => {
    expect(SCHEDULE.test("@Cron('0 9 * * *')")).toBe(true);
    expect(SCHEDULE.test('this.registry.addCronJob(name, job)')).toBe(true);
  });
});
