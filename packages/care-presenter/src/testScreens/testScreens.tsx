import type { CSSProperties } from 'react'
import type {
  PresentableScreen,
  PresentableScreenProps,
  ScreenInput,
  ScreenViewModel,
} from '../contract'
import { WALL_BODY_PX, WALL_MIN_BODY_PX } from '../wall/wallStyles'

/**
 * Built-in test screens (section 9.17, AC-71 to AC-74). They carry no real patient data: only a
 * harmless test-session label. They meet the full presentable-screen contract, so the whole
 * presenter capability can be built, demonstrated, and tested before any real Care screen exists.
 */

const headingStyle: CSSProperties = { fontSize: 48, fontWeight: 700, margin: '0 0 24px' }

type DataListener = (data: unknown) => void
const testLiveListeners = new Set<DataListener>()

/** Test-only: the host's subscription delivers this as the test-live screen's data (AC-09, C14). */
export function publishTestLiveData(data: unknown): void {
  for (const listener of testLiveListeners) listener(data)
}

const testLiveSource = {
  subscribe(_ctx: { patientSlug: string; visitSlug: string }, onData: DataListener): () => void {
    testLiveListeners.add(onData)
    return () => {
      testLiveListeners.delete(onData)
    }
  },
}

function TestLiveTools() {
  return (
    <button type="button" onClick={() => publishTestLiveData({ ready: true })}>
      Simulate the result arriving
    </button>
  )
}

function labelOf(vm: ScreenViewModel): string {
  return typeof vm.testSessionLabel === 'string' ? vm.testSessionLabel : 'Test Session'
}

function simpleScreen(letter: string, order: number): PresentableScreen {
  const title = `Test screen ${letter}`
  const buildViewModel = (input: ScreenInput): ScreenViewModel => ({
    readiness: 'ready',
    testSessionLabel: input.testSessionLabel,
  })
  return {
    key: `test-${letter.toLowerCase()}`,
    name: title,
    description: `A plain test screen ${letter} for checking show, next, and previous.`,
    previewViewModel: { readiness: 'ready', testSessionLabel: 'Test Session' },
    patientSafe: true,
    appliesTo: [],
    sortOrder: order,
    enabled: true,
    providerNotes: `Provider-only talking point for test screen ${letter}. Never shown on the wall.`,
    isTestScreen: true,
    readiness: () => 'ready',
    buildViewModel,
    Render: ({ viewModel }: PresentableScreenProps) => (
      <div>
        <h1 style={headingStyle}>{title}</h1>
        <p>This is test content with no real patient information.</p>
        <p>{labelOf(viewModel)}</p>
      </div>
    ),
    NotReady: ({ viewModel }: PresentableScreenProps) => (
      <div>
        <h1 style={headingStyle}>{title}</h1>
        <p>This information is not ready yet.</p>
        <p>{labelOf(viewModel)}</p>
      </div>
    ),
  }
}

/** Starts Not ready and becomes Ready while live, proving AC-09 and contract item C14. */
const liveUpdateScreen: PresentableScreen = {
  key: 'test-live',
  name: 'Test: results arriving',
  description: 'Starts as not ready, then updates in place when the test result arrives.',
  previewViewModel: { readiness: 'not_ready', testSessionLabel: 'Test Session' },
  patientSafe: true,
  appliesTo: [],
  sortOrder: 40,
  enabled: true,
  providerNotes: 'Use the test control in the presenter view to simulate the result arriving.',
  isTestScreen: true,
  readiness: (input) =>
    (input.data as { ready?: boolean } | undefined)?.ready === true ? 'ready' : 'not_ready',
  buildViewModel: (input) => ({
    readiness:
      (input.data as { ready?: boolean } | undefined)?.ready === true ? 'ready' : 'not_ready',
    testSessionLabel: input.testSessionLabel,
  }),
  Render: ({ viewModel }) => (
    <div>
      <h1 style={headingStyle}>Your test results</h1>
      <p>The test result has arrived.</p>
      <p>{labelOf(viewModel)}</p>
    </div>
  ),
  NotReady: ({ viewModel }) => (
    <div>
      <h1 style={headingStyle}>Your test results</h1>
      <p>Your results are not ready yet. We will update this screen when they arrive.</p>
      <p>{labelOf(viewModel)}</p>
    </div>
  ),
  dataSource: testLiveSource,
  ProviderTools: TestLiveTools,
}

/** Lets a team check a wall: 24 px text, contrast, and a caption sample (AC-66 to AC-68). */
const displayCheckScreen: PresentableScreen = {
  key: 'test-display-check',
  name: 'Display check',
  description: 'Checks text size, contrast, and captions on the wall screen.',
  previewViewModel: { readiness: 'ready', testSessionLabel: 'Test Session' },
  patientSafe: true,
  appliesTo: [],
  sortOrder: 50,
  enabled: true,
  providerNotes: 'Stand 8 to 10 feet from the wall screen. You should read every line easily.',
  isTestScreen: true,
  readiness: () => 'ready',
  buildViewModel: (input) => ({ readiness: 'ready', testSessionLabel: input.testSessionLabel }),
  Render: ({ viewModel }) => (
    <div>
      <h1 style={headingStyle}>Display check</h1>
      <p style={{ fontSize: WALL_MIN_BODY_PX }}>
        Body text sample at {WALL_MIN_BODY_PX} pixels. Read this from 8 to 10 feet away.
      </p>
      <p style={{ fontSize: WALL_BODY_PX }}>Larger text sample at {WALL_BODY_PX} pixels.</p>
      <p
        style={{
          fontSize: WALL_MIN_BODY_PX,
          background: '#ffffff',
          color: '#0b2545',
          padding: 12,
          display: 'inline-block',
        }}
      >
        Contrast sample: dark text on a light background. Meaning never depends on color alone.
      </p>
      <p
        style={{
          fontSize: WALL_MIN_BODY_PX,
          borderTop: '2px solid #ffffff',
          marginTop: 16,
          paddingTop: 8,
        }}
      >
        Caption sample: [A soft tone plays for two seconds]
      </p>
      <p style={{ fontSize: WALL_MIN_BODY_PX }}>{labelOf(viewModel)}</p>
    </div>
  ),
  NotReady: () => (
    <div>
      <h1 style={headingStyle}>Display check</h1>
      <p>This information is not ready yet.</p>
    </div>
  ),
}

export const TEST_SCREENS: readonly PresentableScreen[] = [
  simpleScreen('A', 10),
  simpleScreen('B', 20),
  simpleScreen('C', 30),
  liveUpdateScreen,
  displayCheckScreen,
]
