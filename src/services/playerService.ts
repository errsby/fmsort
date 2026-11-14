import type { Track } from '../types';
import { API_BASE } from '../api';

export interface PlayerState {
  currentTrack: Track | null;
  deezerTrackId: number | string | null;
  isPlaying: boolean;
  isLoading: boolean;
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

  private state: PlayerState = {
    currentTrack: null,
    deezerTrackId: null,
    isPlaying: false,
    isLoading: false,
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
      console.warn('[PlayerService audio error]', e);
      this.state.isPlaying = false;
      this.state.isLoading = false;
      this.state.error = 'Failed to load audio stream';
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

    if (userArl) this.arl = userArl;
    if (playlist && playlist.length > 0) {
      this.state.playlist = playlist;
    } else if (this.state.playlist.length === 0) {
      this.state.playlist = [track];
    }

    this.state.currentTrack = track;
    this.state.isLoading = true;
    this.state.error = null;
    this.state.currentTime = 0;
    this.state.duration = track.len || 0;
    this.notify();

    try {
      let streamUrl = '';

      if (track.mb && track.mb.startsWith('deezer-')) {
        const dzId = track.mb.replace('deezer-', '');
        this.state.deezerTrackId = dzId;
        const arlParam = this.arl ? `?arl=${encodeURIComponent(this.arl)}` : '';
        streamUrl = `${API_BASE}/deezer/stream/${dzId}${arlParam}`;
      } else {
        const params = new URLSearchParams({
          title: track.t || '',
          artist: track.a || '',
          isrc: track.isrc || '',
        });
        if (this.arl) params.set('arl', this.arl);
        streamUrl = `${API_BASE}/deezer/stream/resolve?${params.toString()}`;
      }

      this.audio.pause();
      this.audio.src = streamUrl;

      await this.audio.play();
      this.state.isPlaying = true;
      this.state.isLoading = false;
      this.notify();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        // If user changed tracks or playback was superseded, cleanly ignore
        return;
      }
      console.warn('[playTrack error]', err);
      this.state.isLoading = false;
      this.state.isPlaying = false;
      this.state.error = err?.message || 'Playback failed';
      this.notify();
    }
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
    if (idx >= 0 && idx + 1 < list.length) {
      this.playTrack(list[idx + 1], list, this.arl);
    } else if (list.length > 0) {
      // Loop back to first track
      this.playTrack(list[0], list, this.arl);
    }
  }

  public prev() {
    const list = this.state.playlist;
    if (!list || list.length === 0 || !this.state.currentTrack) return;
    const idx = list.findIndex(t => t.id === this.state.currentTrack?.id);
    if (idx > 0) {
      this.playTrack(list[idx - 1], list, this.arl);
    } else if (list.length > 0) {
      this.playTrack(list[list.length - 1], list, this.arl);
    }
  }

  public stop() {
    if (this.audio) {
      this.audio.pause();
      this.audio.src = '';
    }
    this.state.currentTrack = null;
    this.state.deezerTrackId = null;
    this.state.isPlaying = false;
    this.state.isLoading = false;
    this.state.currentTime = 0;
    this.state.duration = 0;
    this.notify();
  }
}

export const playerService = new PlayerService();
