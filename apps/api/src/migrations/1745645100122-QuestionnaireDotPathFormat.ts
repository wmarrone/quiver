import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: expand
 *
 * QVR-54: move stub-patient-intake, stub-consulting, and test-all-types version 1
 * onto the dot-path questionnaire document. Guards match the exact old JSON.
 * Answer rows are not read or written. Logs are row counts only.
 * Prod runs this only through the release migration task.
 */
export const LEGACY_STUB_SCHEMA_JSON = '{"version":1,"fields":[]}'
export const EMPTY_QUESTIONNAIRE_SCHEMA_JSON =
  '{"schemaVersion":1,"sections":[{"id":"main","title":"Main","order":0}],"questions":[]}'
export const TEST_ALL_TYPES_BEFORE_JSON =
  '{"schemaVersion":1,"sections":[{"id":"basics","title":"Basics","description":"Core question types","order":0},{"id":"followup","title":"Follow-up","description":"Conditional and advanced types","order":1}],"questions":[{"id":"preferred_contact","prompt":"How would you prefer to be contacted?","helpText":"Select one option.","required":true,"sectionId":"basics","order":0,"type":"single_select","options":[{"code":"email","label":"Email"},{"code":"phone","label":"Phone"},{"code":"mail","label":"Mail"}]},{"id":"interests","prompt":"Which topics interest you? (select all that apply)","required":true,"sectionId":"basics","order":1,"type":"multi_select","options":[{"code":"hearing","label":"Hearing health"},{"code":"balance","label":"Balance"},{"code":"tinnitus","label":"Tinnitus"},{"code":"accessories","label":"Accessories"}],"minSelections":1,"maxSelections":3},{"id":"comments","prompt":"Any additional comments?","required":false,"sectionId":"basics","order":2,"type":"free_text","maxLength":500,"multiline":true},{"id":"years_experience","prompt":"How many years of experience do you have in audiology?","required":true,"sectionId":"basics","order":3,"type":"numeric","min":0,"max":60,"integerOnly":true},{"id":"satisfaction","prompt":"Rate your overall satisfaction (1 = low, 5 = high)","required":true,"sectionId":"basics","order":4,"type":"scale","min":1,"max":5,"step":1,"minLabel":"Low","maxLabel":"High"},{"id":"start_date","prompt":"When did you start using our services?","required":true,"sectionId":"basics","order":5,"type":"date","minDate":"2020-01-01","maxDate":"2030-12-31"},{"id":"newsletter","prompt":"Would you like to receive our newsletter?","required":true,"sectionId":"basics","order":6,"type":"boolean","trueLabel":"Yes, sign me up","falseLabel":"No thanks"},{"id":"phone_number","prompt":"What is your phone number?","helpText":"Shown only when Phone is selected as preferred contact.","required":true,"sectionId":"followup","order":7,"showIf":{"operator":"equals","questionId":"preferred_contact","value":"phone"},"type":"free_text","maxLength":20,"multiline":false},{"id":"followup_detail","prompt":"Tell us more about your hearing interest.","required":false,"sectionId":"followup","order":8,"showIf":{"operator":"in","questionId":"interests","values":["hearing"]},"type":"free_text","maxLength":300,"multiline":false}],"scoring":[{"kind":"declarative","name":"engagement_score","description":"Weighted engagement score from satisfaction and experience.","terms":[{"questionId":"satisfaction","weight":2},{"questionId":"years_experience","weight":0.5},{"questionId":"newsletter","optionWeights":{"true":5,"false":0}}],"cutoffs":[{"max":9,"label":"Low"},{"min":10,"max":19,"label":"Medium"},{"min":20,"label":"High"}]}],"metadata":{"description":"Platform test questionnaire covering all seven question types, conditional logic, and scoring.","domain":"platform","category":"test","intendedPersonas":["SysAdmin"],"intendedApps":["ClinicalSuite","BusinessSuite"]},"attribution":{"shortText":"© Example Instrument. Used for platform testing only.","fullText":"This is sample attribution text for QA.\\n\\nLicensed instruments (THI, DHI, SWEMWBS, COSI, Mini-Cog, etc.) will carry real copyright and licensing language here once compliance clears them for catalog publication.","modalTitle":"Attribution & licensing (sample)"}}'
export const TEST_ALL_TYPES_AFTER_JSON =
  '{"schemaVersion":1,"sections":[{"id":"basics","title":"Basics","description":"Core question types","order":0},{"id":"followup","title":"Follow-up","description":"Conditional and advanced types","order":1}],"questions":[{"id":"preferred_contact","prompt":"How would you prefer to be contacted?","helpText":"Select one option.","required":true,"sectionId":"basics","order":0,"type":"single_select","options":[{"code":"email","label":"Email"},{"code":"phone","label":"Phone"},{"code":"mail","label":"Mail"}]},{"id":"interests","prompt":"Which topics interest you? (select all that apply)","required":true,"sectionId":"basics","order":1,"type":"multi_select","options":[{"code":"hearing","label":"Hearing health"},{"code":"balance","label":"Balance"},{"code":"tinnitus","label":"Tinnitus"},{"code":"accessories","label":"Accessories"}],"minSelections":1,"maxSelections":3},{"id":"comments","prompt":"Any additional comments?","required":false,"sectionId":"basics","order":2,"type":"free_text","maxLength":500,"multiline":true},{"id":"years_experience","prompt":"How many years of experience do you have in audiology?","required":true,"sectionId":"basics","order":3,"type":"numeric","min":0,"max":60,"integerOnly":true},{"id":"satisfaction","prompt":"Rate your overall satisfaction (1 = low, 5 = high)","required":true,"sectionId":"basics","order":4,"type":"scale","min":1,"max":5,"step":1,"minLabel":"Low","maxLabel":"High"},{"id":"start_date","prompt":"When did you start using our services?","required":true,"sectionId":"basics","order":5,"type":"date","minDate":"2020-01-01","maxDate":"2030-12-31"},{"id":"newsletter","prompt":"Would you like to receive our newsletter?","required":true,"sectionId":"basics","order":6,"type":"boolean","trueLabel":"Yes, sign me up","falseLabel":"No thanks"},{"id":"phone_number","prompt":"What is your phone number?","helpText":"Shown only when Phone is selected as preferred contact.","required":true,"sectionId":"followup","order":7,"showIf":{"operator":"equals","path":"preferred_contact","value":"phone"},"type":"free_text","maxLength":20,"multiline":false},{"id":"followup_detail","prompt":"Tell us more about your hearing interest.","required":false,"sectionId":"followup","order":8,"showIf":{"operator":"in","path":"interests","values":["hearing"]},"type":"free_text","maxLength":300,"multiline":false}],"scoring":[{"kind":"declarative","name":"engagement_score","description":"Weighted engagement score from satisfaction and experience.","terms":[{"path":"satisfaction","weight":2},{"path":"years_experience","weight":0.5},{"path":"newsletter","optionWeights":{"true":5,"false":0}}],"cutoffs":[{"max":9,"label":"Low"},{"min":10,"max":19,"label":"Medium"},{"min":20,"label":"High"}]}],"metadata":{"description":"Platform test questionnaire covering all seven question types, conditional logic, and scoring.","domain":"platform","category":"test","intendedPersonas":["SysAdmin"],"intendedApps":["ClinicalSuite","BusinessSuite"]},"attribution":{"shortText":"© Example Instrument. Used for platform testing only.","fullText":"This is sample attribution text for QA.\\n\\nLicensed instruments (THI, DHI, SWEMWBS, COSI, Mini-Cog, etc.) will carry real copyright and licensing language here once compliance clears them for catalog publication.","modalTitle":"Attribution & licensing (sample)"}}'

const MIGRATION = 'QuestionnaireDotPathFormat1745645100122'

function affectedRows(result: unknown): number {
  const header = Array.isArray(result) ? result[0] : result
  if (header != null && typeof header === 'object' && 'affectedRows' in header) {
    return Number((header as { affectedRows: number }).affectedRows)
  }
  return 0
}

async function replaceSchema(
  queryRunner: QueryRunner,
  slug: string,
  fromJson: string,
  toJson: string,
): Promise<void> {
  const result = await queryRunner.query(
    `UPDATE \`workflow_definition\`
        SET \`schema\` = CAST(? AS JSON), \`updated_at\` = NOW(3)
      WHERE \`slug\` = ? AND \`version\` = 1 AND \`schema\` = CAST(? AS JSON)`,
    [toJson, slug, fromJson],
  )
  console.log(JSON.stringify({ migration: MIGRATION, slug, updated: affectedRows(result) }))
}

export class QuestionnaireDotPathFormat1745645100122 implements MigrationInterface {
  name = MIGRATION

  public async up(queryRunner: QueryRunner): Promise<void> {
    await replaceSchema(
      queryRunner,
      'stub-patient-intake',
      LEGACY_STUB_SCHEMA_JSON,
      EMPTY_QUESTIONNAIRE_SCHEMA_JSON,
    )
    await replaceSchema(
      queryRunner,
      'stub-consulting',
      LEGACY_STUB_SCHEMA_JSON,
      EMPTY_QUESTIONNAIRE_SCHEMA_JSON,
    )
    await replaceSchema(
      queryRunner,
      'test-all-types',
      TEST_ALL_TYPES_BEFORE_JSON,
      TEST_ALL_TYPES_AFTER_JSON,
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await replaceSchema(
      queryRunner,
      'stub-patient-intake',
      EMPTY_QUESTIONNAIRE_SCHEMA_JSON,
      LEGACY_STUB_SCHEMA_JSON,
    )
    await replaceSchema(
      queryRunner,
      'stub-consulting',
      EMPTY_QUESTIONNAIRE_SCHEMA_JSON,
      LEGACY_STUB_SCHEMA_JSON,
    )
    await replaceSchema(
      queryRunner,
      'test-all-types',
      TEST_ALL_TYPES_AFTER_JSON,
      TEST_ALL_TYPES_BEFORE_JSON,
    )
  }
}
