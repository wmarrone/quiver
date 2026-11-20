import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import {
  appendDocumentsGetObjectSelectors,
  checkSelectors,
  documentsGetObjectSelector,
  type AdvancedEventSelector,
  type EventSelectorDocument,
} from '../selectors'

const DOCS = 'docs-object/'
const PACK = 'pack-object/'

function management(): AdvancedEventSelector {
  return {
    Name: 'management',
    FieldSelectors: [{ Field: 'eventCategory', Equals: ['Management'] }],
  }
}

function packReadWrite(prefix: string): AdvancedEventSelector {
  return {
    Name: 'pack',
    FieldSelectors: [
      { Field: 'eventCategory', Equals: ['Data'] },
      { Field: 'resources.type', Equals: ['AWS::S3::Object'] },
      { Field: 'resources.ARN', StartsWith: [prefix] },
    ],
  }
}

function baseline(): EventSelectorDocument {
  return { AdvancedEventSelectors: [management(), packReadWrite(PACK)] }
}

describe('documents GetObject selector', () => {
  it('matches the committed template for the placeholder prefix', () => {
    const template = JSON.parse(
      readFileSync(
        join(dirname(fileURLToPath(import.meta.url)), '../../selectors/documents-get-object.json'),
        'utf8',
      ),
    )
    expect(template).toEqual(documentsGetObjectSelector('<documents-bucket-object-prefix>'))
    expect(JSON.stringify(template)).not.toMatch(/arn:|https?:|quiver-|\d{12}/)
  })

  it('appends only the named prefix and keeps the pack selector', () => {
    const result = appendDocumentsGetObjectSelectors(baseline(), [DOCS])
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.merged.AdvancedEventSelectors).toHaveLength(3)
    expect(result.merged.AdvancedEventSelectors?.[1]).toEqual(packReadWrite(PACK))
    expect(result.merged.AdvancedEventSelectors?.[2]).toEqual(documentsGetObjectSelector(DOCS))
    const again = appendDocumentsGetObjectSelectors(result.merged, [DOCS])
    expect(again.ok).toBe(true)
    if (!again.ok) return
    expect(again.merged.AdvancedEventSelectors).toHaveLength(3)
  })

  it('refuses a basic set, a mixed set, a missing management selector, and an empty prefix', () => {
    expect(
      appendDocumentsGetObjectSelectors(
        { EventSelectors: [{ IncludeManagementEvents: true, ReadWriteType: 'All' }] },
        [DOCS],
      ).ok,
    ).toBe(false)
    expect(
      appendDocumentsGetObjectSelectors(
        {
          EventSelectors: [{ IncludeManagementEvents: true }],
          AdvancedEventSelectors: [management()],
        },
        [DOCS],
      ),
    ).toEqual({ ok: false, failure: 'mixed-selector-forms' })
    expect(appendDocumentsGetObjectSelectors({ AdvancedEventSelectors: [] }, [DOCS])).toEqual({
      ok: false,
      failure: 'management-events-missing',
    })
    expect(appendDocumentsGetObjectSelectors(baseline(), [''])).toEqual({
      ok: false,
      failure: 'documents-prefixes-required',
    })
  })

  it('refuses to append when the documents prefix is already covered more widely', () => {
    const wide = appendDocumentsGetObjectSelectors(
      { AdvancedEventSelectors: [management(), packReadWrite(DOCS)] },
      [DOCS],
    )
    expect(wide).toEqual({ ok: false, failure: 'documents-selector-widened' })
  })
})

describe('selector check', () => {
  it('passes when the GetObject selector is present and the pack scope is unchanged', () => {
    const appended = appendDocumentsGetObjectSelectors(baseline(), [DOCS])
    expect(appended.ok).toBe(true)
    if (!appended.ok) return
    expect(
      checkSelectors({
        live: appended.merged,
        baseline: baseline(),
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: true })
  })

  it('fails when the GetObject selector is missing', () => {
    expect(
      checkSelectors({
        live: baseline(),
        baseline: baseline(),
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: false, failures: ['documents-get-object-missing'] })
  })

  it('fails when a documents selector is wider than GetObject', () => {
    const live: EventSelectorDocument = {
      AdvancedEventSelectors: [management(), packReadWrite(PACK), packReadWrite(DOCS)],
    }
    expect(
      checkSelectors({
        live,
        baseline: baseline(),
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }).ok,
    ).toBe(false)
    const result = checkSelectors({
      live,
      baseline: baseline(),
      documentsPrefixes: [DOCS],
      packPrefix: PACK,
    })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.failures).toContain('documents-get-object-missing')
    expect(result.failures).toContain('documents-selector-widened')
  })

  it('fails when the pack selector loses writes', () => {
    const live: EventSelectorDocument = {
      AdvancedEventSelectors: [
        management(),
        documentsGetObjectSelector(PACK),
        documentsGetObjectSelector(DOCS),
      ],
    }
    expect(
      checkSelectors({
        live,
        baseline: baseline(),
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({
      ok: false,
      failures: ['pack-selector-narrowed', 'baseline-selector-missing'],
    })
  })

  it('treats a basic read-and-write pack selector as the baseline to preserve', () => {
    const basicBaseline: EventSelectorDocument = {
      EventSelectors: [
        {
          IncludeManagementEvents: true,
          ReadWriteType: 'All',
          DataResources: [{ Type: 'AWS::S3::Object', Values: [PACK] }],
        },
      ],
    }
    const live: EventSelectorDocument = {
      AdvancedEventSelectors: [management(), packReadWrite(PACK), documentsGetObjectSelector(DOCS)],
    }
    expect(
      checkSelectors({
        live,
        baseline: basicBaseline,
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: true })
    const readOnly: EventSelectorDocument = {
      EventSelectors: [
        {
          ReadWriteType: 'ReadOnly',
          DataResources: [{ Type: 'AWS::S3::Object', Values: [PACK] }],
        },
      ],
    }
    const narrowed = checkSelectors({
      live: readOnly,
      baseline: basicBaseline,
      documentsPrefixes: [DOCS],
      packPrefix: PACK,
    })
    expect(narrowed.ok).toBe(false)
    if (narrowed.ok) return
    expect(narrowed.failures).toContain('pack-selector-narrowed')
  })

  it('fails when the baseline has no pack selector to compare', () => {
    const live: EventSelectorDocument = {
      AdvancedEventSelectors: [management(), documentsGetObjectSelector(DOCS)],
    }
    expect(
      checkSelectors({
        live,
        baseline: { AdvancedEventSelectors: [management()] },
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: false, failures: ['pack-baseline-missing'] })
  })

  it('does not treat a sub-prefix as covering the whole pack bucket', () => {
    const live: EventSelectorDocument = {
      AdvancedEventSelectors: [
        management(),
        packReadWrite(`${PACK}leaf/`),
        documentsGetObjectSelector(DOCS),
      ],
    }
    expect(
      checkSelectors({
        live,
        baseline: baseline(),
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({
      ok: false,
      failures: ['pack-selector-narrowed', 'baseline-selector-missing'],
    })
  })

  it('fails when a non-pack advanced selector from the baseline is dropped or changed', () => {
    const other: AdvancedEventSelector = {
      Name: 'other',
      FieldSelectors: [
        { Field: 'eventCategory', Equals: ['Data'] },
        { Field: 'resources.type', Equals: ['AWS::Lambda::Function'] },
      ],
    }
    const saved = {
      AdvancedEventSelectors: [...(baseline().AdvancedEventSelectors ?? []), other],
    }
    const appended = appendDocumentsGetObjectSelectors(saved, [DOCS])
    expect(appended.ok).toBe(true)
    if (!appended.ok) return
    const dropped: EventSelectorDocument = {
      AdvancedEventSelectors: (appended.merged.AdvancedEventSelectors ?? []).filter(
        (selector) => selector.Name !== 'other',
      ),
    }
    expect(
      checkSelectors({
        live: dropped,
        baseline: saved,
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: false, failures: ['baseline-selector-missing'] })

    const changed: EventSelectorDocument = {
      AdvancedEventSelectors: (appended.merged.AdvancedEventSelectors ?? []).map((selector) =>
        selector.Name === 'other'
          ? { ...selector, FieldSelectors: [{ Field: 'eventCategory', Equals: ['Management'] }] }
          : selector,
      ),
    }
    const changedResult = checkSelectors({
      live: changed,
      baseline: saved,
      documentsPrefixes: [DOCS],
      packPrefix: PACK,
    })
    expect(changedResult.ok).toBe(false)
    if (changedResult.ok) return
    expect(changedResult.failures).toContain('baseline-selector-missing')
  })

  it('requires management events when a basic baseline had them, without demanding the basic form', () => {
    const basicBaseline: EventSelectorDocument = {
      EventSelectors: [
        {
          IncludeManagementEvents: true,
          ReadWriteType: 'All',
          DataResources: [{ Type: 'AWS::S3::Object', Values: [PACK] }],
        },
      ],
    }
    const withoutManagement: EventSelectorDocument = {
      AdvancedEventSelectors: [packReadWrite(PACK), documentsGetObjectSelector(DOCS)],
    }
    expect(
      checkSelectors({
        live: withoutManagement,
        baseline: basicBaseline,
        documentsPrefixes: [DOCS],
        packPrefix: PACK,
      }),
    ).toEqual({ ok: false, failures: ['baseline-selector-missing'] })
  })
})

describe('management-event trail script', () => {
  it('does not take on the documents or pack selector check', () => {
    const script = readFileSync(
      join(dirname(fileURLToPath(import.meta.url)), '../../../sanitize/scripts/org-trail-check.sh'),
      'utf8',
    )
    expect(script).not.toContain('GetObject')
    expect(script).not.toContain('documents-bucket')
    expect(script).not.toContain('PutEventSelectors')
  })
})
