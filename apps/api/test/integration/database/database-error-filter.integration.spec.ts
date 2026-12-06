import { QueryFailedError, type DataSource, type QueryRunner } from 'typeorm';
import { databaseErrorResponse } from '../../../src/common/filters/database-error.filter';
import { integrationEntities } from './integration-entities';
import {
  destroyPostgresTestDatabase,
  initializePostgresTestDatabase,
} from './postgres-test-database';

/**
 * Real PostgreSQL failures, so the filter's reading of the driver's code and
 * detail matches what the database actually reports.
 */
describe('database error mapping on PostgreSQL', () => {
  let dataSource: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    dataSource = await initializePostgresTestDatabase(integrationEntities);
  }, 60_000);

  beforeEach(async () => {
    runner = dataSource.createQueryRunner();
    await runner.startTransaction();
    await runner.query(`
      CREATE TEMP TABLE parent (
        id int PRIMARY KEY,
        name text UNIQUE,
        n int CHECK (n > 0)
      ) ON COMMIT DROP;
      CREATE TEMP TABLE child (parent_id int REFERENCES parent (id)) ON COMMIT DROP;
      CREATE FUNCTION pg_temp.settled() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'A settled row can''t change.'; END $$;
      CREATE TRIGGER parent_settled BEFORE UPDATE ON parent
        FOR EACH ROW EXECUTE FUNCTION pg_temp.settled();
      INSERT INTO parent VALUES (1, 'one', 1);
      INSERT INTO child VALUES (1);
    `);
  });

  afterEach(async () => {
    await runner.rollbackTransaction();
    await runner.release();
  });

  afterAll(() => destroyPostgresTestDatabase());

  async function failure(sql: string) {
    await runner.query('SAVEPOINT attempt');
    try {
      await runner.query(sql);
    } catch (error) {
      await runner.query('ROLLBACK TO SAVEPOINT attempt');
      expect(error).toBeInstanceOf(QueryFailedError);
      const response = databaseErrorResponse(
        (error as QueryFailedError).driverError,
      );
      return response && [response.getStatus(), response.message];
    }
    throw new Error(`Expected "${sql}" to fail.`);
  }

  it('maps a duplicate to 409', async () => {
    expect(await failure(`INSERT INTO parent VALUES (2, 'one', 1)`)).toEqual([
      409,
      expect.stringContaining('conflicts with an existing record'),
    ]);
  });

  it('tells a row still in use from a reference to nothing', async () => {
    expect(await failure('DELETE FROM parent WHERE id = 1')).toEqual([
      409,
      expect.stringContaining('still in use'),
    ]);
    expect(await failure('INSERT INTO child VALUES (99)')).toEqual([
      400,
      expect.stringContaining('doesn’t exist'),
    ]);
  });

  it('maps a trigger protecting a row to 409', async () => {
    expect(await failure(`UPDATE parent SET name = 'uno'`)).toEqual([
      409,
      expect.stringContaining('can no longer be edited'),
    ]);
  });

  it('maps broken checks and bad values to 400', async () => {
    for (const sql of [
      `INSERT INTO parent VALUES (3, 'three', 0)`,
      `INSERT INTO parent (name) VALUES ('no id')`,
      `SELECT 'not a number'::int`,
    ]) {
      expect(await failure(sql)).toEqual([
        400,
        expect.stringContaining('aren’t valid'),
      ]);
    }
  });

  it('leaves a syntax error to the 500 handler', async () => {
    expect(await failure('SELEC 1')).toBeNull();
  });
});
