import { MINI_COG_WORD_LISTS } from '@quiver/types'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import type { StoredScore } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'

export function MiniCogResultsView({
  score,
  onRestart,
}: {
  score: StoredScore
  onRestart?: () => void
}) {
  const isPositive = score.band === 'Positive screen'

  return (
    <div className="mx-auto max-w-2xl px-6 py-16">
      <Card>
        <CardContent className="text-center">
          <h2 className="text-foreground mb-2 text-2xl font-bold">Mini-Cog Results</h2>
          <p className="text-muted-foreground mb-6">
            Total score:{' '}
            <span className="text-foreground text-3xl font-semibold">{score.value}</span>
            <span className="text-muted-foreground"> / 5</span>
          </p>
          <div
            className={
              isPositive
                ? 'mb-6 rounded-xl bg-amber-500/10 px-4 py-3 text-sm font-medium text-amber-900 dark:text-amber-100'
                : 'mb-6 rounded-xl bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-900 dark:text-emerald-100'
            }
          >
            {score.band ?? 'Unclassified'} —{' '}
            {isPositive
              ? 'Consider further cognitive evaluation.'
              : 'Screen negative at the ≤ 2 cutoff.'}
          </div>
          {onRestart != null && (
            <Button type="button" variant="outline" onClick={onRestart}>
              Administer again
            </Button>
          )}
        </CardContent>
      </Card>
    </div>
  )
}

export function WordListDisplay({ version }: { version: string | undefined }) {
  const words =
    version != null && version in MINI_COG_WORD_LISTS ? MINI_COG_WORD_LISTS[version] : null

  if (words == null) {
    return (
      <p className="text-muted-foreground text-sm italic">
        Select a word list version to continue.
      </p>
    )
  }

  return (
    <ul className="bg-muted list-inside list-disc space-y-1 rounded-lg p-4 text-base font-medium">
      {words.map((word) => (
        <li key={word}>{word}</li>
      ))}
    </ul>
  )
}

export function computeMiniCogPreviewTotal(answers: Record<string, unknown>): number {
  let total = 0
  for (const key of ['recall_word_1', 'recall_word_2', 'recall_word_3'] as const) {
    if (answers[key] === true) total += 1
  }
  if (answers.clock_draw === 'normal') total += 2
  return total
}
