import React, { useState } from 'react';
import { Pause, Play, Sparkles } from 'lucide-react';
import type { InsightTickerItem } from '../lib/copy';

interface RunningInsightTipProps {
  items: InsightTickerItem[];
  onOpenAi: () => void;
}

export const RunningInsightTip: React.FC<RunningInsightTipProps> = ({ items, onOpenAi }) => {
  const [paused, setPaused] = useState(false);

  if (items.length === 0) return null;

  return (
    <section className="insight-ticker-bar" aria-label="Running cycle insights and tips">
      <button
        type="button"
        className="insight-ticker-link"
        onClick={onOpenAi}
        aria-label="Open Kuhu AI insights"
      >
        <span className="insight-ticker-badge">
          <Sparkles size={12} aria-hidden="true" />
          Tip
        </span>

        <span className="insight-ticker-viewport">
          <span className={`insight-ticker-track ${paused ? 'paused' : 'running'}`}>
            <span className="insight-ticker-group">
              {items.map((item) => (
                <span key={item.id} className="insight-ticker-item">
                  <strong className="insight-ticker-tag">{item.tag}:</strong> {item.text}
                </span>
              ))}
            </span>
            <span className="insight-ticker-group" aria-hidden="true">
              {items.map((item) => (
                <span key={`${item.id}-dup`} className="insight-ticker-item">
                  <strong className="insight-ticker-tag">{item.tag}:</strong> {item.text}
                </span>
              ))}
            </span>
          </span>
        </span>
      </button>

      <button
        type="button"
        className="insight-ticker-pause"
        aria-label={paused ? 'Play running insights' : 'Pause running insights'}
        title={paused ? 'Play running insights' : 'Pause running insights'}
        onClick={() => setPaused((p) => !p)}
      >
        {paused ? <Play size={13} aria-hidden="true" /> : <Pause size={13} aria-hidden="true" />}
      </button>
    </section>
  );
};
