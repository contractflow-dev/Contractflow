import type { EntityManager } from 'typeorm';
import { EMilestoneStatus } from '@contractflow/contracts-schema';
import type {
  ICompanyProgressReader,
  IContractStageProgress,
} from '../interface/company-progress-persistence.interface';

/**
 * Each stage with its milestones' weight × approved share over 10,000, rounded
 * down: the same sum as `MilestoneRepository.approvedProgressByStage`, for
 * several contracts in one query.
 */
const STAGES_SQL = `
  SELECT s.contract_id AS "contractId",
         s.weight_bps AS "weightBps",
         s.status AS "status",
         s.is_applicable AS "isApplicable",
         TO_CHAR(s.planned_start_date, 'YYYY-MM-DD') AS "plannedStartDate",
         TO_CHAR(s.planned_end_date, 'YYYY-MM-DD') AS "plannedEndDate",
         COALESCE(SUM(m.weight_bps::bigint * m.approved_bps)
           FILTER (WHERE m.status <> $2), 0)::bigint / 10000 AS "approvedBps"
    FROM contract_stage s
    LEFT JOIN milestone m
      ON m.contract_stage_id = s.id AND m.contract_id = s.contract_id
   WHERE s.contract_id = ANY($1)
   GROUP BY s.id
`;

type StageRow = Omit<IContractStageProgress, 'approvedBps'> & {
  approvedBps: string;
};

export class TypeOrmCompanyProgressReader implements ICompanyProgressReader {
  constructor(private readonly manager: EntityManager) {}

  async stagesOf(contractIds: string[]): Promise<IContractStageProgress[]> {
    if (contractIds.length === 0) return [];
    const rows = (await this.manager.query(STAGES_SQL, [
      contractIds,
      EMilestoneStatus.CANCELLED,
    ])) as StageRow[];
    return rows.map((row) => ({
      ...row,
      approvedBps: Number(row.approvedBps),
    }));
  }
}
