import React, { useState, useEffect } from 'react';
import {
  Share2,
  Copy,
  Check,
  ExternalLink,
  X,
  Music2,
  Disc,
  Radio,
  Globe,
  Loader2,
} from 'lucide-react';
import { CoverArt } from './CoverArt';
import { resolveShareLinksApi } from '../api';

export interface ShareTarget {
  type: 'track' | 'album' | 'artist';
  title: string;
  artist?: string;
  album?: string;
  isrc?: string;
  mb?: string;
  cover_url?: string;
  year?: number;
}

interface Props {
  target: ShareTarget | null;
  isOpen: boolean;
  onClose: () => void;
}

interface PlatformDef {
  id: string;
  name: string;
  badge: string;
  icon: React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>;
  getUrl: (t: ShareTarget) => string;
}

export const ShareModal: React.FC<Props> = ({ target, isOpen, onClose }) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [resolvedLinks, setResolvedLinks] = useState<Record<string, string>>({});
  const [isResolving, setIsResolving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    if (!isOpen || !target) {
      setResolvedLinks({});
      setIsResolving(false);
      return;
    }

    let isMounted = true;
    setIsResolving(true);

    resolveShareLinksApi({
      type: target.type,
      title: target.title,
      artist: target.artist,
      album: target.album,
      isrc: target.isrc,
      mb: target.mb,
    })
      .then(res => {
        if (!isMounted) return;
        setIsResolving(false);
        if (res) {
          const map: Record<string, string> = {};
          if (res.universal) map.universal = res.universal;
          if (res.spotify) map.spotify = res.spotify;
          if (res.apple) map.apple = res.apple;
          if (res.deezer) map.deezer = res.deezer;
          if (res.ytmusic) map.ytmusic = res.ytmusic;
          if (res.youtube) map.youtube = res.youtube;
          if (res.discogs) map.discogs = res.discogs;
          if (res.musicbrainz) map.musicbrainz = res.musicbrainz;
          setResolvedLinks(map);
        }
      })
      .catch(() => {
        if (isMounted) setIsResolving(false);
      });

    return () => {
      isMounted = false;
    };
  }, [isOpen, target]);

  if (!isOpen || !target) return null;

  const searchQuery = target.type === 'artist'
    ? target.title
    : `${target.artist || ''} ${target.title}`.trim();

  const formattedShareText = target.type === 'artist'
    ? target.title
    : target.type === 'album'
    ? `${target.artist ? `${target.artist} — ` : ''}${target.title}${target.year ? ` (${target.year})` : ''}`
    : `${target.artist ? `${target.artist} — ` : ''}${target.title}${target.album ? ` (${target.album})` : ''}`;

  const platforms: PlatformDef[] = [
    // Universal link (Songlink/Albumlink) is only applicable for tracks and albums, never artists
    ...(target.type !== 'artist'
      ? [
          {
            id: 'universal',
            name: target.type === 'album' ? 'Universal Link (Albumlink)' : 'Universal Link (Songlink)',
            badge: 'All Platforms',
            icon: Globe,
            getUrl: (t: ShareTarget) => {
              if (resolvedLinks.universal) return resolvedLinks.universal;
              if (t.mb && t.mb.startsWith('deezer-')) {
                const did = t.mb.replace('deezer-', '');
                return t.type === 'album' ? `https://album.link/d/${did}` : `https://song.link/d/${did}`;
              }
              return '';
            },
          },
        ]
      : []),
    {
      id: 'spotify',
      name: 'Spotify',
      badge: 'Streaming',
      icon: Radio,
      getUrl: () => resolvedLinks.spotify || `https://open.spotify.com/search/${encodeURIComponent(searchQuery)}`,
    },
    {
      id: 'apple',
      name: 'Apple Music',
      badge: 'Streaming',
      icon: Music2,
      getUrl: () => resolvedLinks.apple || `https://music.apple.com/search?term=${encodeURIComponent(searchQuery)}`,
    },
    {
      id: 'deezer',
      name: 'Deezer',
      badge: 'Streaming',
      icon: Music2,
      getUrl: t => {
        if (resolvedLinks.deezer) return resolvedLinks.deezer;
        if (t.mb && t.mb.startsWith('deezer-')) {
          const did = t.mb.replace('deezer-', '');
          return t.type === 'album' ? `https://www.deezer.com/album/${did}` : `https://www.deezer.com/track/${did}`;
        }
        return `https://www.deezer.com/search/${encodeURIComponent(searchQuery)}`;
      },
    },
    {
      id: 'ytmusic',
      name: 'YouTube Music',
      badge: 'Streaming',
      icon: Disc,
      getUrl: () => resolvedLinks.ytmusic || `https://music.youtube.com/search?q=${encodeURIComponent(searchQuery)}`,
    },
    {
      id: 'youtube',
      name: 'YouTube',
      badge: 'Video',
      icon: ExternalLink,
      getUrl: () => resolvedLinks.youtube || `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`,
    },
    {
      id: 'discogs',
      name: 'Discogs',
      badge: 'Catalog',
      icon: Disc,
      getUrl: t => {
        if (resolvedLinks.discogs) return resolvedLinks.discogs;
        if (t.mb && t.mb.startsWith('discogs-')) {
          const did = t.mb.replace('discogs-', '');
          return `https://www.discogs.com/release/${did}`;
        }
        return `https://www.discogs.com/search/?q=${encodeURIComponent(searchQuery)}&type=${t.type === 'artist' ? 'artist' : t.type === 'album' ? 'master' : 'release'}`;
      },
    },
    {
      id: 'musicbrainz',
      name: 'MusicBrainz',
      badge: 'Database',
      icon: Globe,
      getUrl: t => {
        if (resolvedLinks.musicbrainz) return resolvedLinks.musicbrainz;
        if (t.mb && /^[0-9a-f-]{36}$/i.test(t.mb)) {
          if (t.type === 'artist') return `https://musicbrainz.org/artist/${t.mb}`;
          if (t.type === 'album') return `https://musicbrainz.org/release/${t.mb}`;
          return `https://musicbrainz.org/recording/${t.mb}`;
        }
        return `https://musicbrainz.org/search?query=${encodeURIComponent(searchQuery)}&type=${t.type === 'artist' ? 'artist' : t.type === 'album' ? 'release' : 'recording'}`;
      },
    },
  ];

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 2000);
    } catch {
      // fallback
    }
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        const topUrl = target.type === 'artist'
          ? (resolvedLinks.spotify || resolvedLinks.apple || resolvedLinks.deezer || platforms[0]?.getUrl(target) || '')
          : (resolvedLinks.universal || platforms[0]?.getUrl(target) || '');
        await navigator.share({
          title: target.title,
          text: formattedShareText,
          url: topUrl,
        });
      } catch {}
    }
  };

  const canNativeShare = typeof navigator !== 'undefined' && Boolean(navigator.share);

  return (
    <>
      <div className="ov on share-modal-overlay" onClick={onClose} style={{ zIndex: 10000 }} />
      <div
        className="dlg on share-modal"
        role="dialog"
        aria-label="Share Release"
        style={{
          maxWidth: 520,
          width: '92vw',
          maxHeight: '85vh',
          display: 'flex',
          flexDirection: 'column',
          padding: 0,
          background: 'rgba(15, 15, 20, 0.98)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          borderRadius: 12,
          boxShadow: '0 20px 48px -8px rgba(0, 0, 0, 0.8), 0 0 0 1px rgba(255, 255, 255, 0.08)',
          overflow: 'hidden',
          zIndex: 10001,
        }}
      >
        {/* Item Preview Card (Directly at top of modal) */}
        <div
          style={{
            padding: '14px 18px',
            background: 'rgba(255, 255, 255, 0.03)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
            display: 'flex',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <CoverArt
            src={target.cover_url}
            alt={target.title}
            size={48}
            type={target.type === 'artist' ? 'artist' : 'album'}
            seed={target.album || target.title || target.artist}
            rounded={target.type === 'artist' ? 'full' : 6}
          />
          <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }}>
            <div style={{ fontSize: 13, fontWeight: 600, color: '#ffffff', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {target.title}
            </div>
            <div style={{ fontSize: 11.5, color: '#a1a1aa', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {target.artist || (target.type === 'artist' ? 'Artist' : '')} {target.album && target.album !== target.title ? `· ${target.album}` : ''}
            </div>
            {target.isrc && target.isrc !== '—' && (
              <div style={{ fontSize: 10, color: '#71717a', fontFamily: 'var(--font-mono, monospace)', marginTop: 2 }}>
                ISRC: {target.isrc}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
            <button
              type="button"
              onClick={() => handleCopy('text', formattedShareText)}
              style={{
                padding: '6px 10px',
                fontSize: 11,
                fontWeight: 500,
                background: 'rgba(255, 255, 255, 0.08)',
                border: '1px solid rgba(255, 255, 255, 0.15)',
                borderRadius: 6,
                color: '#ffffff',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                cursor: 'pointer',
              }}
              title="Copy Title and Artist info"
            >
              {copiedId === 'text' ? <Check size={12} style={{ color: '#22c55e' }} /> : <Copy size={12} />}
              <span>{copiedId === 'text' ? 'Copied' : 'Copy Text'}</span>
            </button>
            <button
              type="button"
              className="settings-close-btn"
              onClick={onClose}
              title="Close (Esc)"
              style={{ padding: 4 }}
            >
              <X size={15} />
            </button>
          </div>
        </div>

        {/* Platforms List */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '10px 18px',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {platforms.map(p => {
            const resolvedUrl = resolvedLinks[p.id];
            const url = resolvedUrl || p.getUrl(target);
            const isCopied = copiedId === p.id;
            const isDirect = Boolean(resolvedUrl && !resolvedUrl.includes('/search'));
            const isPending = !url;

            return (
              <div
                key={p.id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  background: 'rgba(255, 255, 255, 0.03)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                  borderRadius: 8,
                  gap: 10,
                  transition: 'background 0.15s ease',
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 12.5, fontWeight: 500, color: '#f4f4f5' }}>{p.name}</span>
                      <span
                        style={{
                          fontSize: 9,
                          fontWeight: 600,
                          padding: '1px 5px',
                          borderRadius: 3,
                          background: 'rgba(255, 255, 255, 0.08)',
                          color: '#a1a1aa',
                          letterSpacing: '0.2px',
                        }}
                      >
                        {p.badge}
                      </span>
                      {isDirect && (
                        <span
                          style={{
                            fontSize: 9,
                            fontWeight: 600,
                            padding: '1px 5px',
                            borderRadius: 3,
                            background: 'rgba(34, 197, 94, 0.15)',
                            border: '1px solid rgba(34, 197, 94, 0.3)',
                            color: '#86efac',
                            letterSpacing: '0.2px',
                          }}
                          title="Direct link to item"
                        >
                          Direct
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontSize: 10,
                        color: isPending ? '#71717a' : '#71717a',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        maxWidth: 280,
                        fontStyle: isPending ? 'italic' : 'normal',
                      }}
                    >
                      {url || (isResolving ? 'Resolving smart link...' : 'Requires verified streaming match')}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                  <button
                    type="button"
                    disabled={!url}
                    onClick={() => url && handleCopy(p.id, url)}
                    style={{
                      padding: '5px 9px',
                      fontSize: 11,
                      fontWeight: 500,
                      background: isCopied ? 'rgba(34, 197, 94, 0.18)' : 'rgba(255, 255, 255, 0.07)',
                      border: `1px solid ${isCopied ? 'rgba(34, 197, 94, 0.4)' : 'rgba(255, 255, 255, 0.14)'}`,
                      borderRadius: 6,
                      color: isCopied ? '#86efac' : '#f4f4f5',
                      cursor: url ? 'pointer' : 'not-allowed',
                      opacity: url ? 1 : 0.5,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                      transition: 'all 0.15s ease',
                    }}
                    title={url ? `Copy ${p.name} Link` : 'Link not yet available'}
                  >
                    {isCopied ? <Check size={12} /> : <Copy size={12} />}
                    <span>{isCopied ? 'Copied' : 'Copy Link'}</span>
                  </button>

                  {url ? (
                    <a
                      href={url}
                      target="_blank"
                      rel="noreferrer"
                      style={{
                        padding: '5px 8px',
                        fontSize: 11,
                        background: 'rgba(255, 255, 255, 0.04)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: 6,
                        color: '#a1a1aa',
                        display: 'flex',
                        alignItems: 'center',
                        textDecoration: 'none',
                      }}
                      title={`Open in ${p.name}`}
                    >
                      <ExternalLink size={12} />
                    </a>
                  ) : (
                    <div
                      style={{
                        padding: '5px 8px',
                        fontSize: 11,
                        background: 'rgba(255, 255, 255, 0.02)',
                        border: '1px solid rgba(255, 255, 255, 0.05)',
                        borderRadius: 6,
                        color: '#52525b',
                        display: 'flex',
                        alignItems: 'center',
                        cursor: 'not-allowed',
                      }}
                    >
                      <ExternalLink size={12} />
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '12px 18px',
            borderTop: '1px solid rgba(255, 255, 255, 0.08)',
            background: 'rgba(255, 255, 255, 0.02)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {canNativeShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                style={{
                  padding: '6px 12px',
                  fontSize: 11.5,
                  fontWeight: 500,
                  background: 'rgba(255, 255, 255, 0.08)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  borderRadius: 6,
                  color: '#ffffff',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Share2 size={13} />
                <span>Share via System...</span>
              </button>
            )}
            {isResolving ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#a1a1aa' }}>
                <Loader2 size={12} className="spin" />
                <span>Resolving direct links...</span>
              </div>
            ) : (
              !canNativeShare && (
                <div style={{ fontSize: 11, color: '#71717a' }}>
                  One-click direct links to popular platforms
                </div>
              )
            )}
          </div>

          <button
            type="button"
            className="settings-done-btn"
            onClick={onClose}
            style={{ padding: '6px 16px', fontSize: 12 }}
          >
            Done
          </button>
        </div>
      </div>
    </>
  );
};
