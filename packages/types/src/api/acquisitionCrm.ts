import type {
  AcquisitionDdPosture,
  AcquisitionDdStepStatus,
  AcquisitionDealStage,
  AcquisitionDealStatus,
  AcquisitionInitiationTag,
  AcquisitionNdaCoverage,
  AcquisitionRofrChildStatus,
  AcquisitionRofrDisposition,
  AcquisitionRofrTrigger,
  AcquisitionSellerChrome,
  AcquisitionTriState,
  AcquisitionYesNo,
} from '../acquisitionCrm.js'

export type AcquisitionRofrResponse = {
  slug: string
  holder: string
  trigger: AcquisitionRofrTrigger
  status: AcquisitionRofrChildStatus
  noticeOn: string | null
  exerciseWindowEndOn: string | null
  closeByOn: string | null
  blocking: boolean
  createdAt: string
  updatedAt: string
}

export type AcquisitionDdStepResponse = {
  slug: string
  title: string
  posture: AcquisitionDdPosture
  status: AcquisitionDdStepStatus
  createdAt: string
  updatedAt: string
}

export type AcquisitionDealBoardCard = {
  slug: string
  codename: string
  legalName: string
  dba: string | null
  ownerName: string | null
  locationCount: number
  states: string[]
  status: AcquisitionDealStatus
  stage: AcquisitionDealStage
  initiationTag: AcquisitionInitiationTag
  blockingRofrCount: number
  apexInvited: boolean
}

export type AcquisitionDealBoardResponse = {
  columns: Array<{
    stage: AcquisitionDealStage
    label: string
    cards: AcquisitionDealBoardCard[]
  }>
}

export type AcquisitionDealDetail = {
  slug: string
  codename: string
  legalName: string
  dba: string | null
  sourceChannel: string | null
  brokerName: string | null
  brokerCompany: string | null
  brokerEmail: string | null
  brokerUmbrellaNda: AcquisitionTriState
  sourcedBy: string | null
  sourcedOn: string | null
  ownerName: string | null
  locationCount: number
  states: string[]
  ownershipType: string | null
  initiationTag: AcquisitionInitiationTag
  primarySellerContactName: string | null
  primarySellerContactRole: string | null
  primarySellerContactEmail: string | null
  notes: string | null
  ndaCoverage: AcquisitionNdaCoverage
  ndaSigned: AcquisitionYesNo
  ndaSignedOn: string | null
  ndaRequesting: boolean
  loiSigned: AcquisitionYesNo
  loiSignedOn: string | null
  rofrDisposition: AcquisitionRofrDisposition
  stage: AcquisitionDealStage
  status: AcquisitionDealStatus
  passedDeadReason: string | null
  revisit: boolean
  apexInvited: boolean
  apexInviteUrl: string | null
  stageChangedAt: string | null
  stageChangedByUserSlug: string | null
  stageChangedByName: string | null
  rofrs: AcquisitionRofrResponse[]
  ddSteps: AcquisitionDdStepResponse[]
  createdAt: string
  updatedAt: string
}

export type AcquisitionInviteResponse = {
  invited: boolean
  inviteUrl: string | null
}

export type SellerAcquisitionDealResponse = {
  inviteSlug: string
  chrome: AcquisitionSellerChrome
  legalName: string
  dba: string | null
  primarySellerContactName: string | null
  primarySellerContactRole: string | null
  primarySellerContactEmail: string | null
  nameContactSubmitted: boolean
  nextSentence: string | null
}
