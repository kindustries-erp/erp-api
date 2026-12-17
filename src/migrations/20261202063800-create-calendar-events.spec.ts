import { QueryRunner } from 'typeorm';
import { CreateCalendarEvents20261202063800 } from './20261202063800-create-calendar-events';

describe('CreateCalendarEvents20261202063800', () => {
  const makeRunner = () => {
    const query = jest.fn(() => Promise.resolve([]));
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c: unknown[]) => c[0] as string).join('\n');

  it('up() tạo bảng calendar_events với đầy đủ cột và index active', async () => {
    const { runner, query } = makeRunner();
    await new CreateCalendarEvents20261202063800().up(runner);
    const sql = sqlOf(query);

    expect(sql).toContain('CREATE TABLE IF NOT EXISTS "calendar_events"');
    expect(sql).toContain('"created_by" uuid NOT NULL');
    expect(sql).toContain('"title" character varying(200) NOT NULL');
    expect(sql).toContain('"start_at" timestamptz NOT NULL');
    expect(sql).toContain('"is_all_day" boolean NOT NULL DEFAULT false');
    expect(sql).toContain(
      '"color_token" character varying(32) NOT NULL DEFAULT \'teal\'',
    );
    expect(sql).toContain('"is_deleted" boolean NOT NULL DEFAULT false');
    expect(sql).toContain('IDX_calendar_events_start_at_active');
    expect(sql).toContain('IDX_calendar_events_is_deleted');
  });

  it('down() xóa index và bảng calendar_events', async () => {
    const { runner, query } = makeRunner();
    await new CreateCalendarEvents20261202063800().down(runner);
    const sql = sqlOf(query);

    expect(sql).toContain(
      'DROP INDEX IF EXISTS "IDX_calendar_events_is_deleted"',
    );
    expect(sql).toContain(
      'DROP INDEX IF EXISTS "IDX_calendar_events_start_at_active"',
    );
    expect(sql).toContain('DROP TABLE IF EXISTS "calendar_events"');
  });
});
