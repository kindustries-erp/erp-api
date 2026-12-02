import { QueryRunner } from 'typeorm';
import { RenameCoreUserPreferences20261201223900 } from './20261201223900-rename-core-user-preferences';

describe('RenameCoreUserPreferences20261201223900', () => {
  const makeRunner = () => {
    const query = jest.fn().mockResolvedValue(undefined);
    return { runner: { query } as unknown as QueryRunner, query };
  };
  const sqlOf = (query: jest.Mock) =>
    query.mock.calls.map((c) => c[0] as string).join('\n');

  it('up() renames core_user_preferences to user_preferences and updates PK/index', async () => {
    const { runner, query } = makeRunner();
    await new RenameCoreUserPreferences20261201223900().up(runner);
    const sql = sqlOf(query);
    expect(sql).toContain('RENAME TO "user_preferences"');
    expect(sql).toContain('TO "PK_user_preferences_id"');
    expect(sql).toContain('"UQ_user_preferences_user_id"');
  });

  it('down() restores core_user_preferences table name and constraints', async () => {
    const { runner, query } = makeRunner();
    await new RenameCoreUserPreferences20261201223900().down(runner);
    const sql = sqlOf(query);
    expect(sql).toContain('RENAME TO "core_user_preferences"');
    expect(sql).toContain('TO "PK_core_user_preferences_id"');
    expect(sql).toContain('TO "IDX_core_user_preferences_user_id"');
  });
});
