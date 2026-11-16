import {
  FIXTURE_COMMIT,
  FIXTURE_DIGEST,
  FIXTURE_TAG,
  fixtureSteadyText,
} from './deployedReleaseFixture.js'
import { evaluatePin, type TaskPinView } from './pinCheck.js'
import { RUN_FAMILY } from './targets.js'
import type { TaskDocument, TaskTag } from './taskPin.js'

const IMAGE = `registry.example/quiver-sanitize@${FIXTURE_DIGEST}`

/** A pin, document, and tags that allow. Tests use this so they do not call AWS. */
export function passingPinParts(
  runId: string,
  taskArn: string,
): {
  readTaskDocument: () => Promise<TaskDocument>
  listTaskTags: () => Promise<TaskTag[]>
  resolvePin: (task: TaskPinView) => Promise<{ decision: ReturnType<typeof evaluatePin> }>
  imageCommit: () => string
} {
  const document: TaskDocument = {
    taskArn,
    family: RUN_FAMILY,
    revision: '12',
    image: IMAGE,
    imageId: `sha256:${'d'.repeat(64)}`,
  }
  return {
    readTaskDocument: async () => document,
    listTaskTags: async () => [
      { key: 'quiver:sanitize-run', value: 'true' },
      { key: 'quiver:run-id', value: runId },
    ],
    resolvePin: async (task) => ({
      decision: evaluatePin({
        describedRevision: '12',
        describedImage: IMAGE,
        parameterText: fixtureSteadyText(),
        imageTags: [`pinned-${FIXTURE_COMMIT}`, FIXTURE_TAG],
        imageLookup: 'found',
        task,
      }),
    }),
    imageCommit: () => FIXTURE_COMMIT,
  }
}
