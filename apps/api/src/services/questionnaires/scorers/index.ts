import { registerScorerModule } from '../scoring.js'
import { clinicPersonaScorer } from './clinicPersonaScorer.js'

registerScorerModule('clinic_persona', '1', clinicPersonaScorer)
