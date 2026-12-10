import type { ComponentType } from 'react'
import {
  CARE_VISIT_STEP_TO_SECTION,
  type CareVisitWorkspaceResponse,
  type CareVisitWorkspaceSectionKey,
  type CareVisitWorkspaceStepKey,
} from '@quiver/types'
import { IntakeStepPanel } from './IntakeStepPanel'
import { ResultsStepPanel } from './ResultsStepPanel'

export interface WorkspaceStepPanelProps {
  patientSlug: string
  visitSlug: string
  workspace: CareVisitWorkspaceResponse
  sectionKey: CareVisitWorkspaceSectionKey
  onSaveSection: (payload: unknown) => Promise<void>
  saving: boolean
}

export interface WorkspaceStepDefinition {
  key: CareVisitWorkspaceStepKey
  sectionKey: CareVisitWorkspaceSectionKey
  label: string
  /** Registered by downstream Wave 1 cards. `undefined` renders the QVR-268 placeholder copy. */
  Panel?: ComponentType<WorkspaceStepPanelProps>
}

export const WORKSPACE_STEP_PLACEHOLDER_COPY =
  'Coming soon in Arrow Care. Do this step the usual way in Suno or Noah today.'

export const WORKSPACE_STEP_REGISTRY: readonly WorkspaceStepDefinition[] = [
  {
    key: 'intake',
    sectionKey: CARE_VISIT_STEP_TO_SECTION.intake,
    label: 'Intake',
    Panel: IntakeStepPanel,
  },
  { key: 'ear-check', sectionKey: CARE_VISIT_STEP_TO_SECTION['ear-check'], label: 'Ear Check' },
  {
    key: 'results',
    sectionKey: CARE_VISIT_STEP_TO_SECTION.results,
    label: 'Results & Outcome',
    Panel: ResultsStepPanel,
  },
  {
    key: 'selection',
    sectionKey: CARE_VISIT_STEP_TO_SECTION.selection,
    label: 'Style Selection',
  },
  {
    key: 'coverage',
    sectionKey: CARE_VISIT_STEP_TO_SECTION.coverage,
    label: 'Coverage Presentation',
  },
  { key: 'goals', sectionKey: CARE_VISIT_STEP_TO_SECTION.goals, label: 'Baseline Goals' },
  {
    key: 'fit-rem',
    sectionKey: CARE_VISIT_STEP_TO_SECTION['fit-rem'],
    label: 'Fit & Verification',
  },
]

export const WORKSPACE_STEP_BY_KEY: ReadonlyMap<
  CareVisitWorkspaceStepKey,
  WorkspaceStepDefinition
> = new Map(WORKSPACE_STEP_REGISTRY.map((s) => [s.key, s]))
