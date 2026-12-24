import React from 'react';
import { Check, Sparkles } from 'lucide-react';
import { LATEST_RELEASE } from '../lib/whatsNew';

export const WhatsNewCard: React.FC<{ onDismiss: () => void }> = ({ onDismiss }) => (
  <section className="whats-new-card" aria-labelledby="whats-new-title">
    <div className="whats-new-heading">
      <span className="whats-new-icon"><Sparkles size={18} aria-hidden="true" /></span>
      <h2 id="whats-new-title">{LATEST_RELEASE.title}</h2>
    </div>
    <ul>
      {LATEST_RELEASE.items.map((item) => (
        <li key={item}><Check size={15} aria-hidden="true" /><span>{item}</span></li>
      ))}
    </ul>
    <button type="button" className="btn-primary" onClick={onDismiss}>Got it</button>
  </section>
);
