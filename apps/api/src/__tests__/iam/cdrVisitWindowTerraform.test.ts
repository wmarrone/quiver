import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const REPO_ROOT = path.resolve(__dirname, '../../../../..')

function readTf(relPath: string): string {
  return readFileSync(path.join(REPO_ROOT, relPath), 'utf8')
}

describe('CDR visit-window Terraform & IAM policy invariants (QVR-247-AC25, AC27, BH247P-1)', () => {
  for (const env of ['test', 'prod'] as const) {
    describe(`infra/envs/${env}/cdr_harvest.tf`, () => {
      const tf = readTf(`infra/envs/${env}/cdr_harvest.tf`)

      it('keeps existing 30-min module.cdr_harvest untouched and adds 5-min America/Chicago visit-window schedule', () => {
        expect(tf).toContain('schedule_expression = "rate(30 minutes)"')
        expect(tf).toContain('resource "aws_scheduler_schedule_group" "cdr_harvest_visit_window"')
        expect(tf).toContain('resource "aws_scheduler_schedule" "cdr_harvest_visit_window"')
        expect(tf).toContain('schedule_expression          = "rate(5 minutes)"')
        expect(tf).toContain('schedule_expression_timezone = "America/Chicago"')
      })

      it('pins scheduler trust policy to aws:SourceAccount and the dedicated visit-window schedule-group ARN', () => {
        const assumeStart = tf.indexOf(
          'data "aws_iam_policy_document" "cdr_harvest_visit_window_scheduler_assume"',
        )
        const assumeEnd = tf.indexOf('resource "aws_iam_role" "cdr_harvest_visit_window_scheduler"')
        const assumeBlock = tf.slice(assumeStart, assumeEnd)
        expect(assumeStart).toBeGreaterThan(-1)
        expect(assumeEnd).toBeGreaterThan(assumeStart)
        expect(assumeBlock).toContain('test     = "StringEquals"')
        expect(assumeBlock).toContain('variable = "aws:SourceAccount"')
        expect(assumeBlock).toContain('values   = [local.hipaa_account_id]')
        expect(assumeBlock).toContain('test     = "ArnLike"')
        expect(assumeBlock).toContain('variable = "aws:SourceArn"')
        expect(assumeBlock).toContain(
          'values   = [aws_scheduler_schedule_group.cdr_harvest_visit_window.arn]',
        )
      })

      it('scopes ecs:RunTask to the cdr-harvest task definition family + cluster and iam:PassRole to the two task/exec roles only', () => {
        const policyStart = tf.indexOf(
          'data "aws_iam_policy_document" "cdr_harvest_visit_window_run_task"',
        )
        const policyEnd = tf.indexOf(
          'resource "aws_iam_role_policy" "cdr_harvest_visit_window_run_task"',
        )
        const policyBlock = tf.slice(policyStart, policyEnd)
        expect(policyStart).toBeGreaterThan(-1)
        expect(policyEnd).toBeGreaterThan(policyStart)
        expect(policyBlock).toContain(
          '"arn:aws:ecs:${local.aws_region}:${local.hipaa_account_id}:task-definition/${module.cdr_harvest.task_definition_family}:*"',
        )
        expect(policyBlock).toContain('variable = "ecs:cluster"')
        expect(policyBlock).toContain('values   = [module.ecs_service.cluster_arn]')
        expect(policyBlock).toContain('aws_iam_role.cdr_harvest_task.arn')
        expect(policyBlock).toContain('module.ecs_service.execution_role_arn')
        expect(policyBlock).toContain('variable = "iam:PassedToService"')
        expect(policyBlock).toContain('values   = ["ecs-tasks.amazonaws.com"]')
        expect(policyBlock).not.toMatch(/"\*"/)
      })

      it('passes strictly containerOverrides with name=cdr-harvest and command=[--visit-window] (zero env override, zero extra keys)', () => {
        const schedStart = tf.indexOf(
          'resource "aws_scheduler_schedule" "cdr_harvest_visit_window"',
        )
        const schedEnd = tf.indexOf(
          'resource "aws_ecs_task_definition" "clinical_measures_backfill"',
        )
        const schedBlock = tf.slice(schedStart, schedEnd > schedStart ? schedEnd : undefined)
        expect(schedBlock).toContain('input = jsonencode({')
        expect(schedBlock).toContain('name    = "cdr-harvest"')
        expect(schedBlock).toContain(
          'command = ["node", "dist/jobs/cdr-harvest/run.js", "--visit-window"]',
        )
        expect(schedBlock).not.toContain('CDR_HARVEST_VISIT_WINDOW')
        expect(schedBlock).not.toContain('environment')
      })

      it('adds zero new secrets or KMS grants on the task role', () => {
        const kmsGrants = tf.match(/kms:Decrypt/g) ?? []
        const secretGrants = tf.match(/secretsmanager:GetSecretValue/g) ?? []
        expect(kmsGrants.length).toBeLessThanOrEqual(2)
        expect(secretGrants.length).toBeLessThanOrEqual(2)
      })

      if (env === 'prod') {
        it('guards the prod visit-window schedule behind terraform_data.require_prod_image_digests', () => {
          const scheduleIdx = tf.indexOf(
            'resource "aws_scheduler_schedule" "cdr_harvest_visit_window"',
          )
          const scheduleBlock = tf.slice(scheduleIdx)
          expect(scheduleBlock).toContain(
            'depends_on = [terraform_data.require_prod_image_digests]',
          )
        })
      }
    })
  }
})
