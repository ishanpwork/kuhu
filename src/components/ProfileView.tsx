import React, { useRef, useState } from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
  HeartHandshake,
  Lock,
  Palette,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  Sliders,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  Watch,
} from 'lucide-react';
import { buildScriptableWidgetCode, buildShortcutPushUrl } from '../lib/appleHealthBridge';
import {
  buildCareSnapshot,
  createCareCircleConfig,
  pushCareSnapshotToRelay,
  revokeCareCircleOnRelay,
} from '../lib/careCircle';
import { parseCycleExportFiles } from '../lib/cycleImport';
import { getGeminiProxyUrl, isGeminiAvailable, resolveGeminiModel } from '../lib/geminiAi';
import {
  clearAiChatMemory,
  createEmptyLog,
  exportSafeBackupToDevice,
  hashPin,
} from '../lib/storage';
import { formatShortDate, todayKey } from '../lib/dates';
import { CareCircleInviteCard } from './CareCircleInviteCard';
import { CycleRangePicker } from './CycleRangePicker';
import {
  CARE_ROLE_LABELS,
  GEMINI_MODEL_OPTIONS,
  GOAL_LABELS,
  type AppBackup,
  type BrandMode,
  type CareRole,
  type CopyTone,
  type CyclePrediction,
  type DailyLog,
  type ThemeId,
  type UserGoal,
  type UserSettings,
} from '../types/cycle';

interface ProfileViewProps {
  settings: UserSettings;
  logs: DailyLog[];
  prediction: CyclePrediction;
  todayLog?: DailyLog;
  isPersistent: boolean;
  onUpdateSettings: (next: UserSettings) => void;
  onImportBackup: (backup: AppBackup) => Promise<void>;
  onLoadDemoData: () => void;
  onClearAll: () => void;
  onReplayOnboarding: () => void;
  onPreviewCarerUrl?: (url: string) => void;
}

type SectionKey = 'care' | 'style' | 'ai' | 'bridge' | 'data' | 'cycle' | 'body' | 'pin';

const THEME_OPTIONS: Array<{ id: ThemeId; label: string; swatches: [string, string, string] }> = [
  { id: 'rose_cream', label: 'Editorial Blush Luxe', swatches: ['#FDF8F8', '#7C2645', '#246858'] },
  { id: 'celestial', label: 'Lavender & Celestial', swatches: ['#281E3D', '#B53356', '#D4A24C'] },
  { id: 'peach_butter', label: 'Sunny Peach & Butter', swatches: ['#FFF9F0', '#BD3737', '#E6AE39'] },
  { id: 'minimal_chic', label: 'Minimalist Chic', swatches: ['#221D1C', '#B13B50', '#FAF8F6'] },
];

const TONE_OPTIONS: Array<{ id: CopyTone; label: string }> = [
  { id: 'warm_cheeky', label: 'Warm & cheeky' },
  { id: 'sweet_cozy', label: 'Sweet & cozy' },
  { id: 'sassy_funny', label: 'Sassy & funny' },
];

const BRAND_OPTIONS: Array<{ id: BrandMode; label: string }> = [
  { id: 'classic', label: 'Kuhu' },
  { id: 'personal', label: 'Personal (<Name>’s Kuhu)' },
  { id: 'discreet', label: 'Bloom (discreet)' },
];

export const ProfileView: React.FC<ProfileViewProps> = ({
  settings,
  logs,
  prediction,
  todayLog,
  isPersistent,
  onUpdateSettings,
  onImportBackup,
  onLoadDemoData,
  onClearAll,
  onReplayOnboarding,
  onPreviewCarerUrl,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pinDraft, setPinDraft] = useState('');
  const [aiKeyDraft, setAiKeyDraft] = useState(settings.geminiApiKey ?? '');
  const [aiProxyDraft, setAiProxyDraft] = useState(settings.aiProxyUrl ?? '');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [openSection, setOpenSection] = useState<SectionKey | null>(null);
  const [showBridgeGuide, setShowBridgeGuide] = useState(false);
  const [replacingCare, setReplacingCare] = useState(false);
  const [careNameDraft, setCareNameDraft] = useState('');
  const [careRoleDraft, setCareRoleDraft] = useState<CareRole>(settings.careCircle?.role ?? 'partner');
  const [careBusy, setCareBusy] = useState(false);

  const toggleSection = (key: SectionKey) => {
    setOpenSection((prev) => (prev === key ? null : key));
  };

  const handleExportJson = async () => {
    try {
      const method = await exportSafeBackupToDevice(settings, logs);
      onUpdateSettings({
        ...settings,
        lastBackupAt: new Date().toISOString(),
        backupSnoozedUntil: undefined,
      });
      setStatusMsg(
        method === 'shared'
          ? 'Backup saved via iPhone Share / iCloud.'
          : 'Backup JSON downloaded.'
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      setStatusMsg('Could not export backup.');
    }
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files ?? []);
    if (fileList.length === 0) return;
    try {
      const payloads = await Promise.all(
        fileList.map(async (f) => ({ name: f.name, text: await f.text() }))
      );
      const result = parseCycleExportFiles(payloads, settings);
      await onImportBackup(result.backup);
      const sourceLabel =
        result.sourceKind === 'cycle_json'
          ? 'Flo / Cycle JSON export'
          : result.sourceKind === 'flo_text'
            ? 'Flo text summary'
            : result.sourceKind === 'csv'
              ? 'CSV export'
              : result.sourceKind === 'apple_health_xml'
                ? 'Apple Health export.xml'
                : 'Kuhu backup';
      setStatusMsg(`Imported ${result.importedDays} days from ${sourceLabel}.`);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not read those files.');
    } finally {
      e.target.value = '';
    }
  };

  const handleCopyScriptableWidget = async () => {
    const script = buildScriptableWidgetCode(prediction, settings);
    try {
      await navigator.clipboard.writeText(script);
      setStatusMsg('Copied Scriptable iPhone Widget code — paste into Scriptable app.');
    } catch {
      setStatusMsg('Could not access clipboard — check browser permission.');
    }
  };

  const handlePushShortcutToHealth = () => {
    const log = todayLog ?? createEmptyLog(todayKey());
    const shortcutUrl = buildShortcutPushUrl(log);
    window.location.href = shortcutUrl;
    setStatusMsg('Opening Apple Shortcuts to sync today into Apple Health.');
  };

  const handleSetPin = async () => {
    if (!/^\d{4}$/.test(pinDraft)) {
      setStatusMsg('Pick any 4 digits for your secret PIN.');
      return;
    }
    const { hash, salt } = await hashPin(pinDraft);
    onUpdateSettings({ ...settings, pinHash: hash, pinSalt: salt });
    setPinDraft('');
    setStatusMsg('PIN lock enabled.');
  };

  const handleRemovePin = () => {
    const next = { ...settings };
    delete next.pinHash;
    delete next.pinSalt;
    onUpdateSettings(next);
    setStatusMsg('PIN lock turned off.');
  };

  const activeThemeLabel =
    THEME_OPTIONS.find((t) => t.id === settings.theme)?.label ?? 'Editorial Blush Luxe';
  const activeToneLabel = TONE_OPTIONS.find((t) => t.id === settings.copyTone)?.label ?? 'Warm';
  const relayUrl = getGeminiProxyUrl();

  const handleSaveCareSlot = async () => {
    if (careBusy) return;
    setCareBusy(true);
    try {
      if (settings.careCircle?.circleId && relayUrl) {
        void revokeCareCircleOnRelay(relayUrl, settings.careCircle.circleId);
      }
      const nextCircle = await createCareCircleConfig(careNameDraft, careRoleDraft);
      const nextSettings: UserSettings = {
        ...settings,
        careCircle: nextCircle,
        careCirclePromptCompleted: true,
        careCircleGapSnoozedUntil: undefined,
      };
      onUpdateSettings(nextSettings);
      if (relayUrl) {
        const snap = buildCareSnapshot(prediction, logs, nextSettings);
        void pushCareSnapshotToRelay(relayUrl, nextCircle, snap);
      }
      setCareNameDraft('');
      setReplacingCare(false);
      setStatusMsg(`Care Circle active for ${nextCircle.carerName} (old links revoked).`);
    } finally {
      setCareBusy(false);
    }
  };

  const handleToggleCarePause = () => {
    if (!settings.careCircle) return;
    const nextStatus = settings.careCircle.status === 'paused' ? 'active' : 'paused';
    const nowIso = new Date().toISOString();
    const updatedCircle = {
      ...settings.careCircle,
      status: nextStatus as 'active' | 'paused',
      updatedAt: nowIso,
      lastCheckInAt: nowIso,
    };
    const nextSettings: UserSettings = { ...settings, careCircle: updatedCircle };
    onUpdateSettings(nextSettings);
    if (relayUrl) {
      const snap = buildCareSnapshot(prediction, logs, nextSettings);
      void pushCareSnapshotToRelay(relayUrl, updatedCircle, snap);
    }
    setStatusMsg(
      nextStatus === 'paused'
        ? `Care Circle paused for ${updatedCircle.carerName}.`
        : `Care Circle resumed for ${updatedCircle.carerName}.`
    );
  };

  const handleRemoveCareSlot = () => {
    if (!settings.careCircle) return;
    if (relayUrl) {
      void revokeCareCircleOnRelay(relayUrl, settings.careCircle.circleId);
    }
    const next = { ...settings };
    delete next.careCircle;
    next.careCirclePromptCompleted = true;
    onUpdateSettings(next);
    setReplacingCare(false);
    setStatusMsg('Care Circle helper removed and link revoked.');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {statusMsg && (
        <div
          className="surface-card"
          style={{
            padding: '12px 16px',
            background: 'var(--accent-fertile-soft)',
            borderColor: 'var(--accent-fertile)',
            color: 'var(--accent-fertile)',
            fontSize: '0.86rem',
            fontWeight: 600,
          }}
        >
          {statusMsg}
        </div>
      )}

      {/* Compact Profile Summary & 1-Tap Quick Actions */}
      <section className="surface-card" style={{ padding: '16px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
          <div>
            <h2 className="section-heading" style={{ margin: 0 }}>
              {settings.displayName || 'Personal Journal'}
            </h2>
            <p className="section-sub">
              {GOAL_LABELS[settings.goal]} · {logs.length} logs local
            </p>
          </div>
          <div style={{ display: 'flex', gap: 6 }} aria-label="Quick theme switch">
            {THEME_OPTIONS.map((t) => (
              <button
                key={t.id}
                type="button"
                aria-label={t.label}
                title={t.label}
                onClick={() => onUpdateSettings({ ...settings, theme: t.id })}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  border:
                    settings.theme === t.id
                      ? '2.5px solid var(--ink-primary)'
                      : '1px solid var(--border-strong)',
                  background: `linear-gradient(135deg, ${t.swatches[0]} 50%, ${t.swatches[1]} 50%)`,
                  cursor: 'pointer',
                  padding: 0,
                }}
              />
            ))}
          </div>
        </div>
      </section>

      {/* Accordion 0: Care Circle (1-person slot) */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'care'}
          onClick={() => toggleSection('care')}
        >
          <span className="accordion-title-wrap">
            <HeartHandshake size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Care Circle</span>
              <span className="accordion-sub">
                {settings.careCircle
                  ? `${settings.careCircle.carerName} · ${CARE_ROLE_LABELS[settings.careCircle.role]} · ${settings.careCircle.status === 'paused' ? 'Paused' : 'Active'}`
                  : '1 trusted helper slot · Not set'}
              </span>
            </span>
          </span>
          {openSection === 'care' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'care' && (
          <div className="accordion-body">
            {(!settings.careCircle || replacingCare) ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <p className="section-sub" style={{ margin: 0 }}>
                  {replacingCare
                    ? 'Replacing your 1 Care Circle slot issues a fresh QR & link and revokes the previous one.'
                    : 'Invite 1 trusted person to log flow, symptoms, and comfort care, view Care Advice, and ask Care AI—never your private notes.'}
                </p>
                <div>
                  <label className="field-label" htmlFor="profile-care-name">
                    Helper&apos;s name (1 slot)
                  </label>
                  <input
                    id="profile-care-name"
                    type="text"
                    placeholder="e.g. Aarav, Mom, Maya..."
                    className="text-input"
                    value={careNameDraft}
                    onChange={(e) => setCareNameDraft(e.target.value)}
                  />
                </div>
                <div>
                  <span className="field-label">Relationship</span>
                  <div className="chip-group">
                    {(Object.keys(CARE_ROLE_LABELS) as CareRole[]).map((roleKey) => (
                      <button
                        key={roleKey}
                        type="button"
                        className={`chip ${careRoleDraft === roleKey ? 'active menstrual' : ''}`}
                        onClick={() => setCareRoleDraft(roleKey)}
                      >
                        {CARE_ROLE_LABELS[roleKey]}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="hero-actions" style={{ marginTop: 0 }}>
                  {replacingCare && (
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setReplacingCare(false)}
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={careBusy}
                    onClick={() => void handleSaveCareSlot()}
                  >
                    {careBusy
                      ? 'Saving...'
                      : replacingCare
                        ? 'Replace & generate QR'
                        : 'Create Care Circle link'}
                  </button>
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <CareCircleInviteCard
                  careCircle={settings.careCircle}
                  prediction={prediction}
                  logs={logs}
                  settings={settings}
                  onStatusToast={setStatusMsg}
                  onPreviewCarerUrl={onPreviewCarerUrl}
                />
                <div className="hero-actions" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={handleToggleCarePause}
                  >
                    {settings.careCircle.status === 'paused' ? (
                      <>
                        <Play size={15} />
                        Resume
                      </>
                    ) : (
                      <>
                        <Pause size={15} />
                        Pause
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => {
                      setCareNameDraft('');
                      setCareRoleDraft(settings.careCircle?.role ?? 'partner');
                      setReplacingCare(true);
                    }}
                  >
                    <RefreshCw size={15} />
                    Replace
                  </button>
                </div>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: 'var(--accent-menstrual)' }}
                  onClick={handleRemoveCareSlot}
                >
                  <Trash2 size={15} />
                  Remove helper &amp; revoke link
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Accordion 1: Style & Voice */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'style'}
          onClick={() => toggleSection('style')}
        >
          <span className="accordion-title-wrap">
            <Palette size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Style &amp; voice</span>
              <span className="accordion-sub">
                {activeThemeLabel} · {activeToneLabel}
              </span>
            </span>
          </span>
          {openSection === 'style' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'style' && (
          <div className="accordion-body">
            <span className="field-label">Color style</span>
            <div className="chip-group" style={{ marginBottom: 14 }}>
              {THEME_OPTIONS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`chip ${settings.theme === t.id ? 'active' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, theme: t.id })}
                >
                  <span style={{ display: 'inline-flex', gap: 2 }}>
                    {t.swatches.map((hex, i) => (
                      <span
                        key={i}
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: '50%',
                          background: hex,
                          border: '1px solid rgba(0,0,0,0.12)',
                        }}
                      />
                    ))}
                  </span>
                  {t.label}
                </button>
              ))}
            </div>

            <span className="field-label">Voice</span>
            <div className="chip-group" style={{ marginBottom: 14 }}>
              {TONE_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`chip ${settings.copyTone === opt.id ? 'active menstrual' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, copyTone: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <span className="field-label">Title</span>
            <div className="chip-group" style={{ marginBottom: 14 }}>
              {BRAND_OPTIONS.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={`chip ${settings.brandMode === opt.id ? 'active fertile' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, brandMode: opt.id })}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label className="field-label" htmlFor="name-input">
                  Name
                </label>
                <input
                  id="name-input"
                  type="text"
                  autoComplete="given-name"
                  placeholder="Type your name..."
                  className="text-input"
                  value={settings.displayName === 'Friend' ? '' : settings.displayName}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      displayName: e.target.value,
                      namePromptCompleted: true,
                    })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="custom-note-input">
                  Pep note
                </label>
                <input
                  id="custom-note-input"
                  type="text"
                  className="text-input"
                  placeholder="e.g. Hydrate & never skip dessert"
                  value={settings.customNote ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, customNote: e.target.value || undefined })
                  }
                />
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Accordion 2: Kuhu AI (Gemini) */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'ai'}
          onClick={() => toggleSection('ai')}
        >
          <span className="accordion-title-wrap">
            <Sparkles size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Kuhu AI (Gemini)</span>
              <span className="accordion-sub">
                {settings.geminiApiKey
                  ? 'Your Gemini key is active'
                  : isGeminiAvailable(settings.geminiApiKey)
                    ? 'Self-hosted proxy active'
                    : 'Off until you add a key'}
              </span>
            </span>
          </span>
          {openSection === 'ai' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'ai' && (
          <div className="accordion-body">
            <p className="section-sub" style={{ marginBottom: 10 }}>
              {'Use free open-source Llama 4 + Llama Guard 3 via a Cloudflare Worker, or bring your own free Gemini key from Google AI Studio. Keys and chat memory stay strictly in this browser (and are omitted from backups); prompts send only anonymous cycle phase and symptoms.'}
            </p>
            <div style={{ marginBottom: 12 }}>
              <span
                style={{
                  display: 'block',
                  fontSize: '0.8rem',
                  fontWeight: 600,
                  color: 'var(--ink-secondary)',
                  marginBottom: 6,
                }}
              >
                AI model
              </span>
              <div className="chip-group">
                {GEMINI_MODEL_OPTIONS.map((opt) => {
                  const selected = resolveGeminiModel(settings.geminiModel) === opt.id;
                  const needsProxy =
                    opt.provider === 'workers-ai' && !getGeminiProxyUrl(settings.aiProxyUrl);
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      className={`chip ${selected ? 'active fertile' : ''}`}
                      disabled={needsProxy}
                      title={needsProxy ? 'Connect a Cloudflare Worker URL below to run Workers AI' : opt.desc}
                      onClick={() => {
                        onUpdateSettings({ ...settings, geminiModel: opt.id });
                        setStatusMsg(`AI model set to ${opt.label}.`);
                      }}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
              <p className="section-sub" style={{ marginTop: 4 }}>
                {
                  GEMINI_MODEL_OPTIONS.find(
                    (m) => m.id === resolveGeminiModel(settings.geminiModel)
                  )?.desc
                }
              </p>
            </div>
            <label className="field-label" htmlFor="worker-proxy-url">
              Cloudflare Workers AI URL (free Llama 4 + Llama Guard 3)
            </label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 12 }}>
              <input
                id="worker-proxy-url"
                type="url"
                placeholder="https://kuhu-ai-proxy.example.workers.dev"
                className="text-input"
                value={aiProxyDraft}
                onChange={(e) => setAiProxyDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                style={{ flex: '0 0 auto' }}
                onClick={() => {
                  const cleanUrl = aiProxyDraft.trim() || undefined;
                  onUpdateSettings({
                    ...settings,
                    aiProxyUrl: cleanUrl,
                    geminiModel: cleanUrl && !settings.geminiApiKey ? 'llama-4-scout' : settings.geminiModel,
                  });
                  setStatusMsg(
                    cleanUrl
                      ? 'Workers AI URL saved locally (Llama 4 + Llama Guard 3 ready).'
                      : 'Custom Worker URL cleared.'
                  );
                }}
              >
                Save
              </button>
            </div>
            <label className="field-label" htmlFor="gemini-byok-key">
              Optional Gemini API key (Google AI Studio)
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <input
                id="gemini-byok-key"
                type="password"
                placeholder="AIza..."
                className="text-input"
                value={aiKeyDraft}
                onChange={(e) => setAiKeyDraft(e.target.value)}
              />
              <button
                type="button"
                className="btn-primary"
                style={{ flex: '0 0 auto' }}
                onClick={() => {
                  onUpdateSettings({
                    ...settings,
                    geminiApiKey: aiKeyDraft.trim() || undefined,
                  });
                  setStatusMsg(
                    aiKeyDraft.trim() ? 'Gemini API key saved locally.' : 'Gemini API key cleared.'
                  );
                }}
              >
                Save
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
              {settings.geminiApiKey && (
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ color: 'var(--accent-menstrual)' }}
                  onClick={() => {
                    setAiKeyDraft('');
                    onUpdateSettings({ ...settings, geminiApiKey: undefined });
                    setStatusMsg('Gemini API key cleared.');
                  }}
                >
                  Remove key
                </button>
              )}
              <button
                type="button"
                className="btn-ghost"
                onClick={async () => {
                  await clearAiChatMemory();
                  setStatusMsg('On-device AI chat memory cleared.');
                }}
              >
                Clear chat memory
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Accordion 3: Apple Health, Watch & Widget Bridge */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'bridge'}
          onClick={() => toggleSection('bridge')}
        >
          <span className="accordion-title-wrap">
            <Watch size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Apple Health, Watch &amp; Widget</span>
              <span className="accordion-sub">Shortcuts · Wrist Temp · Scriptable</span>
            </span>
          </span>
          {openSection === 'bridge' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'bridge' && (
          <div className="accordion-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="hero-actions" style={{ marginTop: 0 }}>
                <button type="button" className="btn-primary" onClick={handlePushShortcutToHealth}>
                  <Activity size={16} />
                  Sync Health
                </button>
                <button type="button" className="btn-secondary" onClick={handleCopyScriptableWidget}>
                  <Copy size={16} />
                  Copy Widget
                </button>
              </div>

              <button
                type="button"
                className={`chip ${settings.discreetCalendar ? 'active fertile' : ''}`}
                style={{
                  justifyContent: 'space-between',
                  display: 'flex',
                  width: '100%',
                  padding: '11px 14px',
                  gap: 12,
                  textAlign: 'left',
                  borderRadius: '16px',
                }}
                onClick={() =>
                  onUpdateSettings({ ...settings, discreetCalendar: !settings.discreetCalendar })
                }
              >
                <span>Discreet Watch Calendar (&ldquo;Red Moon&rdquo; / &ldquo;Peak Bloom&rdquo;)</span>
                <strong style={{ flexShrink: 0 }}>{settings.discreetCalendar ? 'On' : 'Off'}</strong>
              </button>

              <button
                type="button"
                className="btn-ghost"
                style={{ justifyContent: 'space-between', width: '100%' }}
                onClick={() => setShowBridgeGuide((s) => !s)}
              >
                <span>Setup guide (Watch, Wrist Temp &amp; Widgets)</span>
                {showBridgeGuide ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>

              {showBridgeGuide && (
                <div className="bridge-guide-box">
                  <p>
                    <strong>1. Watch Complication:</strong> Export <code>.ics</code> in Insights →
                    Apple Calendar, then add Calendar to Watch face.
                  </p>
                  <p>
                    <strong>2. Health → Kuhu:</strong> Import Apple Health <code>export.xml</code> below
                    or run Shortcut <em>Find Health Samples</em> → open <code>?healthImport=...</code>.
                  </p>
                  <p>
                    <strong>3. Kuhu → Health:</strong> Shortcut named <strong>KuhuToHealth</strong> reads
                    Shortcut Input and calls <em>Log Health Sample</em>.
                  </p>
                  <p style={{ marginBottom: 0 }}>
                    <strong>4. Home Screen Widget:</strong> Paste copied code into free{' '}
                    <strong>Scriptable</strong> app.
                  </p>
                </div>
              )}
            </div>
          </div>
        )}
      </section>

      {/* Accordion 3: Import & Backups */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'data'}
          onClick={() => toggleSection('data')}
        >
          <span className="accordion-title-wrap">
            <Upload size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Import &amp; backups</span>
              <span className="accordion-sub">
                {settings.lastBackupAt
                  ? `Last saved ${formatShortDate(settings.lastBackupAt.slice(0, 10))}`
                  : 'No backup saved yet'}
                {isPersistent ? ' · Persistent' : ''}
              </span>
            </span>
          </span>
          {openSection === 'data' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'data' && (
          <div className="accordion-body">
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div className="hero-actions" style={{ marginTop: 0 }}>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={() => fileInputRef.current?.click()}
                >
                  <Upload size={16} />
                  Import files
                </button>
                <button type="button" className="btn-secondary" onClick={() => void handleExportJson()}>
                  <Download size={16} />
                  Save / Export JSON
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  accept=".json,.csv,.xml,.txt,application/json,text/csv,text/plain,text/xml,application/xml"
                  hidden
                  onChange={handleImportFile}
                />
              </div>
              <p className="section-sub" style={{ margin: 0 }}>
                You can select all Flo export files at once (JSON, cycles, summary &amp; notes.txt), a CSV, Apple Health XML, or a Kuhu backup.
              </p>
              <div className="hero-actions" style={{ marginTop: 0 }}>
                <button type="button" className="btn-ghost" style={{ flex: 1 }} onClick={onLoadDemoData}>
                  <Sparkles size={15} />
                  Sample cycles
                </button>
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ flex: 1, color: 'var(--accent-menstrual)' }}
                  onClick={onClearAll}
                >
                  <Trash2 size={15} />
                  Erase all
                </button>
              </div>
              <button type="button" className="btn-ghost" onClick={onReplayOnboarding}>
                <RotateCcw size={15} />
                Replay welcome setup
              </button>
            </div>
          </div>
        )}
      </section>

      {/* Accordion 4: Goal & Cycle Rhythm */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'cycle'}
          onClick={() => toggleSection('cycle')}
        >
          <span className="accordion-title-wrap">
            <Sliders size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Goal &amp; rhythm</span>
              <span className="accordion-sub">
                {GOAL_LABELS[settings.goal]} ·{' '}
                {settings.cycleLengthMin &&
                settings.cycleLengthMax &&
                settings.cycleLengthMax > settings.cycleLengthMin
                  ? `${settings.cycleLengthMin}–${settings.cycleLengthMax}d`
                  : `${settings.defaultCycleLength}d`}{' '}
                / {settings.defaultPeriodLength}d
              </span>
            </span>
          </span>
          {openSection === 'cycle' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'cycle' && (
          <div className="accordion-body">
            <div className="chip-group" style={{ marginBottom: 14 }}>
              {(Object.keys(GOAL_LABELS) as UserGoal[]).map((goalKey) => (
                <button
                  key={goalKey}
                  type="button"
                  className={`chip ${settings.goal === goalKey ? 'active menstrual' : ''}`}
                  onClick={() => onUpdateSettings({ ...settings, goal: goalKey })}
                >
                  {GOAL_LABELS[goalKey]}
                </button>
              ))}
            </div>

            {settings.goal === 'track_pregnancy' && (
              <div style={{ marginBottom: 14 }}>
                <label className="field-label" htmlFor="due-date-input">
                  Due date
                </label>
                <input
                  id="due-date-input"
                  type="date"
                  className="text-input"
                  value={settings.pregnancyDueDate ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, pregnancyDueDate: e.target.value || undefined })
                  }
                />
              </div>
            )}

            <div style={{ marginBottom: 14 }}>
              <CycleRangePicker
                minVal={settings.cycleLengthMin ?? Math.max(18, settings.defaultCycleLength - 2)}
                maxVal={settings.cycleLengthMax ?? Math.min(60, settings.defaultCycleLength + 2)}
                variant="light"
                onChange={(nextMin, nextMax) =>
                  onUpdateSettings({
                    ...settings,
                    cycleLengthMin: nextMin,
                    cycleLengthMax: nextMax,
                    defaultCycleLength: Math.round((nextMin + nextMax) / 2),
                    cycleLengthRangeConfigured: true,
                  })
                }
              />
            </div>

            <div>
              <label className="field-label" htmlFor="def-period">
                Period length (days)
              </label>
              <input
                id="def-period"
                type="number"
                min={1}
                max={12}
                className="text-input"
                value={settings.defaultPeriodLength}
                onChange={(e) =>
                  onUpdateSettings({
                    ...settings,
                    defaultPeriodLength: Math.max(1, Math.min(12, Number(e.target.value) || 5)),
                  })
                }
              />
            </div>

            {settings.goal !== 'track_pregnancy' && (
              <button
                type="button"
                className={`chip ${settings.hideFertilePredictions ? 'active fertile' : ''}`}
                style={{
                  justifyContent: 'space-between',
                  display: 'flex',
                  width: '100%',
                  marginTop: 12,
                  padding: '11px 14px',
                  gap: 12,
                  textAlign: 'left',
                  borderRadius: '16px',
                }}
                onClick={() =>
                  onUpdateSettings({
                    ...settings,
                    hideFertilePredictions: !settings.hideFertilePredictions,
                  })
                }
              >
                <span>Hide fertile &amp; ovulation predictions (e.g. on pill)</span>
                <strong style={{ flexShrink: 0 }}>
                  {settings.hideFertilePredictions ? 'On' : 'Off'}
                </strong>
              </button>
            )}
          </div>
        )}
      </section>

      {/* Accordion 5: Body, Goals & Health Background */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'body'}
          onClick={() => toggleSection('body')}
        >
          <span className="accordion-title-wrap">
            <Activity size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Body, goals &amp; health background</span>
              <span className="accordion-sub">
                {[
                  settings.heightCm ? `${settings.heightCm} cm` : null,
                  settings.weightGoalKg ? `goal ${settings.weightGoalKg} kg` : null,
                  settings.sleepGoalHours ? `${settings.sleepGoalHours}h sleep` : null,
                ]
                  .filter(Boolean)
                  .join(' · ') || 'Height, weight goal, sleep goal & screening'}
              </span>
            </span>
          </span>
          {openSection === 'body' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'body' && (
          <div className="accordion-body">
            <div className="input-row" style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label" htmlFor="birth-date-input">
                  Birth date
                </label>
                <input
                  id="birth-date-input"
                  type="date"
                  className="text-input"
                  value={settings.birthDate ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({ ...settings, birthDate: e.target.value || undefined })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="height-cm-input">
                  Height (cm)
                </label>
                <input
                  id="height-cm-input"
                  type="number"
                  step="0.5"
                  min={90}
                  max={230}
                  placeholder="160"
                  className="text-input"
                  value={settings.heightCm ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      heightCm: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
            </div>

            <div className="input-row" style={{ marginBottom: 12 }}>
              <div>
                <label className="field-label" htmlFor="weight-goal-input">
                  Weight goal (kg)
                </label>
                <input
                  id="weight-goal-input"
                  type="number"
                  step="0.5"
                  min={25}
                  max={250}
                  placeholder="55"
                  className="text-input"
                  value={settings.weightGoalKg ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      weightGoalKg: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
              <div>
                <label className="field-label" htmlFor="sleep-goal-input">
                  Sleep goal (hrs)
                </label>
                <input
                  id="sleep-goal-input"
                  type="number"
                  step="0.5"
                  min={3}
                  max={14}
                  placeholder="7.5"
                  className="text-input"
                  value={settings.sleepGoalHours ?? ''}
                  onChange={(e) =>
                    onUpdateSettings({
                      ...settings,
                      sleepGoalHours: e.target.value ? Number(e.target.value) : undefined,
                    })
                  }
                />
              </div>
            </div>

            {settings.healthProfile && (
              <div className="bridge-guide-box" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                <strong>Imported health check-in background</strong>
                {settings.healthProfile.activeSigns.length > 0 && (
                  <div className="chip-group">
                    {settings.healthProfile.activeSigns.map((sign) => (
                      <span key={sign} className="chip active">
                        {sign}
                      </span>
                    ))}
                  </div>
                )}
                {settings.healthProfile.conditions.length > 0 && (
                  <div style={{ fontSize: '0.82rem', color: 'var(--ink-secondary)' }}>
                    {settings.healthProfile.conditions
                      .map((c) => `${c.condition}: ${c.isConfirmed ? 'confirmed' : c.match.replace(/_/g, ' ')}`)
                      .join(' · ')}
                  </div>
                )}
                <button
                  type="button"
                  className="btn-ghost"
                  style={{ alignSelf: 'flex-start', color: 'var(--accent-menstrual)' }}
                  onClick={() => onUpdateSettings({ ...settings, healthProfile: undefined })}
                >
                  Clear health background
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Accordion 6: Secret PIN Lock */}
      <section className="accordion-card">
        <button
          type="button"
          className="accordion-trigger"
          aria-expanded={openSection === 'pin'}
          onClick={() => toggleSection('pin')}
        >
          <span className="accordion-title-wrap">
            <Lock size={18} aria-hidden="true" />
            <span>
              <span className="accordion-title">Secret PIN lock</span>
              <span className="accordion-sub">{settings.pinHash ? 'Protected' : 'Off'}</span>
            </span>
          </span>
          {openSection === 'pin' ? <ChevronUp size={18} /> : <ChevronDown size={18} />}
        </button>

        {openSection === 'pin' && (
          <div className="accordion-body">
            {settings.pinHash ? (
              <button type="button" className="btn-secondary" style={{ width: '100%' }} onClick={handleRemovePin}>
                <Lock size={16} />
                Turn off PIN lock
              </button>
            ) : (
              <div style={{ display: 'flex', gap: 8 }}>
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  placeholder="4-digit PIN"
                  className="text-input"
                  value={pinDraft}
                  onChange={(e) => setPinDraft(e.target.value.replace(/\D/g, '').slice(0, 4))}
                />
                <button
                  type="button"
                  className="btn-primary"
                  style={{ flex: '0 0 auto' }}
                  onClick={handleSetPin}
                >
                  Lock it
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          color: 'var(--ink-secondary)',
          fontSize: '0.82rem',
        }}
      >
        <Smartphone size={16} aria-hidden="true" />
        <span>
          Safari → <strong>Share</strong> → <strong>Add to Home Screen</strong>
        </span>
      </div>
    </div>
  );
};
