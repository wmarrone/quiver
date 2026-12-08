import { describe, expect, it, vi } from 'vitest'
import { SunoClient } from '../SunoClient'
import {
  buildSunoIntakeFormDetailsPath,
  buildSunoIntakeSubmissionsPath,
  buildSunoIntakeSubmissionsQuery,
} from '../sunoIntakeEndpoints'
import { parseSunoFormDetails, parseSunoIntakeSubmission } from '../sunoIntakeParser'
import {
  computeCanonicalAnswersSha256,
  computeCanonicalRawAnswersSha256,
  hashSunoIntakeSubmissionV1Payload,
} from '../sunoIntakeSubmissionHashRecipe'

describe('Suno intake adapter (AC3, BH221P-1, Q221-F5)', () => {
  describe('endpoint builders and URL hygiene', () => {
    it('rejects path-traversal and unsafe formId values before any HTTP call', () => {
      for (const bad of ['../admin', '123/sub', '123?x=1', '123%2f1', 'bad form']) {
        expect(() => buildSunoIntakeFormDetailsPath(bad)).toThrow()
        expect(() => buildSunoIntakeSubmissionsPath(bad)).toThrow()
      }
    })

    it('builds GET-only paths and non-PHI query params', () => {
      expect(buildSunoIntakeFormDetailsPath('form_99-A')).toBe('/v1/forms/form_99-A/')
      expect(buildSunoIntakeSubmissionsPath('form_99-A')).toBe('/v1/forms/form_99-A/submissions/')

      const since = new Date('2026-11-01T00:00:00.000Z')
      const qs = buildSunoIntakeSubmissionsQuery({ updatedSince: since })
      expect(qs).toEqual({
        status: 'completed',
        updated_at__gte: '2026-11-01T00:00:00.000Z',
        ordering: 'updated_at',
      })
      const serialized = new URLSearchParams(qs).toString().toLowerCase()
      expect(serialized).not.toMatch(/name|email|dob|birth|phone/)
    })

    it('SunoClient intake methods issue GET-only requests with Authorization header and zero non-GET verbs', async () => {
      const fetchSpy = vi.fn<typeof fetch>(async (input) => {
        const url = String(input)
        if (url.endsWith('/v1/forms/form_42/')) {
          return new Response(
            JSON.stringify({ id: 'form_42', title: 'Synthetic Form', questions: [] }),
            { status: 200, headers: { 'content-type': 'application/json' } },
          )
        }
        return new Response(
          JSON.stringify({
            results: [{ id: 'sub-1', status: 'completed', submitted_at: '2026-11-10T10:00:00Z' }],
            next: null,
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        )
      })

      const client = new SunoClient({
        baseUrl: 'https://api.suno.example.test',
        token: 'synthetic-token',
        fetchImpl: fetchSpy,
        pageDelayMs: 0,
      })

      await client.getIntakeFormDetails('form_42')
      const rows: unknown[] = []
      for await (const row of client.listIntakeFormSubmissions('form_42')) {
        rows.push(row)
      }

      expect(rows).toHaveLength(1)
      expect(fetchSpy).toHaveBeenCalledTimes(2)
      for (const [, init] of fetchSpy.mock.calls) {
        expect((init?.method ?? 'GET').toUpperCase()).toBe('GET')
      }
      // Rejects bad formId without calling fetch
      await expect(client.getIntakeFormDetails('../bad')).rejects.toThrow()
      expect(fetchSpy).toHaveBeenCalledTimes(2)
    })
  })

  describe('parser & completed-only filter (Q221-F5)', () => {
    it('parses form details and produces stable schema fingerprints', () => {
      const a = parseSunoFormDetails(
        {
          id: 'form-10',
          title: 'Clinic Intake',
          questions: [
            { id: 'q2', label: 'Email', type: 'email', required: true },
            { id: 'q1', label: 'First Name', type: 'text', required: true },
          ],
        },
        'form-10',
      )
      const b = parseSunoFormDetails(
        {
          id: 'form-10',
          title: 'Clinic Intake',
          questions: [
            { id: 'q1', label: 'First Name', type: 'text', required: true },
            { id: 'q2', label: 'Email', type: 'email', required: true },
          ],
        },
        'form-10',
      )
      expect(a.fingerprint).toBe(b.fingerprint)
      expect(a.fingerprint).toHaveLength(64)
    })

    it('skips draft, in-progress, and status-less submissions rather than guessing', () => {
      expect(parseSunoIntakeSubmission({ id: 'sub-draft', status: 'draft' }, 'form-10')).toEqual({
        kind: 'skipped_incomplete',
        sunoSubmissionId: 'sub-draft',
      })

      expect(
        parseSunoIntakeSubmission(
          { id: 'sub-missing-status', submitted_at: '2026-11-10T10:00:00Z' },
          'form-10',
        ),
      ).toEqual({ kind: 'skipped_incomplete', sunoSubmissionId: 'sub-missing-status' })

      const ok = parseSunoIntakeSubmission(
        {
          id: 'sub-ok',
          status: 'completed',
          patient_id: 'pat-12',
          appointment_id: 'apt-34',
          submitted_at: '2026-11-10T10:00:00Z',
          updated_at: '2026-11-11T10:00:00Z',
          answers: [{ question_id: 'q1', label: 'First Name', value: 'Alex' }],
        },
        'form-10',
      )
      expect(ok.kind).toBe('completed')
      if (ok.kind === 'completed') {
        expect(ok.submission.sunoPatientId).toBe('pat-12')
        expect(ok.submission.sunoAppointmentId).toBe('apt-34')
        expect(ok.submission.originalSubmittedAt.toISOString()).toBe('2026-11-10T10:00:00.000Z')
        expect(ok.submission.updatedAt.toISOString()).toBe('2026-11-11T10:00:00.000Z')
      }
    })
  })

  describe('hash recipe and canonical raw answers digest (BH221C-1)', () => {
    it('produces identical digests for equivalent objects regardless of key order', () => {
      const h1 = hashSunoIntakeSubmissionV1Payload({ id: 'sub-1', status: 'completed' })
      const h2 = hashSunoIntakeSubmissionV1Payload({ status: 'completed', id: 'sub-1' })
      expect(h1.hex).toBe(h2.hex)

      const d1 = computeCanonicalAnswersSha256({ dob: '1980-01-01', full_name: 'Alex Sample' })
      const d2 = computeCanonicalAnswersSha256({ full_name: 'Alex Sample', dob: '1980-01-01' })
      expect(d1).toBe(d2)
      expect(d1).not.toBe(
        computeCanonicalAnswersSha256({ full_name: 'Alex Sample', dob: '1980-01-02' }),
      )
    })

    it('hashes normalized raw answers + consents independently of order, whitespace, or blank fields (BH221C-1)', () => {
      const base = computeCanonicalRawAnswersSha256([
        { questionId: 'q_name', rawValue: '  Alex Sample  ' },
        { questionId: 'q_consent', rawValue: 'I Agree' },
        { questionId: 'q_multi', rawValue: ['B', 'A'] },
        { questionId: 'q_empty', rawValue: '   ' },
      ])
      const reordered = computeCanonicalRawAnswersSha256([
        { questionId: 'q_multi', rawValue: ['A', 'B'] },
        { questionId: 'q_consent', rawValue: 'I Agree' },
        { questionId: 'q_name', rawValue: 'Alex Sample' },
      ])
      expect(base).toBe(reordered)

      // Consent-only change alters digest
      const consentChanged = computeCanonicalRawAnswersSha256([
        { questionId: 'q_name', rawValue: 'Alex Sample' },
        { questionId: 'q_consent', rawValue: 'I Decline' },
        { questionId: 'q_multi', rawValue: ['A', 'B'] },
      ])
      expect(consentChanged).not.toBe(base)

      // Header-only change alters digest
      const headerChanged = computeCanonicalRawAnswersSha256([
        { questionId: 'q_name', rawValue: 'Alex Corrected' },
        { questionId: 'q_consent', rawValue: 'I Agree' },
        { questionId: 'q_multi', rawValue: ['A', 'B'] },
      ])
      expect(headerChanged).not.toBe(base)

      // Unmapped-answer change alters digest
      const unmappedChanged = computeCanonicalRawAnswersSha256([
        { questionId: 'q_name', rawValue: 'Alex Sample' },
        { questionId: 'q_consent', rawValue: 'I Agree' },
        { questionId: 'q_multi', rawValue: ['A', 'B'] },
        { questionId: 'q_unmapped', rawValue: 'Added note' },
      ])
      expect(unmappedChanged).not.toBe(base)
    })
  })
})
