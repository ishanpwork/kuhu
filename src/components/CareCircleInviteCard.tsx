import React, { useEffect, useState } from 'react';
import { Check, Copy, ExternalLink, Lock, Share2, Smartphone } from 'lucide-react';
import { buildCareShareUrl } from '../lib/careCircle';
import { getGeminiProxyUrl } from '../lib/geminiAi';
import { CARE_ROLE_LABELS, type CareCircleConfig, type CyclePrediction, type DailyLog, type UserSettings } from '../types/cycle';
import { QrCodeSvg } from './QrCodeSvg';

interface CareCircleInviteCardProps {
  careCircle: CareCircleConfig;
  prediction: CyclePrediction;
  logs: DailyLog[];
  settings: UserSettings;
  onStatusToast?: (msg: string) => void;
  onPreviewCarerUrl?: (url: string) => void;
}

export const CareCircleInviteCard: React.FC<CareCircleInviteCardProps> = ({
  careCircle,
  prediction,
  logs,
  settings,
  onStatusToast,
  onPreviewCarerUrl,
}) => {
  const [shareUrl, setShareUrl] = useState<string>('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    const baseHref =
      typeof window !== 'undefined'
        ? `${window.location.origin}${window.location.pathname}`
        : 'https://ishanpwork.github.io/kuhu/';

    void buildCareShareUrl(baseHref, careCircle, prediction, logs, settings).then((url) => {
      if (active) setShareUrl(url);
    });

    return () => {
      active = false;
    };
  }, [careCircle, prediction, logs, settings]);

  const handleCopy = async () => {
    if (!shareUrl) return;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      onStatusToast?.('Care Circle link copied.');
      window.setTimeout(() => setCopied(false), 2200);
    } catch {
      onStatusToast?.('Could not access clipboard — copy link manually.');
    }
  };

  const handleNativeShare = async () => {
    if (!shareUrl) return;
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: `${settings.displayName || 'Kuhu'} Care Circle`,
          text: `Open this private Care Circle link for ${settings.displayName || 'me'} and tap Add to Home Screen:`,
          url: shareUrl,
        });
        return;
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') return;
      }
    }
    await handleCopy();
  };

  const relayConfigured = Boolean(getGeminiProxyUrl());

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
          padding: '14px 12px',
          borderRadius: 'var(--radius-md)',
          background: 'var(--bg-paper)',
          border: '1px solid var(--border-hairline)',
        }}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--ink-primary)' }}>
            {careCircle.carerName} · {CARE_ROLE_LABELS[careCircle.role]}
          </div>
          <div style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
            {careCircle.status === 'paused'
              ? 'Paused · Scan or update anytime'
              : relayConfigured
                ? 'Active · Auto-syncs without morning approvals'
                : 'Active · 1-person offline Care link ready'}
          </div>
        </div>

        {shareUrl ? (
          <QrCodeSvg
            value={shareUrl}
            size={184}
            label={`QR code for ${careCircle.carerName}'s Care Circle`}
          />
        ) : (
          <div
            style={{
              width: 184,
              height: 184,
              borderRadius: 14,
              background: 'var(--bg-muted)',
              display: 'grid',
              placeItems: 'center',
              fontSize: '0.8rem',
              color: 'var(--ink-secondary)',
            }}
          >
            Generating QR...
          </div>
        )}

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            fontSize: '0.78rem',
            color: 'var(--accent-fertile)',
            fontWeight: 600,
          }}
        >
          <Lock size={13} aria-hidden="true" />
          <span>Private notes, intimacy &amp; test results are never shared.</span>
        </div>
      </div>

      <div className="hero-actions" style={{ marginTop: 0 }}>
        <button type="button" className="btn-primary" onClick={() => void handleNativeShare()}>
          <Share2 size={15} />
          Share link
        </button>
        <button type="button" className="btn-secondary" onClick={() => void handleCopy()}>
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>

      {onPreviewCarerUrl && shareUrl && (
        <button
          type="button"
          className="btn-ghost"
          style={{ width: '100%' }}
          onClick={() => onPreviewCarerUrl(shareUrl)}
        >
          <ExternalLink size={15} />
          Open Carer Helper preview
        </button>
      )}

      <div className="bridge-guide-box" style={{ display: 'flex', alignItems: 'flex-start', gap: 8 }}>
        <Smartphone size={16} style={{ flexShrink: 0, marginTop: 2, color: 'var(--accent-menstrual)' }} aria-hidden="true" />
        <div style={{ fontSize: '0.8rem' }}>
          <strong>Pin to Home Screen (for {careCircle.carerName}):</strong> Open the link in Safari or
          Chrome → tap <strong>Share</strong> → <strong>Add to Home Screen</strong> for a 1-tap helper icon.
        </div>
      </div>
    </div>
  );
};
