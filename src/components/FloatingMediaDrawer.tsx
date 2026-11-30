import React, { useState, useEffect, useRef } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  Loader2,
} from 'lucide-react';
import { playerService, type PlayerState } from '../services/playerService';
import { CoverArt } from './CoverArt';
import type { DeezerSession, Track } from '../types';

interface Props {
  deezerSession?: DeezerSession | null;
  onJumpToAlbum?: (track: Track) => void;
  onNavigateToArtist?: (artist: string) => void;
  onActiveChange?: (active: boolean, width: number) => void;
}

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export const FloatingMediaDrawer: React.FC<Props> = ({
  deezerSession,
  onJumpToAlbum,
  onNavigateToArtist,
  onActiveChange,
}) => {
  const [playerState, setPlayerState] = useState<PlayerState>(playerService.getState());
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubValue, setScrubValue] = useState(0);
  const drawerRef = useRef<HTMLDivElement>(null);
  const lastTrackRef = useRef(playerState.currentTrack);

  useEffect(() => {
    const unsub = playerService.subscribe(s => {
      setPlayerState(s);
      if (s.currentTrack) {
        lastTrackRef.current = s.currentTrack;
      } else if (!s.isPlaying && s.currentTime === 0) {
        lastTrackRef.current = null;
      }
    });
    return unsub;
  }, []);

  // Active status: drawer expands when music is playing, loading, paused, or errored
  const isActivelyActive = Boolean(
    (playerState.currentTrack || lastTrackRef.current) &&
    (playerState.isPlaying || playerState.isLoading || playerState.currentTime > 0 || playerState.error)
  );

  // Notify parent of active state and drawer content dimensions for synchronized UI scaling
  useEffect(() => {
    if (!drawerRef.current) return;
    const contentEl = drawerRef.current.querySelector<HTMLElement>('.floating-media-drawer-content');
    if (!contentEl) return;

    const measureAndReport = () => {
      if (isActivelyActive) {
        const rect = contentEl.getBoundingClientRect();
        const width = rect.width;
        onActiveChange?.(true, width);
      } else {
        onActiveChange?.(false, 0);
      }
    };

    measureAndReport();

    const ro = new ResizeObserver(() => {
      measureAndReport();
    });
    ro.observe(contentEl);

    return () => ro.disconnect();
  }, [isActivelyActive, onActiveChange]);

  const track = playerState.currentTrack || lastTrackRef.current;
  const currentDisplayTime = isScrubbing ? scrubValue : playerState.currentTime;
  const progressPercent = playerState.duration > 0
    ? Math.min(100, Math.max(0, (currentDisplayTime / playerState.duration) * 100))
    : 0;

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setScrubValue(val);
  };

  const handleSeekCommit = () => {
    playerService.seek(scrubValue);
    setIsScrubbing(false);
  };

  const tier =
    deezerSession?.isLinked && !playerState.isPreviewOnly
      ? (deezerSession?.user?.subscriptionType || 'HiFi')
      : 'Preview';
  const volumePercent = Math.round((playerState.isMuted ? 0 : playerState.volume) * 100);

  return (
    <div
      ref={drawerRef}
      className={`floating-media-drawer-dock ${isActivelyActive ? 'is-active' : 'is-inactive'}`}
      role="region"
      aria-label="Media Player"
    >
      <div className="floating-media-drawer-content">
        {/* Left: Cover Art & Track Metadata */}
        <div className="fmd-left">
          <div
            className="fmd-art-wrap is-clickable"
            onClick={() => track && onJumpToAlbum?.(track)}
            title={track ? `Jump to album "${track.al || track.t}"` : undefined}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                if (track) onJumpToAlbum?.(track);
              }
            }}
          >
            <CoverArt
              src={track?.cover_url}
              alt={track?.t || 'Track'}
              size={28}
              type="album"
              seed={track?.al || track?.t || ''}
              rounded={5}
            />
            {playerState.isPlaying && <div className="fmd-live-dot" />}
          </div>
          <div className="fmd-meta">
            <span
              className="fmd-title is-clickable"
              title={track ? `Jump to album "${track.al || track.t}"` : ''}
              onClick={() => track && onJumpToAlbum?.(track)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  if (track) onJumpToAlbum?.(track);
                }
              }}
            >
              {track?.t || 'Unknown Title'}
            </span>
            <div className="fmd-sub">
              <span
                className="fmd-artist"
                title={track?.a ? `Go to ${track.a}` : ''}
                style={{ cursor: track?.a ? 'pointer' : 'default' }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (track?.a) onNavigateToArtist?.(track.a);
                }}
              >
                {track?.a || 'Unknown Artist'}
              </span>
              {playerState.error ? (
                <span className="fmd-error-badge" title={playerState.error}>
                  Error
                </span>
              ) : (
                <span className="fmd-tier-badge">
                  {tier}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Center: Controls & Scrubber (Pixel-Perfect Alignment) */}
        <div className="fmd-center">
          <div className="fmd-btn-row">
            <button
              type="button"
              className="fmd-btn"
              onClick={() => playerService.prev()}
              title="Previous track"
            >
              <SkipBack size={13} />
            </button>

            <button
              type="button"
              className="fmd-btn fmd-play-btn"
              onClick={() => playerService.togglePlayPause()}
              title={playerState.isPlaying ? 'Pause' : 'Play'}
            >
              {playerState.isLoading ? (
                <Loader2 size={13} className="animate-spin" />
              ) : playerState.isPlaying ? (
                <Pause size={13} fill="currentColor" />
              ) : (
                <Play size={13} fill="currentColor" style={{ marginLeft: 1 }} />
              )}
            </button>

            <button
              type="button"
              className="fmd-btn"
              onClick={() => playerService.next()}
              title="Next track"
            >
              <SkipForward size={13} />
            </button>
          </div>

          {/* Scrubber with Centered Overlay Dot */}
          <div className="fmd-scrubber-group">
            <span className="fmd-time">
              {formatTime(currentDisplayTime)}
            </span>

            {/* Pixel-perfect track container */}
            <div className="mc-scrubber-track-container">
              {/* Rail */}
              <div className="mc-scrubber-rail" />
              {/* Neutral Track Fill */}
              <div
                className="mc-scrubber-fill"
                style={{ width: `${progressPercent}%` }}
              />
              {/* Centerline-Aligned White Dot */}
              <div
                className="mc-scrubber-thumb"
                style={{ left: `${progressPercent}%` }}
              />
              {/* Invisible native range input on top */}
              <input
                type="range"
                className="mc-scrubber-range-input"
                min={0}
                max={playerState.duration || 100}
                step={0.5}
                value={currentDisplayTime}
                onMouseDown={() => {
                  setIsScrubbing(true);
                  setScrubValue(playerState.currentTime);
                }}
                onChange={handleSeekChange}
                onMouseUp={handleSeekCommit}
                onTouchEnd={handleSeekCommit}
                title={`Seek: ${formatTime(currentDisplayTime)} / ${formatTime(playerState.duration)}`}
              />
            </div>

            <span className="fmd-time">
              {formatTime(playerState.duration)}
            </span>
          </div>
        </div>

        {/* Right: Volume & Dismiss Button */}
        <div className="fmd-right">
          <button
            type="button"
            className="fmd-btn"
            onClick={() => playerService.toggleMute()}
            title={playerState.isMuted ? 'Unmute' : 'Mute'}
          >
            {playerState.isMuted ? <VolumeX size={13} /> : <Volume2 size={13} />}
          </button>

          {/* Neutral Volume Track */}
          <div className="mc-vol-track-container" title={`Volume: ${volumePercent}%`}>
            <div className="mc-vol-rail" />
            <div
              className="mc-vol-fill"
              style={{ width: `${volumePercent}%` }}
            />
            <input
              type="range"
              className="mc-vol-range-input"
              min={0}
              max={1}
              step={0.05}
              value={playerState.isMuted ? 0 : playerState.volume}
              onChange={e => playerService.setVolume(parseFloat(e.target.value))}
            />
          </div>
        </div>
      </div>
    </div>
  );
};
