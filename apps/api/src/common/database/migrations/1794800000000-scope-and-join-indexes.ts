import type { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Indexes every unindexed scope column (`contract_id`, `company_id`) and the
 * foreign keys that queries join or filter on, as the engineering rules
 * require (section 3.9). Each column here was in no index at all.
 *
 * Left out on purpose: audit actor columns (`*_by_id`, `actor_*`,
 * `author_*`, `sender_*`). They are only followed from the row to the
 * member or user it names, which uses that table's primary key.
 *
 * Indexes only: no data changes, and `down` drops exactly these.
 */
const INDEXED: ReadonlyArray<readonly [table: string, column: string]> = [
  ['comment', 'contract_id'],
  ['compliance_record', 'contract_id'],
  ['compliance_requirement', 'contract_id'],
  ['contract_role_invitation', 'company_id'],
  ['contract_site', 'contract_id'],
  ['contract_variation_approval', 'contract_id'],
  ['contract_variation_evidence', 'contract_id'],
  ['contract_variation_impact', 'contract_id'],
  ['conversation', 'contract_id'],
  ['hse_incident_person', 'contract_id'],
  ['hse_inspection_finding', 'contract_id'],
  ['inventory_item', 'contract_id'],
  ['inventory_transaction', 'contract_id'],
  ['invoice_adjustment', 'contract_id'],
  ['invoice_attachment', 'contract_id'],
  ['invoice_line_item', 'contract_id'],
  ['milestone_submission_evidence', 'contract_id'],
  ['milestone_submission_item', 'contract_id'],
  ['notification', 'contract_id'],
  ['site_daily_log_attachment', 'contract_id'],
  ['site_daily_log_equipment', 'contract_id'],
  ['site_daily_log_labour', 'contract_id'],
  ['site_daily_log_visitor', 'contract_id'],
  ['comment', 'parent_comment_id'],
  ['compliance_record', 'compliance_requirement_id'],
  ['compliance_record', 'contract_party_id'],
  ['contract', 'lifecycle_template_version_id'],
  ['contract', 'parent_contract_id'],
  ['contract_party_invitation', 'source_company_id'],
  ['contract_stage', 'template_stage_id'],
  ['contract_variation', 'supersedes_variation_id'],
  ['contract_variation_evidence', 'document_version_id'],
  ['conversation_participant', 'company_user_id'],
  ['conversation_participant', 'conversation_id'],
  ['document_link', 'document_id'],
  ['hse_corrective_action', 'assigned_to_company_user_id'],
  ['hse_incident', 'contract_site_id'],
  ['hse_incident_person', 'company_user_id'],
  ['hse_inspection', 'contract_site_id'],
  ['hse_inspection', 'inspector_company_user_id'],
  ['inventory_item', 'contract_party_id'],
  ['inventory_item', 'contract_site_id'],
  ['inventory_transaction', 'inventory_item_id'],
  ['inventory_transaction', 'site_daily_log_id'],
  ['invoice', 'billed_to_party_id'],
  ['invoice_attachment', 'document_version_id'],
  ['lifecycle_template', 'owner_company_id'],
  ['message', 'conversation_id'],
  ['milestone_outstanding_item', 'accepted_by_decision_id'],
  ['milestone_submission', 'previous_decision_id'],
  ['milestone_submission_evidence', 'document_version_id'],
  ['notification', 'recipient_user_id'],
  ['site_daily_log', 'contract_party_id'],
  ['site_daily_log_attachment', 'document_version_id'],
  ['user_session', 'user_id'],
];

const indexName = (table: string, column: string) => `ix_${table}_${column}`;

export class ScopeAndJoinIndexes1794800000000 implements MigrationInterface {
  name = 'ScopeAndJoinIndexes1794800000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    for (const [table, column] of INDEXED) {
      await queryRunner.query(
        `CREATE INDEX IF NOT EXISTS "${indexName(table, column)}" ON "${table}" ("${column}")`,
      );
    }
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    for (const [table, column] of [...INDEXED].reverse()) {
      await queryRunner.query(
        `DROP INDEX IF EXISTS "${indexName(table, column)}"`,
      );
    }
  }
}
