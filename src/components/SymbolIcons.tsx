import React from 'react';
import {
  Baby,
  BatteryLow,
  Circle,
  CloudRain,
  Coffee,
  Droplet,
  Droplets,
  Flame,
  Heart,
  Moon,
  Sparkles,
  Sun,
  Thermometer,
  Waves,
  Zap,
} from 'lucide-react';
import type { CyclePhase, FlowIntensity } from '../types/cycle';

export const PhaseIcon: React.FC<{ phase: CyclePhase | null; size?: number }> = ({
  phase,
  size = 14,
}) => {
  if (phase === 'menstrual') return <Droplets size={size} aria-hidden="true" />;
  if (phase === 'fertile' || phase === 'ovulation') return <Sparkles size={size} aria-hidden="true" />;
  if (phase === 'luteal') return <Moon size={size} aria-hidden="true" />;
  if (phase === 'pregnancy') return <Baby size={size} aria-hidden="true" />;
  return <Sun size={size} aria-hidden="true" />;
};

export const SymptomIcon: React.FC<{ symptom: string; size?: number }> = ({
  symptom,
  size = 14,
}) => {
  switch (symptom) {
    case 'Cramps':
      return <Zap size={size} aria-hidden="true" />;
    case 'Bloating':
      return <Waves size={size} aria-hidden="true" />;
    case 'Headache':
      return <CloudRain size={size} aria-hidden="true" />;
    case 'Fatigue':
      return <BatteryLow size={size} aria-hidden="true" />;
    case 'Cravings':
      return <Coffee size={size} aria-hidden="true" />;
    case 'Tender breasts':
      return <Heart size={size} aria-hidden="true" />;
    case 'Hot flashes':
      return <Flame size={size} aria-hidden="true" />;
    case 'Night sweats':
      return <Thermometer size={size} aria-hidden="true" />;
    default:
      return <Sparkles size={size} aria-hidden="true" />;
  }
};

export const FlowGlyph: React.FC<{ flow: FlowIntensity; size?: number }> = ({
  flow,
  size = 13,
}) => {
  if (flow === 'none') return <Circle size={size - 2} aria-hidden="true" />;
  if (flow === 'spotting') return <Sparkles size={size} aria-hidden="true" />;
  if (flow === 'light') return <Droplet size={size} aria-hidden="true" />;
  if (flow === 'medium') {
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 1 }} aria-hidden="true">
        <Droplet size={size - 1} />
        <Droplet size={size - 1} />
      </span>
    );
  }
  return <Droplets size={size + 1} aria-hidden="true" />;
};
