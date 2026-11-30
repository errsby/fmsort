import React, { useState, useEffect } from 'react';
import {
  Settings,
  CheckCircle2,
  ShieldCheck,
  Sparkles,
  X,
  RotateCcw,
  Layers,
  Database,
  CheckSquare,
  Keyboard,
  ExternalLink,
  Download,
  Lock,
  EyeOff,
  VolumeX,
  Compass,
  Sliders,
  Maximize2,
  Radio,
  History,
  RefreshCw,
  Music2,
  AlertCircle,
  Unlink,
  Disc,
} from 'lucide-react';
import type { DeezerSession } from '../types';
import { fetchDiscogsStatus, isBackendAvailable, saveDiscogsToken } from '../api';

export interface AppCustomSettings {
  lockFloatingElements: boolean;
  disableWorkspaces: boolean;
  disableMusicPreviews: boolean;
  disableDiscovery: boolean;
  disableContextMenu: boolean;
  hideAlwaysOnUI: boolean;
  syncDeezerRecentlyPlayed: boolean;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onOpenExport?: () => void;
  isAppInstalled?: boolean;
  onInstallApp?: () => void;
  settings?: AppCustomSettings;
  onUpdateSetting?: <K extends keyof AppCustomSettings>(key: K, val: AppCustomSettings[K]) => void;
  deezerSession?: DeezerSession | null;
  onLinkArl?: (arl: string) => Promise<{ ok: boolean; error?: string }>;
  onUnlinkDeezer?: () => void;
  onTriggerSyncRecentlyPlayed?: () => Promise<{ success: boolean; count: number; error?: string } | any>;
}

type SettingsTab = 'general' | 'backup' | 'shortcuts';

export const SettingsModal: React.FC<Props> = ({
  isOpen,
  onClose,
  onOpenExport,
  isAppInstalled,
  onInstallApp,
  settings = {
    lockFloatingElements: false,
    disableWorkspaces: false,
    disableMusicPreviews: false,
    disableDiscovery: false,
    disableContextMenu: false,
    hideAlwaysOnUI: false,
    syncDeezerRecentlyPlayed: false,
  },
  onUpdateSetting,
  deezerSession,
  onLinkArl,
  onUnlinkDeezer,
  onTriggerSyncRecentlyPlayed,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [syncingNow, setSyncingNow] = useState(false);
  const [syncFeedback, setSyncFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  const [arlInput, setArlInput] = useState('');
  const [linkingArl, setLinkingArl] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [backendConnected, setBackendConnected] = useState<boolean>(false);
  const [discogsConfigured, setDiscogsConfigured] = useState<boolean>(false);
  const [discogsPreview, setDiscogsPreview] = useState<string>('');
  const [discogsInput, setDiscogsInput] = useState<string>('');
  const [savingDiscogs, setSavingDiscogs] = useState<boolean>(false);

  useEffect(() => {
    if (!isOpen) return;
    isBackendAvailable().then(setBackendConnected).catch(() => setBackendConnected(false));
    fetchDiscogsStatus()
      .then(s => {
        setDiscogsConfigured(Boolean(s.hasToken));
        setDiscogsPreview(s.tokenPreview || '');
      })
      .catch(() => {});
  }, [isOpen]);

  if (!isOpen) return null;

  return (
    <>
      <div className="ov on" onClick={onClose} />
      <div
        className="dlg on settings-redesign-modal"
        role="dialog"
        aria-label="Application Settings"
      >
        {/* Header */}
        <div className="settings-header">
          <div className="settings-header-left">
            <div className="settings-header-icon-wrap">
              <Settings size={16} />
            </div>
            <div>
              <h2 className="settings-header-title">Settings &amp; Preferences</h2>
              <div className="settings-header-sub">Configure library behavior, completion tracking &amp; keybinds</div>
            </div>
          </div>
          <button
            type="button"
            className="settings-close-btn"
            onClick={onClose}
            title="Close (Esc)"
          >
            <X size={15} />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="settings-tab-nav">
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'general' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('general')}
          >
            <ShieldCheck size={14} />
            <span>General &amp; Status</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'backup' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('backup')}
          >
            <Layers size={14} />
            <span>Backup &amp; Archive</span>
          </button>
          <button
            type="button"
            className={`settings-tab-btn ${activeTab === 'shortcuts' ? 'is-active' : ''}`}
            onClick={() => setActiveTab('shortcuts')}
          >
            <Keyboard size={14} />
            <span>Keybinds</span>
          </button>
        </div>

        {/* Tab Content */}
        <div className="settings-tab-body">
          {activeTab === 'general' && (
            <div className="settings-section-stack">
              {/* Deezer Subscriber & Recently Played Integration */}
              <div className="settings-card">
                <div className="settings-card-title-row" style={{ marginBottom: 12 }}>
                  <Music2 size={15} style={{ color: '#a855f7' }} />
                  <h4 className="settings-card-title">Deezer Subscriber &amp; Recently Played</h4>
                  <span
                    className={`settings-status-badge ${deezerSession?.isLinked ? 'enabled' : 'ready'}`}
                    style={{ marginLeft: 'auto' }}
                  >
                    {deezerSession?.isLinked
                      ? `Linked as ${deezerSession.user?.name || 'Subscriber'} (${deezerSession.user?.subscriptionType || 'HiFi'})`
                      : 'Not Connected'}
                  </span>
                </div>

                <div className="settings-compact-list">
                  {/* Recently Played Sync Toggle */}
                  <div
                    className="settings-compact-item"
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 0',
                      borderBottom: deezerSession?.isLinked ? '1px solid rgba(255, 255, 255, 0.06)' : 'none',
                    }}
                  >
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <History
                          size={13}
                          style={{
                            color:
                              deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed
                                ? '#38bdf8'
                                : '#71717a',
                          }}
                        />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>
                          Sync Deezer Recently Played
                        </span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        {deezerSession?.isLinked
                          ? 'Synchronize your listening history into an inremovable root library folder (updated periodically within rate limits)'
                          : 'Connect a Deezer subscriber account to enable live Recently Played synchronization'}
                      </span>
                      {/* Live Sync Status Feedback */}
                      <div style={{ marginTop: 5, display: 'flex', alignItems: 'center', gap: 6, minHeight: 16 }}>
                        {syncingNow ? (
                          <span style={{ fontSize: 11, color: '#38bdf8', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <RefreshCw size={11} className="spin" />
                            <span>Syncing listening history with Deezer...</span>
                          </span>
                        ) : syncFeedback ? (
                          <span style={{ fontSize: 11, color: syncFeedback.ok ? '#4ade80' : '#f87171', display: 'flex', alignItems: 'center', gap: 5 }}>
                            {syncFeedback.ok ? <CheckCircle2 size={11} /> : <AlertCircle size={11} />}
                            <span>{syncFeedback.message}</span>
                          </span>
                        ) : deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed ? (
                          <span style={{ fontSize: 11, color: '#a1a1aa', display: 'flex', alignItems: 'center', gap: 5 }}>
                            <CheckCircle2 size={11} style={{ color: '#38bdf8' }} />
                            <span>Auto-sync active · Updates every 90 seconds</span>
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!deezerSession?.isLinked || syncingNow}
                      onClick={async () => {
                        if (!deezerSession?.isLinked || syncingNow) return;
                        const nextVal = !settings.syncDeezerRecentlyPlayed;
                        onUpdateSetting?.('syncDeezerRecentlyPlayed', nextVal);
                        if (nextVal) {
                          setSyncingNow(true);
                          setSyncFeedback(null);
                          try {
                            const res = await onTriggerSyncRecentlyPlayed?.();
                            if (res && res.success) {
                              if (res.count === 0) {
                                setSyncFeedback({ ok: false, message: res.message || 'No recently played tracks found on Deezer account' });
                              } else {
                                setSyncFeedback({ ok: true, message: `Synced ${res.count} track${res.count === 1 ? '' : 's'} · Just now` });
                              }
                            } else if (res && res.error) {
                              setSyncFeedback({ ok: false, message: res.error });
                            }
                          } catch (err: any) {
                            setSyncFeedback({ ok: false, message: err?.message || 'Sync failed' });
                          } finally {
                            setSyncingNow(false);
                          }
                        } else {
                          setSyncFeedback(null);
                        }
                      }}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: deezerSession?.isLinked && !syncingNow ? 'pointer' : 'not-allowed',
                        border:
                          deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed
                            ? '1px solid rgba(56, 189, 248, 0.45)'
                            : '1px solid rgba(255, 255, 255, 0.12)',
                        background:
                          deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed
                            ? 'rgba(56, 189, 248, 0.16)'
                            : 'rgba(255, 255, 255, 0.05)',
                        color:
                          deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed
                            ? '#bae6fd'
                            : '#71717a',
                        opacity: deezerSession?.isLinked ? 1 : 0.5,
                      }}
                    >
                      {deezerSession?.isLinked && settings.syncDeezerRecentlyPlayed ? 'ENABLED' : 'DISABLED'}
                    </button>
                  </div>

                  {/* If linked: Show Sync Now and Unlink action bar */}
                  {deezerSession?.isLinked && (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 10 }}>
                      <div style={{ fontSize: 11, color: '#71717a' }}>
                        Root folder: <code style={{ color: '#38bdf8', fontSize: 11 }}>Recently Played</code> (inremovable)
                      </div>
                      <div style={{ display: 'flex', gap: 8 }}>
                        {onTriggerSyncRecentlyPlayed && (
                          <button
                            type="button"
                            disabled={syncingNow}
                            onClick={async () => {
                              setSyncingNow(true);
                              setSyncFeedback(null);
                              try {
                                const res = await onTriggerSyncRecentlyPlayed();
                                if (res && res.success) {
                                  if (res.count === 0) {
                                    setSyncFeedback({ ok: false, message: res.message || 'No recently played tracks found on Deezer account' });
                                  } else {
                                    setSyncFeedback({ ok: true, message: `Synced ${res.count} track${res.count === 1 ? '' : 's'} · Just now` });
                                  }
                                } else if (res && res.error) {
                                  setSyncFeedback({ ok: false, message: res.error });
                                }
                              } catch (err: any) {
                                setSyncFeedback({ ok: false, message: err?.message || 'Sync failed' });
                              } finally {
                                setSyncingNow(false);
                              }
                            }}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '4px 10px',
                              fontSize: 11,
                              borderRadius: 5,
                              cursor: syncingNow ? 'wait' : 'pointer',
                              border: '1px solid rgba(56, 189, 248, 0.3)',
                              background: 'rgba(56, 189, 248, 0.1)',
                              color: '#38bdf8',
                            }}
                          >
                            <RefreshCw size={12} className={syncingNow ? 'spin' : ''} />
                            <span>{syncingNow ? 'Syncing...' : 'Sync Now'}</span>
                          </button>
                        )}
                        {onUnlinkDeezer && (
                          <button
                            type="button"
                            onClick={onUnlinkDeezer}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 5,
                              padding: '4px 10px',
                              fontSize: 11,
                              borderRadius: 5,
                              cursor: 'pointer',
                              border: '1px solid rgba(239, 68, 68, 0.3)',
                              background: 'rgba(239, 68, 68, 0.08)',
                              color: '#f87171',
                            }}
                          >
                            <Unlink size={12} />
                            <span>Disconnect</span>
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  {/* If not linked: Quick Connect Form */}
                  {!deezerSession?.isLinked && onLinkArl && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          if (!arlInput.trim() || linkingArl) return;
                          setLinkingArl(true);
                          setLinkError(null);
                          const res = await onLinkArl(arlInput.trim());
                          setLinkingArl(false);
                          if (!res.ok) {
                            setLinkError(res.error || 'Failed to verify ARL cookie');
                          } else {
                            setArlInput('');
                          }
                        }}
                        style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                      >
                        <input
                          type="password"
                          value={arlInput}
                          onChange={e => setArlInput(e.target.value)}
                          placeholder="Paste Deezer ARL cookie to connect..."
                          style={{
                            flex: 1,
                            padding: '6px 10px',
                            fontSize: 11.5,
                            background: 'rgba(0, 0, 0, 0.3)',
                            border: '1px solid rgba(255, 255, 255, 0.12)',
                            borderRadius: 5,
                            color: '#fff',
                            outline: 'none',
                          }}
                        />
                        <button
                          type="submit"
                          disabled={linkingArl || !arlInput.trim()}
                          style={{
                            padding: '6px 12px',
                            fontSize: 11.5,
                            fontWeight: 600,
                            borderRadius: 5,
                            background: 'rgba(168, 85, 247, 0.2)',
                            border: '1px solid rgba(168, 85, 247, 0.4)',
                            color: '#e9d5ff',
                            cursor: linkingArl || !arlInput.trim() ? 'not-allowed' : 'pointer',
                            opacity: linkingArl || !arlInput.trim() ? 0.6 : 1,
                          }}
                        >
                          {linkingArl ? 'Connecting...' : 'Connect ARL'}
                        </button>
                      </form>
                      {linkError && (
                        <div style={{ marginTop: 6, fontSize: 11, color: '#ef4444', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <AlertCircle size={12} />
                          <span>{linkError}</span>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Discogs Personal Token Integration */}
              <div className="settings-card">
                <div className="settings-card-title-row" style={{ marginBottom: 8 }}>
                  <Disc size={15} style={{ color: '#38bdf8' }} />
                  <h4 className="settings-card-title">Discogs Catalog Integration</h4>
                  <span
                    className={`settings-status-badge ${discogsConfigured ? 'enabled' : 'ready'}`}
                    style={{ marginLeft: 'auto' }}
                  >
                    {discogsConfigured ? `Connected${discogsPreview ? ` (${discogsPreview})` : ''}` : 'Optional'}
                  </span>
                </div>
                <p className="settings-card-desc" style={{ marginBottom: 10 }}>
                  Store a Discogs Personal Access Token locally in your browser to include vinyl pressings, catalog numbers, and Discogs artwork in Search &amp; Import.
                </p>
                {discogsConfigured ? (
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                    <span style={{ fontSize: 11, color: '#a1a1aa' }}>
                      Token stored locally in browser storage
                    </span>
                    <button
                      type="button"
                      onClick={async () => {
                        await saveDiscogsToken('');
                        setDiscogsConfigured(false);
                        setDiscogsPreview('');
                      }}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        padding: '4px 10px',
                        fontSize: 11,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: '1px solid rgba(239, 68, 68, 0.3)',
                        background: 'rgba(239, 68, 68, 0.08)',
                        color: '#f87171',
                      }}
                    >
                      <Unlink size={12} />
                      <span>Remove Token</span>
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!discogsInput.trim() || savingDiscogs) return;
                      setSavingDiscogs(true);
                      await saveDiscogsToken(discogsInput.trim());
                      const status = await fetchDiscogsStatus();
                      setDiscogsConfigured(Boolean(status.hasToken));
                      setDiscogsPreview(status.tokenPreview || '');
                      setDiscogsInput('');
                      setSavingDiscogs(false);
                    }}
                    style={{ display: 'flex', gap: 8, alignItems: 'center' }}
                  >
                    <input
                      type="password"
                      value={discogsInput}
                      onChange={e => setDiscogsInput(e.target.value)}
                      placeholder="Paste Discogs Personal Access Token..."
                      style={{
                        flex: 1,
                        padding: '6px 10px',
                        fontSize: 11.5,
                        background: 'rgba(0, 0, 0, 0.3)',
                        border: '1px solid rgba(255, 255, 255, 0.12)',
                        borderRadius: 5,
                        color: '#fff',
                        outline: 'none',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={savingDiscogs || !discogsInput.trim()}
                      style={{
                        padding: '6px 12px',
                        fontSize: 11.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        background: 'rgba(56, 189, 248, 0.16)',
                        border: '1px solid rgba(56, 189, 248, 0.4)',
                        color: '#bae6fd',
                        cursor: savingDiscogs || !discogsInput.trim() ? 'not-allowed' : 'pointer',
                        opacity: savingDiscogs || !discogsInput.trim() ? 0.6 : 1,
                      }}
                    >
                      {savingDiscogs ? 'Saving...' : 'Save Token'}
                    </button>
                  </form>
                )}
              </div>

              {/* Custom Interface & Floating Elements Settings */}
              <div className="settings-card">
                <div className="settings-card-title-row" style={{ marginBottom: 12 }}>
                  <Sliders size={14} style={{ color: '#38bdf8' }} />
                  <h4 className="settings-card-title">Interface &amp; Floating Controls</h4>
                </div>
                <div className="settings-compact-list">
                  {/* 1. Lock floating elements */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Lock size={13} style={{ color: settings.lockFloatingElements ? '#38bdf8' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Lock floating element states</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Make floating elements unmovable and remove pin option from drawer(s)
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('lockFloatingElements', !settings.lockFloatingElements)}
                      className={`settings-toggle-switch ${settings.lockFloatingElements ? 'is-on' : 'is-off'}`}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.lockFloatingElements ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.lockFloatingElements ? 'rgba(56, 189, 248, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.lockFloatingElements ? '#bae6fd' : '#71717a',
                      }}
                    >
                      {settings.lockFloatingElements ? 'LOCKED' : 'UNLOCKED'}
                    </button>
                  </div>

                  {/* 2. Disable workspaces */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Layers size={13} style={{ color: settings.disableWorkspaces ? '#ef4444' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Disable workspaces</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Hide the workspaces dock and disable multi-crate workspace chips
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('disableWorkspaces', !settings.disableWorkspaces)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.disableWorkspaces ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.disableWorkspaces ? 'rgba(239, 68, 68, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.disableWorkspaces ? '#fca5a5' : '#71717a',
                      }}
                    >
                      {settings.disableWorkspaces ? 'DISABLED' : 'ENABLED'}
                    </button>
                  </div>

                  {/* 3. Disable music previews */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <VolumeX size={13} style={{ color: settings.disableMusicPreviews ? '#ef4444' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Disable music previews</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Disable audio playback and hide preview buttons across the library
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('disableMusicPreviews', !settings.disableMusicPreviews)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.disableMusicPreviews ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.disableMusicPreviews ? 'rgba(239, 68, 68, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.disableMusicPreviews ? '#fca5a5' : '#71717a',
                      }}
                    >
                      {settings.disableMusicPreviews ? 'DISABLED' : 'ENABLED'}
                    </button>
                  </div>

                  {/* 4. Disable discovery */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Compass size={13} style={{ color: settings.disableDiscovery ? '#ef4444' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Disable discovery</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Hide unindexed suggested releases and external discovery catalog sections
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('disableDiscovery', !settings.disableDiscovery)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.disableDiscovery ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.disableDiscovery ? 'rgba(239, 68, 68, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.disableDiscovery ? '#fca5a5' : '#71717a',
                      }}
                    >
                      {settings.disableDiscovery ? 'DISABLED' : 'ENABLED'}
                    </button>
                  </div>

                  {/* 5. Disable context drawer and/or menu */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0', borderBottom: '1px solid rgba(255, 255, 255, 0.06)' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <EyeOff size={13} style={{ color: settings.disableContextMenu ? '#ef4444' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Disable context drawer &amp; menu</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Disable custom right-click context menu and drawer popups
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('disableContextMenu', !settings.disableContextMenu)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.disableContextMenu ? '1px solid rgba(239, 68, 68, 0.4)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.disableContextMenu ? 'rgba(239, 68, 68, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.disableContextMenu ? '#fca5a5' : '#71717a',
                      }}
                    >
                      {settings.disableContextMenu ? 'DISABLED' : 'ENABLED'}
                    </button>
                  </div>

                  {/* 6. Hide always-on UI elements */}
                  <div className="settings-compact-item" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '9px 0' }}>
                    <div className="settings-compact-left">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Maximize2 size={13} style={{ color: settings.hideAlwaysOnUI ? '#22c55e' : '#71717a' }} />
                        <span className="settings-compact-name" style={{ fontWeight: 600, color: '#f4f4f5' }}>Hide always-on UI elements</span>
                      </div>
                      <span className="settings-compact-desc" style={{ fontSize: 11.5, color: '#a1a1aa' }}>
                        Distraction-free mode hiding always-on floating docks and indicators
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onUpdateSetting?.('hideAlwaysOnUI', !settings.hideAlwaysOnUI)}
                      style={{
                        padding: '4px 10px',
                        fontSize: 10.5,
                        fontWeight: 600,
                        borderRadius: 5,
                        cursor: 'pointer',
                        border: settings.hideAlwaysOnUI ? '1px solid rgba(34, 197, 94, 0.45)' : '1px solid rgba(255, 255, 255, 0.12)',
                        background: settings.hideAlwaysOnUI ? 'rgba(34, 197, 94, 0.16)' : 'rgba(255, 255, 255, 0.05)',
                        color: settings.hideAlwaysOnUI ? '#86efac' : '#71717a',
                      }}
                    >
                      {settings.hideAlwaysOnUI ? 'HIDDEN' : 'VISIBLE'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Workflow & Productivity Preferences */}
              <div className="settings-card">
                <div className="settings-card-title-row" style={{ marginBottom: 10 }}>
                  <CheckSquare size={14} style={{ color: '#38bdf8' }} />
                  <h4 className="settings-card-title">Interactive Workflow Controls</h4>
                </div>
                <div className="settings-compact-list">
                  <div className="settings-compact-item">
                    <div className="settings-compact-left">
                      <span className="settings-compact-name">Selection Action Bar</span>
                      <span className="settings-compact-desc">Bottom popup bar showing batch operations when items are highlighted</span>
                    </div>
                    <span className="settings-pill-active">Enabled</span>
                  </div>

                  <div className="settings-compact-item">
                    <div className="settings-compact-left">
                      <span className="settings-compact-name">Click-to-Select Mode</span>
                      <span className="settings-compact-desc">Multi-select items rapidly without needing to hold Shift or Cmd key</span>
                    </div>
                    <span className="settings-pill-active">Available</span>
                  </div>

                  <div className="settings-compact-item">
                    <div className="settings-compact-left">
                      <span className="settings-compact-name">Pinnable Navigational Submenu</span>
                      <span className="settings-compact-desc">Drag, vertically resize, and pin the crate hierarchy menu to the screen</span>
                    </div>
                    <span className="settings-pill-active">Available</span>
                  </div>
                </div>
              </div>

              {/* Desktop & Mobile App (PWA) Card */}
              <div className="settings-card">
                <div className="settings-card-row">
                  <div className="settings-card-info">
                    <div className="settings-card-title-row">
                      <Download size={15} style={{ color: '#38bdf8' }} />
                      <h4 className="settings-card-title">Desktop &amp; Mobile App (PWA)</h4>
                      <span className={`settings-status-badge ${isAppInstalled ? 'enabled' : 'ready'}`}>
                        {isAppInstalled ? 'Installed' : 'Ready'}
                      </span>
                    </div>
                    <p className="settings-card-desc">
                      Install FMSort as a standalone application on macOS, Windows, Linux, iOS, or Android with dedicated windowing, dock icon, and offline support.
                    </p>
                  </div>
                  {onInstallApp && (
                    <button
                      type="button"
                      className="settings-action-btn primary"
                      onClick={onInstallApp}
                    >
                      <Download size={13} />
                      <span>{isAppInstalled ? 'Reinstall App' : 'Install App'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {activeTab === 'backup' && (
            <div className="settings-section-stack">
              <div className="settings-card">
                <div className="settings-card-row">
                  <div className="settings-card-info">
                    <div className="settings-card-title-row">
                      <Layers size={15} style={{ color: '#38bdf8' }} />
                      <h4 className="settings-card-title">Library Backup &amp; Archive</h4>
                      <span className="settings-status-badge enabled">JSON</span>
                    </div>
                    <p className="settings-card-desc">
                      Export your entire crates hierarchy, track records, and metadata to a portable JSON backup file.
                    </p>
                  </div>

                  <button
                    type="button"
                    className="settings-action-btn primary"
                    onClick={() => {
                      onClose();
                      onOpenExport?.();
                    }}
                    title="Open Export & Backup Archive (⌘E)"
                  >
                    <Layers size={13} />
                    <span>Export / Backup</span>
                    <kbd className="settings-kbd">⌘E</kbd>
                  </button>
                </div>
              </div>

              <div className="settings-card">
                <div className="settings-card-row">
                  <div className="settings-card-info">
                    <div className="settings-card-title-row">
                      <Database size={15} style={{ color: '#a78bfa' }} />
                      <h4 className="settings-card-title">
                        {backendConnected ? 'SQLite Database Health' : 'Local Browser Storage (IndexedDB)'}
                      </h4>
                    </div>
                    <p className="settings-card-desc">
                      {backendConnected
                        ? 'Continuous database persistence with SQLite WAL mode. All crate operations, renames, and track links are permanently saved.'
                        : 'All crates, tracks, categories, completion status, and preferences are stored locally in your browser via IndexedDB and localStorage.'}
                    </p>
                  </div>
                  <span className="settings-pill-active">Healthy</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'shortcuts' && (
            <div className="settings-section-stack">
              <div className="settings-card">
                <div className="settings-card-title-row" style={{ marginBottom: 12 }}>
                  <Sparkles size={14} style={{ color: '#a78bfa' }} />
                  <h4 className="settings-card-title">Complete Keyboard Shortcuts</h4>
                </div>

                <div className="settings-shortcuts-grid">
                  {/* Category: Navigation */}
                  <div className="settings-shortcut-group">
                    <div className="settings-shortcut-cat-title">Navigation &amp; Views</div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">Backspace</kbd> / <kbd className="settings-kbd">[</kbd> <span>Go back / parent</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">Alt + →</kbd> / <kbd className="settings-kbd">]</kbd> <span>Go forward in history</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">Enter</kbd> <span>Open container / Inspect</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">Space</kbd> <span>Quick preview track</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘\</kbd> <span>Toggle workspace drawer</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">Esc</kbd> <span>Close modal / Clear selection</span></div>
                  </div>

                  {/* Category: Catalog */}
                  <div className="settings-shortcut-group">
                    <div className="settings-shortcut-cat-title">Releases &amp; Music</div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">A</kbd> / <kbd className="settings-kbd">⌘I</kbd> <span>Search &amp; import releases</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">T</kbd> <span>Add track manually</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">N</kbd> <span>New folder / crate</span></div>
                    <div className="settings-shortcut-row"><kbd className="settings-kbd">C</kbd> <span>Toggle album completion</span></div>
                  </div>

                  {/* Category: Tools */}
                  <div className="settings-shortcut-group" style={{ gridColumn: 'span 2' }}>
                    <div className="settings-shortcut-cat-title">Organization &amp; Batch Operations</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px 14px' }}>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘K</kbd> <span>Command Palette</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘F</kbd> <span>Filter tracks in crate</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘A</kbd> <span>Select all in active view</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘C</kbd> / <kbd className="settings-kbd">⌘X</kbd> <span>Copy / Cut selection</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘V</kbd> <span>Paste items into folder</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">M</kbd> <span>Move selected tracks</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">R</kbd> <span>Resolve missing ISRCs</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">E</kbd> <span>Edit metadata / rename</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌘E</kbd> <span>Export &amp; backup library</span></div>
                      <div className="settings-shortcut-row"><kbd className="settings-kbd">⌫</kbd> <span>Delete selected items</span></div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="settings-footer">
          <div className="settings-footer-brand">
            FMSort Studio · Local Catalog Manager
          </div>
          <button
            type="button"
            className="settings-done-btn"
            onClick={onClose}
          >
            Done
          </button>
        </div>
      </div>
    </>
  );
};
