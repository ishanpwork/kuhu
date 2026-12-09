import React from 'react';
import type { CyclePhase } from '../types/cycle';

interface MascotCompanionProps {
  phase: CyclePhase | null;
  size?: number;
  mood?: 'happy' | 'cozy' | 'calm' | 'sleepy';
}

/**
 * Gauraiya — Perched Indian House Sparrow companion,
 * matching the Editorial Gauraiya Home Screen app icon.
 */
export const MascotCompanion: React.FC<MascotCompanionProps> = ({
  phase,
  size = 56,
  mood,
}) => {
  const effectiveMood =
    mood ??
    (phase === 'menstrual'
      ? 'cozy'
      : phase === 'fertile' || phase === 'ovulation'
        ? 'happy'
        : phase === 'luteal'
          ? 'sleepy'
          : 'calm');

  const aura =
    phase === 'fertile' || phase === 'ovulation'
      ? '#D7EFEA'
      : phase === 'menstrual'
        ? '#FBE2E8'
        : phase === 'pregnancy'
          ? '#FCEBCF'
          : '#F4E3E9';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 96 96"
      fill="none"
      aria-hidden="true"
      className="mascot-svg"
    >
      <defs>
        <linearGradient id="inAppSparrowCream" x1="48" y1="22" x2="54" y2="70" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFDF9" />
          <stop offset="100%" stopColor="#F2DDD2" />
        </linearGradient>
        <linearGradient id="inAppSparrowWing" x1="28" y1="40" x2="52" y2="62" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#BE6D4B" />
          <stop offset="100%" stopColor="#763520" />
        </linearGradient>
      </defs>

      {/* Ambient phase backdrop circle */}
      <circle cx="48" cy="48" r="41" fill={aura} opacity="0.72" />

      {/* Blossom twig */}
      <path
        d="M20 71 Q48 77 77 62"
        stroke="#C9879A"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <circle cx="74" cy="59" r="3" fill="#E6AA44" />
      <path
        d="M66 67 C66 63.5 70.5 62.5 72.5 65 C70.5 67.5 67.5 68 66 67 Z"
        fill="#2E7A68"
      />

      {/* Perky upward-angled tapered tail */}
      <path d="M29 53 L12 36 L17 44 L27 58 Z" fill="#632B1A" />
      <path d="M27 55 L14 43 L17 49 L26 59 Z" fill="#8A432B" />

      {/* Sleek S-curve songbird body & slim head */}
      <path
        d="M46 28 C50 21 61 20 65 27 C67.5 31 66.5 36 64 39.5 C65 46.5 61.5 58 52.5 63.5 C43.5 68.5 30 65 25.5 57 C23 52 29 45 38 41 C42 37.5 44 32.5 46 28 Z"
        fill="url(#inAppSparrowCream)"
        stroke="#7C2645"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />

      {/* Chestnut crown */}
      <path
        d="M45 29 C49 21 61 20 65 27 C63.5 30 58 29 53 31.2 C48.5 33.2 43.5 37 40 40 C42 36.2 43.5 32.5 45 29 Z"
        fill="#8E432B"
      />

      {/* Tapered folded wing */}
      <path
        d="M30 53 C34 44 45 40 53 42.5 C56.5 49 51.5 57.5 41.5 59.2 C35 60 28 57.5 24 55 Z"
        fill="url(#inAppSparrowWing)"
      />
      <path d="M38 46.5 Q45.5 45.8 50.5 48.2" stroke="#F8E7DA" strokeWidth="1.6" strokeLinecap="round" />

      {/* Dark sparrow bib + rosy cheek */}
      <path d="M55.5 36 C59 37 61.5 42 59.8 47 C57.2 47 54.8 42.8 55.5 36 Z" fill="#3B211B" opacity="0.88" />
      <ellipse cx="52.5" cy="34.5" rx="2.8" ry="1.8" fill="#EE8CA6" opacity="0.72" />

      {/* Phase-reactive eye */}
      {effectiveMood === 'happy' && (
        <g>
          <circle cx="57.5" cy="30.5" r="2.2" fill="#231217" />
          <circle cx="58.2" cy="29.8" r="0.75" fill="#FFFFFF" />
        </g>
      )}
      {effectiveMood === 'cozy' && (
        <path
          d="M55.5 30.8 Q57.5 32.8 59.6 30.8"
          stroke="#231217"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
      {effectiveMood === 'sleepy' && (
        <path
          d="M55.6 30.8 L59.5 30.8"
          stroke="#231217"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}
      {effectiveMood === 'calm' && (
        <path
          d="M55.6 31.2 Q57.5 29.3 59.6 31.2"
          stroke="#231217"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      )}

      {/* Conical saffron beak */}
      <path d="M65.2 29 L73 31.2 L65.2 33.8 Z" fill="#F2AF46" stroke="#7C2645" strokeWidth="0.9" strokeLinejoin="round" />

      {/* Slender feet */}
      <path d="M43 64 L41.8 70.5 M50 63.5 L51 70" stroke="#D99463" strokeWidth="1.8" strokeLinecap="round" />

      {/* Tiny warm sparkle */}
      <path d="M72 16 L73.2 19.2 L76.4 20.4 L73.2 21.6 L72 24.8 L70.8 21.6 L67.6 20.4 L70.8 19.2 Z" fill="#E6AA44" />
    </svg>
  );
};
