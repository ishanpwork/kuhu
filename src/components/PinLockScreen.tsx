import React, { useState } from 'react';
import { Delete } from 'lucide-react';
import { hashPin } from '../lib/storage';
import { MascotCompanion } from './MascotCompanion';

interface PinLockScreenProps {
  displayName: string;
  pinHash: string;
  pinSalt: string;
  onUnlock: () => void;
}

export const PinLockScreen: React.FC<PinLockScreenProps> = ({
  displayName,
  pinHash,
  pinSalt,
  onUnlock,
}) => {
  const [digits, setDigits] = useState('');
  const [error, setError] = useState(false);

  const pressDigit = async (d: string) => {
    if (digits.length >= 4) return;
    const next = digits + d;
    setDigits(next);
    setError(false);

    if (next.length === 4) {
      const { hash } = await hashPin(next, pinSalt);
      if (hash === pinHash) {
        onUnlock();
      } else {
        setError(true);
        setTimeout(() => setDigits(''), 300);
      }
    }
  };

  return (
    <div className="pin-screen">
      <div style={{ textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        <div style={{ marginBottom: 10 }}>
          <MascotCompanion phase={null} mood={error ? 'cozy' : 'sleepy'} size={76} />
        </div>
        <h1 className="brand-title" style={{ color: 'var(--ink-on-celestial)' }}>
          {displayName && displayName !== 'Friend' ? `${displayName}'s eyes only` : 'Private eyes only'}
        </h1>
        <p style={{ margin: '6px 0 0', fontSize: '0.88rem', color: 'var(--ink-on-celestial-soft)' }}>
          {error ? 'Not quite—try those 4 digits again' : 'Enter your 4-digit secret code'}
        </p>
      </div>

      <div className="pin-dots" aria-label="PIN progress">
        {[0, 1, 2, 3].map((i) => (
          <span key={i} className={`pin-dot ${i < digits.length ? 'filled' : ''}`} />
        ))}
      </div>

      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((n) => (
          <button key={n} type="button" className="pin-key" onClick={() => pressDigit(n)}>
            {n}
          </button>
        ))}
        <div />
        <button type="button" className="pin-key" onClick={() => pressDigit('0')}>
          0
        </button>
        <button
          type="button"
          className="pin-key"
          aria-label="Backspace"
          onClick={() => setDigits((prev) => prev.slice(0, -1))}
        >
          <Delete size={20} style={{ margin: '0 auto' }} />
        </button>
      </div>
    </div>
  );
};
