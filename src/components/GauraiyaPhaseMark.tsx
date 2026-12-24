import React from 'react';
import type { CyclePhase } from '../types/cycle';
import { MascotCompanion } from './MascotCompanion';
import menstrual from '../assets/gauraiya/menstrual.svg?inline';
import follicular from '../assets/gauraiya/follicular.svg?inline';
import ovulation from '../assets/gauraiya/ovulation.svg?inline';
import luteal from '../assets/gauraiya/luteal.svg?inline';

// Inline vectors remain available offline, including a phase not yet viewed.
const PHASE_MARKS = { menstrual, follicular, fertile: follicular, ovulation, luteal } as const;
export const GauraiyaPhaseMark: React.FC<{ phase: CyclePhase | null }> = ({ phase }) => {
  const mark = phase && phase !== 'pregnancy' ? PHASE_MARKS[phase] : null;
  return <div className="gauraiya-phase-mark" aria-hidden="true" data-phase-mark={mark ? phase : 'neutral'}>
    {mark ? <img src={mark} alt="" width={110} height={110} /> : <MascotCompanion phase={null} size={110} />}
  </div>;
};
