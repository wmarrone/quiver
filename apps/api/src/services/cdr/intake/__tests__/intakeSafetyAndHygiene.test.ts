import { afterEach, describe, expect, it, vi } from 'vitest'
import { SunoClient, SunoError } from '../../../../cdr/adapters/suno/SunoClient'
import {
  buildSunoIntakeFormDetailsPath,
  buildSunoIntakeSubmissionsPath,
  buildSunoIntakeSubmissionsQuery,
} from '../../../../cdr/adapters/suno/sunoIntakeEndpoints'
import { parseSunoIntakeSubmission } from '../../../../cdr/adapters/suno/sunoIntakeParser'
import { detectIntakeDrift } from '../intakeDriftDetector'
import { projectIntakeSubmission, type IntakeProjectionMapping } from '../intakeSnapshotProjector'
import { ARROW_PATIENT_INTAKE_SLUG } from '@quiver/types'

describe('QVR-221 safety & PHI hygiene unit checks (AC3, BH221C-4)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('issues GET-only requests to Suno host, honors 429 Retry-After, and rejects unsafe formIds before fetch', async () => {
    let calls = 0
    const fetchSpy = vi.fn<typeof fetch>(async (input) => {
      calls++
      const url = String(input)
      expect(url).toMatch(/^https:\/\/api\.suno\.example\.test\/v1\/forms\/form_safe_1\//)
      expect(url).not.toMatch(/noah|jotform/i)
      if (calls === 1) {
        return new Response('rate limited', {
          status: 429,
          headers: { 'retry-after': '0' },
        })
      }
      return new Response(
        JSON.stringify({
          results: [{ id: 'sub_1', status: 'completed', submitted_at: '2026-11-10T10:00:00Z' }],
          next: null,
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      )
    })

    const client = new SunoClient({
      baseUrl: 'https://api.suno.example.test',
      token: 'synthetic-bearer-token',
      fetchImpl: fetchSpy,
      pageDelayMs: 0,
    })

    const collected: unknown[] = []
    for await (const row of client.listIntakeFormSubmissions('form_safe_1')) {
      collected.push(row)
    }

    expect(collected).toHaveLength(1)
    expect(fetchSpy).toHaveBeenCalledTimes(2)
    for (const [, init] of fetchSpy.mock.calls) {
      expect((init?.method ?? 'GET').toUpperCase()).toBe('GET')
    }

    // Strict formId rejection (path traversal, query injection, percent-encoding)
    for (const bad of ['../secret', 'a/b', 'a?b=c', 'a%2fb', '']) {
      expect(() => buildSunoIntakeFormDetailsPath(bad)).toThrow()
      expect(() => buildSunoIntakeSubmissionsPath(bad)).toThrow()
      await expect(client.getIntakeFormDetails(bad)).rejects.toThrow()
    }
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    // Non-PHI query params only
    const qs = buildSunoIntakeSubmissionsQuery({
      updatedSince: new Date('2026-11-01T00:00:00.000Z'),
    })
    expect(Object.keys(qs).sort()).toEqual(['ordering', 'status', 'updated_at__gte'])
  })

  it('never leaks PHI strings into console logs, drift summaries, or Suno error messages', async () => {
    const phiName = 'SyntheticPhiName9876'
    const phiEmail = 'synthetic-phi-9876@example.test'
    const phiNote = 'SyntheticClinicalComplaint9876'

    const logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

    const parsed = parseSunoIntakeSubmission(
      {
        id: 'sub_phi_1',
        form_id: 'form_safe_1',
        status: 'completed',
        submitted_at: '2026-11-10T10:00:00.000Z',
        updated_at: '2026-11-10T10:00:00.000Z',
        answers: [
          { question_id: 'q_name', label: 'Full Name', value: phiName },
          { question_id: 'q_email', label: 'Email', value: phiEmail },
          { question_id: 'q_unknown_note', label: 'Notes', value: phiNote },
        ],
      },
      'form_safe_1',
    )
    expect(parsed.kind).toBe('completed')
    if (parsed.kind !== 'completed') return

    const mapping: IntakeProjectionMapping = {
      definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
      definitionVersion: 1,
      sourceSchemaJson: {
        formId: 'form_safe_1',
        title: 'Synthetic Form',
        questions: [
          { questionId: 'q_name', label: 'Full Name', fieldType: 'text', required: true, options: [] },
          { questionId: 'q_email', label: 'Email', fieldType: 'email', required: false, options: [] },
        ],
      },
      headerRolesJson: {
        submittedNameQuestionIds: ['q_name'],
        submittedEmailQuestionId: 'q_email',
        ignoredPracticeQuestionIds: [],
      },
      conceptMappingsJson: [],
      consentMappingsJson: [],
      sectionVerificationJson: {
        '1': 'verified',
        '2': 'unverified',
        '3': 'unverified',
        '4': 'unverified',
      },
      dssi11MappingJson: null,
    }

    projectIntakeSubmission({ submission: parsed.submission, mapping })
    const drift = detectIntakeDrift({ mapping, submissions: [parsed.submission] })
    const driftSerialized = JSON.stringify(drift)
    for (const token of [phiName, phiEmail, phiNote]) {
      expect(driftSerialized).not.toContain(token)
    }

    // Suno error on 500 body containing PHI does not echo response body PHI into thrown message
    const badClient = new SunoClient({
      baseUrl: 'https://api.suno.example.test',
      token: 'synthetic-token',
      fetchImpl: async () => new Response(`error for ${phiName} ${phiEmail}`, { status: 500 }),
      maxRetries: 0,
      pageDelayMs: 0,
    })
    let thrownMessage = ''
    try {
      await badClient.getIntakeFormDetails('form_safe_1')
    } catch (e) {
      expect(e).toBeInstanceOf(SunoError)
      thrownMessage = (e as Error).message
    }
    expect(thrownMessage).not.toContain(phiName)
    expect(thrownMessage).not.toContain(phiEmail)

    const allLogs = [
      ...logSpy.mock.calls,
      ...warnSpy.mock.calls,
      ...errSpy.mock.calls,
    ]
      .flat()
      .map(String)
      .join('\n')
    for (const token of [phiName, phiEmail, phiNote]) {
      expect(allLogs).not.toContain(token)
    }
  })
})
