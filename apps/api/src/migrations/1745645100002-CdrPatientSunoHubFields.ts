import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Suno Hub–oriented discrete fields on cdr_patient; plan notes on cdr_patient_policy.
 * @see docs/suno-hub-cdr-patient-sync.md
 */
export class CdrPatientSunoHubFields1745645100002 implements MigrationInterface {
  name = 'CdrPatientSunoHubFields1745645100002'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        ADD COLUMN \`middle_name\` varchar(100) NULL AFTER \`family_name\`,
        ADD COLUMN \`preferred_name\` varchar(100) NULL AFTER \`middle_name\`,
        ADD COLUMN \`display_full_name\` varchar(255) NULL AFTER \`preferred_name\`,
        ADD COLUMN \`gender\` varchar(64) NULL AFTER \`sex\`,
        ADD COLUMN \`address_line1\` varchar(255) NULL AFTER \`phone\`,
        ADD COLUMN \`address_line2\` varchar(255) NULL AFTER \`address_line1\`,
        ADD COLUMN \`city\` varchar(100) NULL AFTER \`address_line2\`,
        ADD COLUMN \`state\` varchar(32) NULL AFTER \`city\`,
        ADD COLUMN \`country\` varchar(128) NULL AFTER \`state\`,
        ADD COLUMN \`postal_code\` varchar(32) NULL AFTER \`country\`,
        ADD COLUMN \`preferred_clinic_ehr_id\` varchar(255) NULL AFTER \`postal_code\`,
        ADD COLUMN \`preferred_provider_ehr_id\` varchar(255) NULL AFTER \`preferred_clinic_ehr_id\`,
        ADD COLUMN \`preferred_communication_method\` tinyint unsigned NULL AFTER \`preferred_provider_ehr_id\`,
        ADD COLUMN \`do_not_email\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`preferred_communication_method\`,
        ADD COLUMN \`do_not_message\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`do_not_email\`,
        ADD COLUMN \`photo_url\` varchar(1024) NULL AFTER \`do_not_message\`,
        ADD COLUMN \`referral_source_ehr_id\` varchar(255) NULL AFTER \`photo_url\`,
        ADD COLUMN \`referral_source_name\` varchar(255) NULL AFTER \`referral_source_ehr_id\`,
        ADD COLUMN \`sub_referral_source_ehr_id\` varchar(255) NULL AFTER \`referral_source_name\`,
        ADD COLUMN \`sub_referral_source_name\` varchar(255) NULL AFTER \`sub_referral_source_ehr_id\`,
        ADD COLUMN \`primary_care_physician_name\` varchar(255) NULL AFTER \`sub_referral_source_name\`,
        ADD COLUMN \`referring_physician_name\` varchar(255) NULL AFTER \`primary_care_physician_name\`,
        ADD COLUMN \`crm_segment\` tinyint unsigned NULL AFTER \`referring_physician_name\`,
        ADD COLUMN \`unread_inbound_message_count\` int unsigned NULL AFTER \`crm_segment\`,
        ADD COLUMN \`last_accessed_at\` datetime(3) NULL AFTER \`unread_inbound_message_count\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_policy\`
        ADD COLUMN \`plan_notes\` text NULL AFTER \`plan_name\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient_policy\`
        DROP COLUMN \`plan_notes\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        DROP COLUMN \`last_accessed_at\`,
        DROP COLUMN \`unread_inbound_message_count\`,
        DROP COLUMN \`crm_segment\`,
        DROP COLUMN \`referring_physician_name\`,
        DROP COLUMN \`primary_care_physician_name\`,
        DROP COLUMN \`sub_referral_source_name\`,
        DROP COLUMN \`sub_referral_source_ehr_id\`,
        DROP COLUMN \`referral_source_name\`,
        DROP COLUMN \`referral_source_ehr_id\`,
        DROP COLUMN \`photo_url\`,
        DROP COLUMN \`do_not_message\`,
        DROP COLUMN \`do_not_email\`,
        DROP COLUMN \`preferred_communication_method\`,
        DROP COLUMN \`preferred_provider_ehr_id\`,
        DROP COLUMN \`preferred_clinic_ehr_id\`,
        DROP COLUMN \`postal_code\`,
        DROP COLUMN \`country\`,
        DROP COLUMN \`state\`,
        DROP COLUMN \`city\`,
        DROP COLUMN \`address_line2\`,
        DROP COLUMN \`address_line1\`,
        DROP COLUMN \`gender\`,
        DROP COLUMN \`display_full_name\`,
        DROP COLUMN \`preferred_name\`,
        DROP COLUMN \`middle_name\`
    `)
  }
}
