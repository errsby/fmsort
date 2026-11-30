import type { Track } from '../types';
import {
  API_BASE,
  getDeezerTrackPreviewUrl,
  isBackendAvailable,
  resolveDeezerTrack,
} from '../api';

export interface PlayerState {
  currentTrack: Track | null;
  deezerTrackId: number | string | null;
  isPlaying: boolean;
  isLoading: boolean;
  isPreviewOnly: boolean;
  currentTime: number;
  duration: number;
  volume: number;
  isMuted: boolean;
  playlist: Track[];
  error: string | null;
}

type Listener = (state: PlayerState) => void;

class PlayerService {
  private audio: HTMLAudioElement | null = null;
  private listeners: Set<Listener> = new Set();
  private arl: string = '';
  private prewarmTimer: any = null;
  private playRequestSeq = 0;

  private state: PlayerState = {
    currentTrack: null,
    deezerTrackId: null,
    isPlaying: false,
    isLoading: false,
    isPreviewOnly: false,
    currentTime: 0,
    duration: 0,
    volume: 1,
    isMuted: false,
    playlist: [],
    error: null,
  };

  constructor() {
    if (typeof window !== 'undefined') {
      this.audio = new Audio();
      this.setupAudioListeners();
      const savedVol = localStorage.getItem('fmsort_player_volume');
      if (savedVol !== null) {
        const v = parseFloat(savedVol);
        if (!isNaN(v) && v >= 0 && v <= 1) {
          this.state.volume = v;
          if (this.audio) this.audio.volume = v;
        }
      }
    }
  }

  public setArl(arl: string) {
    this.arl = arl;
  }

  private setupAudioListeners() {
    if (!this.audio) return;

    this.audio.addEventListener('play', () => {
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.notify();
    });

    this.audio.addEventListener('pause', () => {
      this.state.isPlaying = false;
      this.notify();
    });

    this.audio.addEventListener('timeupdate', () => {
      if (!this.audio) return;
      this.state.currentTime = this.audio.currentTime || 0;
      this.state.duration = this.audio.duration || this.state.duration || 0;
      this.notify();
    });

    this.audio.addEventListener('loadedmetadata', () => {
      if (!this.audio) return;
      this.state.duration = this.audio.duration || 0;
      this.notify();
    });

    this.audio.addEventListener('durationchange', () => {
      if (!this.audio) return;
      if (this.audio.duration && !isNaN(this.audio.duration) && isFinite(this.audio.duration)) {
        this.state.duration = this.audio.duration;
        this.notify();
      }
    });

    this.audio.addEventListener('waiting', () => {
      this.state.isLoading = true;
      this.notify();
    });

    this.audio.addEventListener('canplay', () => {
      this.state.isLoading = false;
      this.notify();
    });

    this.audio.addEventListener('ended', () => {
      this.state.isPlaying = false;
      this.notify();
      this.next();
    });

    this.audio.addEventListener('error', (e) => {
      const mediaErr = this.audio?.error;
      const code = mediaErr?.code;
      const msg = mediaErr?.message || '';
      const detailed = code
        ? `Audio error ${code}${msg ? `: ${msg}` : ''}`
        : 'Failed to load audio stream';
      console.warn('[PlayerService audio error]', detailed, 'src:', this.audio?.currentSrc, e);
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.state.error = detailed;
      this.notify();
    });
  }

  public getState(): PlayerState {
    return { ...this.state };
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify() {
    const s = this.getState();
    this.listeners.forEach(fn => {
      try {
        fn(s);
      } catch (err) {
        console.error('[PlayerService listener error]', err);
      }
    });
  }

  public async playTrack(track: Track, playlist?: Track[], userArl?: string) {
    if (!this.audio) return;

    const reqSeq = ++this.playRequestSeq;

    if (userArl !== undefined) this.arl = userArl;
    if (playlist && playlist.length > 0) {
      this.state.playlist = playlist;
    } else if (this.state.playlist.length === 0) {
      this.state.playlist = [track];
    }

    const backendReady = await isBackendAvailable();
    if (reqSeq !== this.playRequestSeq) return;

    const isPreview = !backendReady || !this.arl;

    this.state.currentTrack = track;
    this.state.isLoading = true;
    this.state.isPreviewOnly = isPreview;
    this.state.error = null;
    this.state.currentTime = 0;
    this.state.duration = !isPreview ? (track.len || 0) : 30;
    this.notify();

    try {
      let dzId: string | number | null = null;

      if (track.mb && track.mb.startsWith('deezer-')) {
        dzId = track.mb.replace('deezer-', '');
      } else {
        const resolvedId = await resolveDeezerTrack(
          track.t || '',
          track.a || '',
          track.isrc || '',
          track.id > 0 ? track.id : undefined
        );
        if (reqSeq !== this.playRequestSeq) return;
        if (resolvedId) {
          dzId = resolvedId;
          track.mb = `deezer-${dzId}`;
        }
      }

      if (!dzId) {
        throw new Error(`Track "${track.t}" by ${track.a} not available on Deezer`);
      }

      this.state.deezerTrackId = dzId;

      let streamUrl = '';
      if (backendReady) {
        const arlParam = this.arl ? `?arl=${encodeURIComponent(this.arl)}` : '';
        streamUrl = `${API_BASE}/deezer/stream/${dzId}${arlParam}`;
      } else {
        const previewUrl = await getDeezerTrackPreviewUrl(dzId);
        if (reqSeq !== this.playRequestSeq) return;
        if (!previewUrl) {
          throw new Error(`No 30s preview available on Deezer for "${track.t}"`);
        }
        streamUrl = previewUrl;
      }

      this.audio.pause();
      this.audio.src = streamUrl;
      this.audio.load();

      await this.audio.play();
      if (reqSeq !== this.playRequestSeq) return;
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.notify();

      // Trigger automatic background pre-warm of the next track in the playlist
      this.prewarmNextInPlaylist();
    } catch (err: any) {
      if (reqSeq !== this.playRequestSeq || err?.name === 'AbortError') {
        return;
      }
      console.warn('[playTrack error]', err);
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.state.error = err?.message || 'Playback failed';
      this.notify();
    }
  }

  /**
   * Pre-warms the next track in the current playlist in the background.
   * Gives current track playback priority before firing network requests.
   */
  public prewarmNextInPlaylist() {
    if (this.prewarmTimer) clearTimeout(this.prewarmTimer);
    this.prewarmTimer = setTimeout(() => {
      const list = this.state.playlist;
      if (!list || list.length === 0 || !this.state.currentTrack) return;
      const idx = list.findIndex(t => t.id === this.state.currentTrack?.id);
      if (idx >= 0 && idx + 1 < list.length) {
        const nextTrack = list[idx + 1];
        if (nextTrack) this.prewarmTrack(nextTrack);
      }
    }, 1500);
  }

  /**
   * Resolves and buffers a track in the background for zero-latency start.
   */
  public async prewarmTrack(track: Track) {
    if (!track) return;
    try {
      let dzId = track.mb && track.mb.startsWith('deezer-') ? track.mb.replace('deezer-', '') : null;
      if (!dzId) {
        const resolvedId = await resolveDeezerTrack(
          track.t || '',
          track.a || '',
          track.isrc || '',
          track.id > 0 ? track.id : undefined
        );
        if (resolvedId) {
          dzId = String(resolvedId);
          track.mb = `deezer-${dzId}`;
        }
      }

      if (dzId && (await isBackendAvailable())) {
        const arlParam = this.arl ? `?arl=${encodeURIComponent(this.arl)}` : '';
        fetch(`${API_BASE}/deezer/prewarm/${dzId}${arlParam}`).catch(() => {});
      }
    } catch {}
  }

  public togglePlayPause() {
    if (!this.audio) return;
    if (!this.state.currentTrack) return;

    if (this.state.isPlaying) {
      this.audio.pause();
    } else {
      this.audio.play().catch(e => console.warn('[Resume error]', e));
    }
  }

  public pause() {
    if (this.audio && this.state.isPlaying) {
      this.audio.pause();
    }
  }

  public resume() {
    if (this.audio && !this.state.isPlaying && this.state.currentTrack) {
      this.audio.play().catch(e => console.warn('[Resume error]', e));
    }
  }

  public seek(seconds: number) {
    if (!this.audio) return;
    const clamped = Math.max(0, Math.min(seconds, this.state.duration || 9999));
    this.audio.currentTime = clamped;
    this.state.currentTime = clamped;
    this.notify();
  }

  public setVolume(volume: number) {
    if (!this.audio) return;
    const clamped = Math.max(0, Math.min(volume, 1));
    this.audio.volume = clamped;
    this.state.volume = clamped;
    this.state.isMuted = clamped === 0;
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('fmsort_player_volume', String(clamped));
    }
    this.notify();
  }

  public toggleMute() {
    if (!this.audio) return;
    if (this.state.isMuted) {
      const restore = this.state.volume || 0.7;
      this.audio.volume = restore;
      this.state.isMuted = false;
    } else {
      this.audio.volume = 0;
      this.state.isMuted = true;
    }
    this.notify();
  }

  public next() {
    const list = this.state.playlist;
    if (!list || list.length === 0 || !this.state.currentTrack) return;
    const idx = list.findIndex(t => t.id === this.state.currentTrack?.id);
    if (idx >= 0 && idx + 1 < list.length && list[idx + 1]) {
      this.playTrack(list[idx + 1]!, list, this.arl);
    } else if (list.length > 0 && list[0]) {
      // Loop back to first track
      this.playTrack(list[0], list, this.arl);
    }
  }

  public prev() {
    const list = this.state.playlist;
    if (!list || list.length === 0 || !this.state.currentTrack) return;
    const idx = list.findIndex(t => t.id === this.state.currentTrack?.id);
    if (idx > 0 && list[idx - 1]) {
      this.playTrack(list[idx - 1]!, list, this.arl);
    } else if (list.length > 0 && list[list.length - 1]) {
      this.playTrack(list[list.length - 1]!, list, this.arl);
    }
  }

  public stop() {
    ++this.playRequestSeq;
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
    }
    this.state.currentTrack = null;
    this.state.deezerTrackId = null;
    this.state.isPlaying = false;
    this.state.isLoading = false;
    this.state.isPreviewOnly = false;
    this.state.currentTime = 0;
    this.state.duration = 0;
    this.notify();
  }
}

export const playerService = new PlayerService();
