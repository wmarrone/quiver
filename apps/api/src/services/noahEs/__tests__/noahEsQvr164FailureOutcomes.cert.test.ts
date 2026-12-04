import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { NOAH_ES_ACTIVITY_FAILURES, type NoahEsActivityFailure } from '@quiver/types'
import type { NoahEsEvent } from '../../../entities/NoahEsEvent'

const MODULE_LOCAL_HELPERS = new Set(['finishOwned', 'finishOwnedFailed', 'updateFinishedEvent'])
const MIN_EXPECTED_FAILED_CALLS = 17

type ScanResult = {
  failedCallCount: number
  violations: string[]
}

function collectNarrowedLiterals(expr: ts.Expression, identName: string): string[] | null {
  if (ts.isParenthesizedExpression(expr)) {
    return collectNarrowedLiterals(expr.expression, identName)
  }
  if (ts.isBinaryExpression(expr)) {
    if (expr.operatorToken.kind === ts.SyntaxKind.BarBarToken) {
      const left = collectNarrowedLiterals(expr.left, identName)
      const right = collectNarrowedLiterals(expr.right, identName)
      if (left != null && right != null) return [...left, ...right]
      return null
    }
    if (expr.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken) {
      if (
        ts.isIdentifier(expr.left) &&
        expr.left.text === identName &&
        ts.isStringLiteral(expr.right)
      ) {
        return [expr.right.text]
      }
      if (
        ts.isIdentifier(expr.right) &&
        expr.right.text === identName &&
        ts.isStringLiteral(expr.left)
      ) {
        return [expr.left.text]
      }
    }
  }
  return null
}

function findEnclosingNarrowedLiterals(node: ts.Node, identName: string): string[] | null {
  let current: ts.Node | undefined = node.parent
  while (current != null) {
    if (ts.isIfStatement(current)) {
      const narrowed = collectNarrowedLiterals(current.expression, identName)
      if (narrowed != null && narrowed.length > 0) return narrowed
    }
    current = current.parent
  }
  return null
}

export function scanDrainFailedCalls(
  sourceText: string,
  allowedFailures: ReadonlySet<string>,
): ScanResult {
  const sf = ts.createSourceFile('noahEsEventDrain.ts', sourceText, ts.ScriptTarget.Latest, true)
  const violations: string[] = []
  let failedCallCount = 0

  const checkOutcomeExpr = (
    outcomeExpr: ts.Expression | undefined,
    callNode: ts.CallExpression,
  ) => {
    if (outcomeExpr == null) {
      violations.push('missing outcome argument in failed call')
      return
    }
    if (ts.isStringLiteral(outcomeExpr)) {
      if (!allowedFailures.has(outcomeExpr.text)) {
        violations.push(`unlisted failed outcome '${outcomeExpr.text}'`)
      }
      return
    }
    if (ts.isIdentifier(outcomeExpr)) {
      const narrowed = findEnclosingNarrowedLiterals(callNode, outcomeExpr.text)
      if (narrowed == null || narrowed.length === 0) {
        violations.push(`unrecognized non-literal outcome '${outcomeExpr.text}'`)
        return
      }
      for (const lit of narrowed) {
        if (!allowedFailures.has(lit)) {
          violations.push(`unlisted narrowed failed outcome '${lit}'`)
        }
      }
      return
    }
    violations.push(`unrecognized non-literal outcome expression: ${outcomeExpr.getText(sf)}`)
  }

  const visit = (node: ts.Node) => {
    if (
      ts.isFunctionDeclaration(node) &&
      node.name != null &&
      MODULE_LOCAL_HELPERS.has(node.name.text)
    ) {
      const hasExport = node.modifiers?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword) ?? false
      if (hasExport) {
        violations.push(`helper '${node.name.text}' must remain module-local (not exported)`)
      }
    }
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const callee = node.expression.text
      if (callee === 'finishOwned') {
        const statusArg = node.arguments[3]
        if (statusArg == null || !ts.isStringLiteral(statusArg)) {
          violations.push(
            `non-literal status in finishOwned: ${statusArg?.getText(sf) ?? 'missing'}`,
          )
        } else if (statusArg.text === 'failed') {
          failedCallCount += 1
          violations.push(`finishOwned called with 'failed' (use finishOwnedFailed)`)
          checkOutcomeExpr(node.arguments[4], node)
        }
      } else if (callee === 'finishOwnedFailed') {
        failedCallCount += 1
        checkOutcomeExpr(node.arguments[3], node)
      }
    }
    ts.forEachChild(node, visit)
  }

  visit(sf)
  return { failedCallCount, violations }
}

describe('QVR-164 drain failed outcomes AST cert', () => {
  const allowedFailures = new Set<string>(
    NOAH_ES_ACTIVITY_FAILURES.filter((code) => code !== 'other'),
  )

  it('pins every failed drain call to NOAH_ES_ACTIVITY_FAILURES (excluding other), rejects non-literal status, and keeps helpers module-local', () => {
    const drainPath = resolve(__dirname, '..', 'noahEsEventDrain.ts')
    const sourceText = readFileSync(drainPath, 'utf8')
    const result = scanDrainFailedCalls(sourceText, allowedFailures)
    expect(result.violations).toEqual([])
    expect(result.failedCallCount).toBeGreaterThanOrEqual(MIN_EXPECTED_FAILED_CALLS)
  })

  it('self-test fixtures: flags unlisted literal, other, variable status, ternary status, unrecognized outcome, and exported helper', () => {
    const allowed = new Set(['patient_retired', 'tenant_mismatch'])

    const badLiteral = scanDrainFailedCalls(
      `finishOwnedFailed(ds, ev, owner, 'bogus_code', 'bogus_code', now)`,
      allowed,
    )
    expect(badLiteral.violations).toContainEqual(expect.stringContaining(`'bogus_code'`))

    const otherLiteral = scanDrainFailedCalls(
      `finishOwnedFailed(ds, ev, owner, 'other', 'other', now)`,
      allowed,
    )
    expect(otherLiteral.violations).toContainEqual(expect.stringContaining(`'other'`))

    const variableStatus = scanDrainFailedCalls(
      `const st = 'failed'; finishOwned(ds, ev, owner, st, 'patient_retired', null, now)`,
      allowed,
    )
    expect(variableStatus.violations).toContainEqual(expect.stringContaining('non-literal status'))

    const ternaryStatus = scanDrainFailedCalls(
      `finishOwned(ds, ev, owner, cond ? 'failed' : 'succeeded', 'patient_retired', null, now)`,
      allowed,
    )
    expect(ternaryStatus.violations).toContainEqual(expect.stringContaining('non-literal status'))

    const dynamicOutcome = scanDrainFailedCalls(
      `finishOwnedFailed(ds, ev, owner, someVar, null, now)`,
      allowed,
    )
    expect(dynamicOutcome.violations).toContainEqual(
      expect.stringContaining(`unrecognized non-literal outcome 'someVar'`),
    )

    const exportedHelper = scanDrainFailedCalls(
      `export async function finishOwnedFailed() {}`,
      allowed,
    )
    expect(exportedHelper.violations).toContainEqual(
      expect.stringContaining('must remain module-local'),
    )
  })

  it('compile-time type guard rejects unlisted strings and other for failed outcomes', () => {
    type KnownFailure = Exclude<NoahEsActivityFailure, 'other'>
    type NonFailedStatus = Exclude<NoahEsEvent['status'], 'failed'>

    const acceptFailure = (_code: KnownFailure) => undefined
    const acceptNonFailed = (_status: NonFailedStatus) => undefined

    acceptFailure('ambiguous')
    // @ts-expect-error unlisted failed outcome must fail typecheck
    acceptFailure('unlisted_future_code')
    // @ts-expect-error 'other' is fallback only and must fail typecheck
    acceptFailure('other')

    acceptNonFailed('succeeded')
    acceptNonFailed('ignored')
    // @ts-expect-error 'failed' must not be accepted by non-failed finishOwned status
    acceptNonFailed('failed')

    expect(true).toBe(true)
  })
})
