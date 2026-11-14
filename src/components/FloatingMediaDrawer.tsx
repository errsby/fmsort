import React, { useState, useEffect } from 'react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  X,
  Radio,
  Loader2,
} from 'lucide-react';
import { playerService, type PlayerState } from '../services/playerService';
import { CoverArt } from './CoverArt';
import type { DeezerSession } from '../types';

interface Props {
  deezerSession?: DeezerSession | null;
}

function formatTime(seconds: number): string {
  if (isNaN(seconds) || seconds <= 0) return '0:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${mins}:${secs < 10 ? '0' : ''}${secs}`;
}

export const FloatingMediaDrawer: React.FC<Props> = ({ deezerSession }) => {
  const [playerState, setPlayerState] = useState<PlayerState>(playerService.getState());
  const [isHovered, setIsHovered] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubValue, setScrubValue] = useState(0);

  useEffect(() => {
    const unsub = playerService.subscribe(s => {
      setPlayerState(s);
    });
    return unsub;
  }, []);

  // Show floating drawer when music is actively playing, loading, or paused during active session
  const isActivelyActive = Boolean(playerState.currentTrack && (playerState.isPlaying || playerState.isLoading || playerState.currentTime > 0));
  if (!isActivelyActive) return null;

  const track = playerState.currentTrack;
  if (!track) return null;

  const currentDisplayTime = isScrubbing ? scrubValue : playerState.currentTime;
  const progressPercent = playerState.duration > 0
    ? (currentDisplayTime / playerState.duration) * 100
    : 0;

  const handleSeekChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = parseFloat(e.target.value);
    setScrubValue(val);
  };

  const handleSeekCommit = () => {
    playerService.seek(scrubValue);
    setIsScrubbing(false);
  };

  const tier = deezerSession?.user?.subscriptionType || 'HiFi';

  return (
    <div
      className="floating-media-drawer"
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      style={{
        position: 'fixed',
        bottom: 24,
        left: '50%',
        transform: 'translateX(-50%)',
        zIndex: 9999,
        background: 'rgba(18, 18, 22, 0.94)',
        backdropFilter: 'blur(20px) saturate(180%)',
        WebkitBackdropFilter: 'blur(20px) saturate(180%)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        borderRadius: 14,
        boxShadow: '0 20px 48px -8px rgba(0, 0, 0, 0.65), 0 0 0 1px rgba(255, 255, 255, 0.05)',
        padding: '10px 16px',
        display: 'flex',
        alignItems: 'center',
        gap: 16,
        maxWidth: 720,
        width: 'calc(100vw - 48px)',
        animation: 'slideUpDrawer 0.24s cubic-bezier(0.16, 1, 0.3, 1)',
      }}
    >
      <style>{`
        @keyframes slideUpDrawer {
          from {
            opacity: 0;
            transform: translate(-50%, 20px);
          }
          to {
            opacity: 1;
            transform: translate(-50%, 0);
          }
        }
        .mc-btn {
          background: transparent;
          border: none;
          color: #d4d4d8;
          cursor: pointer;
          padding: 6px;
          border-radius: 6px;
          display: flex;
          align-items: center;
          justify-content: center;
          transition: all 0.15s ease;
        }
        .mc-btn:hover {
          color: #ffffff;
          background: rgba(255, 255, 255, 0.08);
        }
        .mc-scrubber {
          -webkit-appearance: none;
          appearance: none;
          width: 100%;
          height: 4px;
          border-radius: 2px;
          background: rgba(255, 255, 255, 0.18);
          outline: none;
          cursor: pointer;
          transition: height 0.15s ease;
        }
        .mc-scrubber:hover {
          height: 6px;
        }
        .mc-scrubber::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 12px;
          height: 12px;
          border-radius: 50%;
          background: #ffffff;
          cursor: pointer;
          box-shadow: 0 0 4px rgba(0,0,0,0.5);
          transition: transform 0.1s ease;
        }
        .mc-scrubber::-webkit-slider-thumb:hover {
          transform: scale(1.2);
        }
      `}</style>

      {/* Left: Track Information */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 180, maxWidth: 240 }}>
        <div style={{ position: 'relative', width: 42, height: 42, flexShrink: 0 }}>
          <CoverArt
            src={track.cover_url}
            alt={track.t}
            size={42}
            type="album"
            seed={track.al || track.t}
            rounded={6}
          />
          {playerState.isPlaying && (
            <div
              style={{
                position: 'absolute',
                bottom: 2,
                right: 2,
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: '#10b981',
                boxShadow: '0 0 6px #10b981',
              }}
            />
          )}
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', minWidth: 0 }}>
          <span
            style={{
              fontSize: 13,
              fontWeight: 600,
              color: '#f4f4f5',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={track.t}
          >
            {track.t}
          </span>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <span
              style={{
                fontSize: 11,
                color: '#a1a1aa',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
              title={track.a}
            >
              {track.a}
            </span>
            <span
              style={{
                fontSize: 9,
                fontWeight: 700,
                textTransform: 'uppercase',
                padding: '1px 5px',
                borderRadius: 4,
                background: 'rgba(16, 185, 129, 0.16)',
                color: '#34d399',
                border: '1px solid rgba(16, 185, 129, 0.28)',
                letterSpacing: 0.5,
                flexShrink: 0,
              }}
            >
              {tier}
            </span>
          </div>
        </div>
      </div>

      {/* Center: Controls & Scrubber Bar */}
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', flex: 1, gap: 4 }}>
        {/* Buttons */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            className="mc-btn"
            onClick={() => playerService.prev()}
            title="Previous track"
          >
            <SkipBack size={15} />
          </button>

          <button
            type="button"
            className="mc-btn"
            onClick={() => playerService.togglePlayPause()}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              background: '#f4f4f5',
              color: '#18181b',
              padding: 0,
            }}
            title={playerState.isPlaying ? 'Pause' : 'Play'}
          >
            {playerState.isLoading ? (
              <Loader2 size={16} className="animate-spin" />
            ) : playerState.isPlaying ? (
              <Pause size={16} fill="currentColor" />
            ) : (
              <Play size={16} fill="currentColor" style={{ marginLeft: 2 }} />
            )}
          </button>

          <button
            type="button"
            className="mc-btn"
            onClick={() => playerService.next()}
            title="Next track"
          >
            <SkipForward size={15} />
          </button>
        </div>

        {/* Progress Scrubber */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, width: '100%' }}>
          <span style={{ fontSize: 10, color: '#71717a', minWidth: 28, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
            {formatTime(currentDisplayTime)}
          </span>

          <div style={{ position: 'relative', flex: 1, display: 'flex', alignItems: 'center' }}>
            <input
              type="range"
              className="mc-scrubber"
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
              style={{
                background: `linear-gradient(to right, #34d399 0%, #34d399 ${progressPercent}%, rgba(255,255,255,0.18) ${progressPercent}%, rgba(255,255,255,0.18) 100%)`,
              }}
            />
          </div>

          <span style={{ fontSize: 10, color: '#71717a', minWidth: 28, textAlign: 'left', fontVariantNumeric: 'tabular-nums' }}>
            {formatTime(playerState.duration)}
          </span>
        </div>
      </div>

      {/* Right: Volume & Dismiss Button */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 100, justifyContent: 'flex-end' }}>
        <button
          type="button"
          className="mc-btn"
          onClick={() => playerService.toggleMute()}
          title={playerState.isMuted ? 'Unmute' : 'Mute'}
        >
          {playerState.isMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>

        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={playerState.isMuted ? 0 : playerState.volume}
          onChange={e => playerService.setVolume(parseFloat(e.target.value))}
          style={{ width: 60, height: 4, cursor: 'pointer', accentColor: '#34d399' }}
          title={`Volume: ${Math.round((playerState.isMuted ? 0 : playerState.volume) * 100)}%`}
        />

        <div style={{ width: 1, height: 16, background: 'rgba(255,255,255,0.12)', margin: '0 4px' }} />

        {/* Close/Stop button to dismiss the drawer completely */}
        <button
          type="button"
          className="mc-btn"
          onClick={() => playerService.stop()}
          style={{ color: '#a1a1aa' }}
          title="Stop playback & dismiss player"
        >
          <X size={15} />
        </button>
      </div>
    </div>
  );
};
