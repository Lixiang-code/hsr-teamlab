import type { Stage } from './stageTypes'
import { asStages } from './challengeAS'
import { peakStages } from './challengePeak'
import { kingStages } from './challengeKing'
import { pfStages } from './challengePF'
export const officialStages: Stage[] = [...pfStages, ...asStages, ...kingStages, ...peakStages]
