import React from 'react';
import type { CyclePhase } from '../types/cycle';
import { MascotCompanion } from './MascotCompanion';

interface PhaseIllustrationProps {
  phase: CyclePhase | null;
  size?: number;
}

export const PhaseIllustration: React.FC<PhaseIllustrationProps> = ({ phase, size = 54 }) => (
  <MascotCompanion phase={phase} size={size} />
);
