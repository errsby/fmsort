import React, { useState, useEffect, useRef } from 'react';
import type { LibraryNode, DeezerSession } from '../types';
import { getAllNodes, findNodePath } from '../utils';
import { CoverArt } from './CoverArt';
import {
  Radio,
  KeyRound,
  Unlink,
  Compass,
  Folder,
  Disc,
  Music,
  User,
  Search,
  Loader2,
  Sparkles,
} from 'lucide-react';
import {
  searchDiscover,
  type DiscoverArtistSummary,
  type DiscoverReleaseSummary,
  type DiscoverTrackSummary,
} from '../api';

export type DiscoverItem =
  | {
      kind: 'discover-artist';
      id: number;
      name: string;
      thumb: string;
      nbAlbum: number;
    }
  | {
      kind: 'discover-album';
      id: number;
      title: string;
      artist: string;
      year: number;
      thumb: string;
      trackCount: number;
    }
  | {
      kind: 'discover-track';
      id: number;
      title: string;
      artist: string;
      album: string;
      duration: number;
      cover: string;
      preview: string;
      isrc?: string;
      year?: number;
      albumId?: number;
      artistId?: number;
    };

interface Props {
  isOpen: boolean;
  onClose: () => void;
  allTreeNodes: LibraryNode[];
  onSelectNode: (node: LibraryNode) => void;
  onSelectDiscoverItem?: (item: DiscoverItem) => void;
  deezerSession?: DeezerSession | null;
  onLinkArl?: (arl: string) => void;
  onUnlinkDeezer?: () => void;
  initialMode?: 'library' | 'discover';
  disableDiscovery?: boolean;
}

type PaletteCommandItem =
  | {
      kind: 'command';
      id: string;
      title: string;
      subtitle: string;
      badge?: string;
      icon: React.ReactNode;
      onSelect: () => void;
    }
  | {
      kind: 'node';
      node: LibraryNode;
    };

function fmtTrackDuration(sec: number): string {
  if (!sec || isNaN(sec)) return '0:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const CommandPaletteModal: React.FC<Props> = ({
  isOpen,
  onClose,
  allTreeNodes,
  onSelectNode,
  onSelectDiscoverItem,
  deezerSession,
  onLinkArl,
  onUnlinkDeezer,
  initialMode = 'library',
  disableDiscovery = false,
}) => {
  const effectiveInitialMode = disableDiscovery ? 'library' : initialMode;
  const [mode, setMode] = useState<'library' | 'discover'>(effectiveInitialMode);
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const [isSearching, setIsSearching] = useState(false);
  const [discoverResults, setDiscoverResults] = useState<{
    artists: DiscoverArtistSummary[];
    albums: DiscoverReleaseSummary[];
    tracks: DiscoverTrackSummary[];
  }>({ artists: [], albums: [], tracks: [] });

  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setDiscoverResults({ artists: [], albums: [], tracks: [] });
      setIsSearching(false);
      setMode(disableDiscovery ? 'library' : initialMode);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen, initialMode, disableDiscovery]);

  // Debounced search for Discover mode
  useEffect(() => {
    if (!isOpen || mode !== 'discover' || disableDiscovery) return;
    const cleanQ = query.trim();
    if (!cleanQ) {
      setDiscoverResults({ artists: [], albums: [], tracks: [] });
      setIsSearching(false);
      return;
    }

    setIsSearching(true);
    const timer = setTimeout(async () => {
      try {
        const res = await searchDiscover(cleanQ);
        setDiscoverResults(res);
      } catch (err) {
        console.warn('Discover search error:', err);
        setDiscoverResults({ artists: [], albums: [], tracks: [] });
      } finally {
        setIsSearching(false);
      }
    }, 240);

    return () => clearTimeout(timer);
  }, [query, mode, isOpen]);

  if (!isOpen) return null;

  const allNodes = getAllNodes(allTreeNodes);
  const rawQ = query.trim();
  const q = rawQ.toLowerCase();

  // Detect quick commands: 'fs darl <CODE>' or 'fs dlink <CODE>'
  const commands: PaletteCommandItem[] = [];
  const arlMatch = rawQ.match(/^(?:fs\s+)?(?:darl|dlink)(?:\s+(.+))?$/i);
  const isDunlinkMatch = /^(?:fs\s+)?dunlink$/i.test(q);

  if (arlMatch) {
    const passedArl = arlMatch[1] ? arlMatch[1].trim() : '';
    if (passedArl) {
      commands.push({
        kind: 'command',
        id: 'cmd-darl-exec',
        title: `fs darl ${passedArl.length > 24 ? passedArl.slice(0, 24) + '...' : passedArl}`,
        subtitle: `Link Deezer subscriber session now (${passedArl.length} chars)`,
        badge: 'Press Enter to Link',
        icon: <KeyRound size={16} style={{ color: '#34d399' }} />,
        onSelect: () => {
          onLinkArl?.(passedArl);
          onClose();
        },
      });
    } else {
      const isLinked = Boolean(deezerSession?.isLinked && deezerSession?.user);
      commands.push({
        kind: 'command',
        id: 'cmd-darl-prompt',
        title: 'fs darl <ARLHERE>',
        subtitle: isLinked
          ? `Currently linked as @${deezerSession?.user?.name} (${deezerSession?.user?.subscriptionType}). Enter new code to update.`
          : 'Type or paste your Deezer ARL cookie directly after "fs darl "',
        badge: 'Enter code',
        icon: <KeyRound size={16} style={{ color: '#34d399' }} />,
        onSelect: () => {
          setQuery('fs darl ');
          inputRef.current?.focus();
        },
      });
    }
  }

  // If user types 'fs' or 'fs ', suggest available commands
  if ((q === 'fs' || q === 'fs ') && !arlMatch) {
    const isLinked = Boolean(deezerSession?.isLinked && deezerSession?.user);
    commands.push({
      kind: 'command',
      id: 'cmd-darl-guide',
      title: 'fs darl <ARLHERE>',
      subtitle: isLinked
        ? `Linked as @${deezerSession?.user?.name} (${deezerSession?.user?.subscriptionType})`
        : 'Link Deezer subscriber account directly with your ARL cookie code',
      badge: isLinked ? 'Linked' : 'Command',
      icon: <Radio size={16} style={{ color: isLinked ? '#10b981' : '#34d399' }} />,
      onSelect: () => {
        setQuery('fs darl ');
        inputRef.current?.focus();
      },
    });

    if (isLinked) {
      commands.push({
        kind: 'command',
        id: 'cmd-dunlink-quick',
        title: 'fs dunlink',
        subtitle: 'Disconnect your Deezer session',
        badge: 'Unlink',
        icon: <Unlink size={16} style={{ color: '#ef4444' }} />,
        onSelect: () => {
          onUnlinkDeezer?.();
          onClose();
        },
      });
    }
  }

  if (isDunlinkMatch) {
    commands.push({
      kind: 'command',
      id: 'cmd-dunlink',
      title: 'fs dunlink',
      subtitle: 'Disconnect local Deezer browser session and disable playback controls',
      badge: 'Press Enter to Unlink',
      icon: <Unlink size={16} style={{ color: '#ef4444' }} />,
      onSelect: () => {
        onUnlinkDeezer?.();
        onClose();
      },
    });
  }

  // Node results (suppressed if typing a command with arguments)
  const isStrictCommand = Boolean(arlMatch && arlMatch[1]);
  const nodeMatches: PaletteCommandItem[] = isStrictCommand
    ? []
    : allNodes
        .filter(n => {
          if (!q) return true;
          if (q.startsWith('fs ') || q.startsWith('fs')) return false;
          return n.name.toLowerCase().includes(q) || n.type.toLowerCase().includes(q);
        })
        .slice(0, 15)
        .map(node => ({ kind: 'node', node }));

  const libraryItems: PaletteCommandItem[] = [...commands, ...nodeMatches];

  // Discover items flattened for navigation
  const discoverItems: DiscoverItem[] = [
    ...discoverResults.artists.slice(0, 4).map(
      a =>
        ({
          kind: 'discover-artist',
          id: a.id,
          name: a.name,
          thumb: a.thumb,
          nbAlbum: a.nb_album,
        } as const)
    ),
    ...discoverResults.albums.slice(0, 6).map(
      al =>
        ({
          kind: 'discover-album',
          id: al.id,
          title: al.title,
          artist: al.artist,
          year: al.year,
          thumb: al.thumb,
          trackCount: al.track_count,
        } as const)
    ),
    ...discoverResults.tracks.slice(0, 8).map(
      tr =>
        ({
          kind: 'discover-track',
          id: tr.id,
          title: tr.title,
          artist: tr.artist,
          album: tr.album,
          duration: tr.duration,
          cover: tr.cover,
          preview: tr.preview,
          isrc: tr.isrc,
          year: tr.year,
          albumId: tr.albumId,
          artistId: tr.artistId,
        } as const)
    ),
  ];

  const totalItemsCount = mode === 'library' ? libraryItems.length : discoverItems.length;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    // Mode toggling via Cmd+1 (Library) and Cmd+2 (Discover)
    if ((e.metaKey || e.ctrlKey) && e.key === '1') {
      e.preventDefault();
      setMode('library');
      setSelectedIndex(0);
      return;
    }
    if (!disableDiscovery && (e.metaKey || e.ctrlKey) && e.key === '2') {
      e.preventDefault();
      setMode('discover');
      setSelectedIndex(0);
      return;
    }

    // Tab key toggles between Library and Discover (if discovery is enabled)
    if (e.key === 'Tab') {
      e.preventDefault();
      if (!disableDiscovery) {
        setMode(prev => (prev === 'library' ? 'discover' : 'library'));
        setSelectedIndex(0);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (totalItemsCount > 0) {
        setSelectedIndex(prev => (prev + 1 < totalItemsCount ? prev + 1 : 0));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (totalItemsCount > 0) {
        setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : totalItemsCount - 1));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (mode === 'library') {
        // If user typed 'fs darl <CODE>' directly, always execute linking immediately
        if (arlMatch && arlMatch[1]) {
          onLinkArl?.(arlMatch[1].trim());
          onClose();
          return;
        }
        const selected = libraryItems[selectedIndex];
        if (selected) {
          if (selected.kind === 'command') {
            selected.onSelect();
          } else {
            onSelectNode(selected.node);
            onClose();
          }
        }
      } else {
        const selected = discoverItems[selectedIndex];
        if (selected) {
          onSelectDiscoverItem?.(selected);
          onClose();
        }
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    }
  };

  return (
    <>
      <div
        className="ov on command-palette-overlay"
        onClick={onClose}
        style={{ zIndex: 10000 }}
      />
      <div
        className="dlg on command-palette-dialog"
        role="dialog"
        aria-label="Command bar"
        style={{ zIndex: 10001, maxWidth: 660 }}
      >
        {/* Switcher Mode Tabs (Library vs Discover) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 10,
            paddingBottom: 8,
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <button
              type="button"
              className={`switcher-tab-btn ${mode === 'library' ? 'is-active' : ''}`}
              onClick={() => {
                setMode('library');
                setSelectedIndex(0);
                inputRef.current?.focus();
              }}
              style={{
                background: mode === 'library' ? 'rgba(255, 255, 255, 0.12)' : 'transparent',
                color: mode === 'library' ? '#fff' : 'var(--mu)',
                border: mode === 'library' ? '1px solid rgba(255, 255, 255, 0.22)' : '1px solid transparent',
                borderRadius: 6,
                padding: '4px 10px',
                fontSize: 12,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
                transition: 'all 0.15s ease',
              }}
            >
              <Folder size={13} style={{ color: mode === 'library' ? '#38bdf8' : 'inherit' }} />
              <span>Library</span>
              <span
                style={{
                  fontSize: 10,
                  opacity: 0.65,
                  background: 'rgba(255,255,255,0.08)',
                  padding: '1px 5px',
                  borderRadius: 3,
                  marginLeft: 2,
                }}
              >
                ⌘1
              </span>
            </button>

            {!disableDiscovery && (
              <button
                type="button"
                className={`switcher-tab-btn ${mode === 'discover' ? 'is-active' : ''}`}
                onClick={() => {
                  setMode('discover');
                  setSelectedIndex(0);
                  inputRef.current?.focus();
                }}
                style={{
                  background: mode === 'discover' ? 'rgba(99, 102, 241, 0.25)' : 'transparent',
                  color: mode === 'discover' ? '#c7d2fe' : 'var(--mu)',
                  border: mode === 'discover' ? '1px solid rgba(99, 102, 241, 0.45)' : '1px solid transparent',
                  borderRadius: 6,
                  padding: '4px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                <Compass size={13} style={{ color: mode === 'discover' ? '#818cf8' : 'inherit' }} />
                <span>Discover</span>
                <span
                  style={{
                    fontSize: 10,
                    opacity: 0.65,
                    background: 'rgba(255,255,255,0.08)',
                    padding: '1px 5px',
                    borderRadius: 3,
                    marginLeft: 2,
                  }}
                >
                  ⌘2
                </span>
              </button>
            )}
          </div>

          <div style={{ fontSize: 11, color: 'var(--mu)', display: 'flex', alignItems: 'center', gap: 4 }}>
            <span>Press</span>
            <kbd
              style={{
                background: 'rgba(255,255,255,0.08)',
                padding: '1px 5px',
                borderRadius: 3,
                border: '1px solid rgba(255,255,255,0.14)',
                fontSize: 10,
              }}
            >
              Tab
            </kbd>
            <span>to toggle</span>
          </div>
        </div>

        {/* Input Field */}
        <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
          <input
            ref={inputRef}
            type="text"
            placeholder={
              mode === 'library'
                ? "Jump to a folder or crate, or type 'fs darl <ARLHERE>'..."
                : "Search unindexed artists, albums, or tracks (Deezer catalog)..."
            }
            value={query}
            onChange={e => {
              setQuery(e.target.value);
              setSelectedIndex(0);
            }}
            onKeyDown={handleKeyDown}
            autoComplete="off"
            style={{
              paddingRight: isSearching ? 34 : 12,
            }}
          />
          {isSearching && (
            <div
              style={{
                position: 'absolute',
                right: 12,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#818cf8',
              }}
            >
              <Loader2 size={16} className="animate-spin" />
            </div>
          )}
        </div>

        {/* Results List */}
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 2, maxHeight: '60vh', overflowY: 'auto' }}>
          {mode === 'library' ? (
            // ================= LIBRARY MODE =================
            libraryItems.length === 0 ? (
              <div style={{ color: 'var(--mu)', padding: '16px 8px', fontSize: 13, textAlign: 'center' }}>
                No commands or crates match &ldquo;{query}&rdquo;
              </div>
            ) : (
              libraryItems.map((item, idx) => {
                if (item.kind === 'command') {
                  return (
                    <div
                      key={item.id}
                      className={`cl ${idx === selectedIndex ? 'on' : ''}`}
                      onClick={() => item.onSelect()}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      style={{
                        borderLeft: idx === selectedIndex ? '3px solid #10b981' : '3px solid transparent',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                        <div
                          style={{
                            width: 26,
                            height: 26,
                            borderRadius: 6,
                            background: 'rgba(255, 255, 255, 0.08)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          {item.icon}
                        </div>
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflow: 'hidden' }}>
                          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#f4f4f5' }}>
                            {item.title}
                          </span>
                          <span style={{ color: 'var(--mu)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.subtitle}
                          </span>
                        </div>
                      </div>
                      {item.badge && (
                        <span
                          className="ty"
                          style={{
                            background: 'rgba(16, 185, 129, 0.15)',
                            color: '#34d399',
                            border: '1px solid rgba(16, 185, 129, 0.25)',
                            padding: '1px 6px',
                            borderRadius: 4,
                            fontSize: 10,
                            fontWeight: 600,
                          }}
                        >
                          {item.badge}
                        </span>
                      )}
                    </div>
                  );
                }

                const n = item.node;
                const path = findNodePath(allTreeNodes, n.id);
                const pathString = path ? path.map(p => p.name).join(' / ') : n.name;
                return (
                  <div
                    key={n.id}
                    className={`cl ${idx === selectedIndex ? 'on' : ''}`}
                    onClick={() => {
                      onSelectNode(n);
                      onClose();
                    }}
                    onMouseEnter={() => setSelectedIndex(idx)}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                      <CoverArt
                        src={n.cover_url || n.tracks?.[0]?.cover_url}
                        alt={n.name}
                        size={26}
                        type={n.type === 'Artist' ? 'artist' : n.type === 'Playlist' ? 'playlist' : n.type === 'Folder' ? 'folder' : 'album'}
                        seed={n.name}
                        rounded={n.type === 'Artist' ? 'full' : 4}
                      />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.name}</span>
                        <span style={{ color: 'var(--mu)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{pathString}</span>
                      </div>
                    </div>
                    <span className="ty">{n.type}</span>
                  </div>
                );
              })
            )
          ) : (
            // ================= DISCOVER MODE =================
            !query.trim() ? (
              <div style={{ padding: '28px 16px', textAlign: 'center', color: 'var(--mu)' }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    background: 'rgba(99, 102, 241, 0.15)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    margin: '0 auto 12px',
                    color: '#818cf8',
                  }}
                >
                  <Compass size={22} />
                </div>
                <div style={{ fontWeight: 600, fontSize: 14, color: '#f4f4f5', marginBottom: 6 }}>
                  Discover Unindexed Music
                </div>
                <p style={{ fontSize: 12, margin: '0 auto 16px', maxWidth: 440, lineHeight: 1.5, color: '#a1a1aa' }}>
                  Search worldwide artists, albums, or tracks across the global Deezer catalog.
                  View and play them in your list UI just like your own library items.
                </p>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center' }}>
                  {['Daft Punk', 'Aphex Twin', 'Radiohead', 'Miles Davis', 'Burial'].map(artist => (
                    <button
                      key={artist}
                      type="button"
                      onClick={() => {
                        setQuery(artist);
                        inputRef.current?.focus();
                      }}
                      style={{
                        background: 'rgba(255, 255, 255, 0.05)',
                        border: '1px solid rgba(255, 255, 255, 0.1)',
                        borderRadius: 20,
                        padding: '3px 10px',
                        fontSize: 11,
                        color: '#d4d4d8',
                        cursor: 'pointer',
                      }}
                    >
                      {artist}
                    </button>
                  ))}
                </div>
              </div>
            ) : discoverItems.length === 0 && !isSearching ? (
              <div style={{ color: 'var(--mu)', padding: '24px 12px', fontSize: 13, textAlign: 'center' }}>
                No artists, albums, or tracks found for &ldquo;{query}&rdquo; in the Deezer catalog.
              </div>
            ) : (
              discoverItems.map((item, idx) => {
                const isSelected = idx === selectedIndex;
                if (item.kind === 'discover-artist') {
                  return (
                    <div
                      key={`artist-${item.id}`}
                      className={`cl ${isSelected ? 'on' : ''}`}
                      onClick={() => {
                        onSelectDiscoverItem?.(item);
                        onClose();
                      }}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      style={{
                        borderLeft: isSelected ? '3px solid #818cf8' : '3px solid transparent',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                        <CoverArt
                          src={item.thumb}
                          alt={item.name}
                          size={28}
                          type="artist"
                          seed={item.name}
                          rounded="full"
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflow: 'hidden' }}>
                          <span style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#f4f4f5' }}>
                            {item.name}
                          </span>
                          <span style={{ color: 'var(--mu)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            Artist {item.nbAlbum ? `· ${item.nbAlbum} releases` : ''}
                          </span>
                        </div>
                      </div>
                      <span
                        className="ty"
                        style={{
                          background: 'rgba(99, 102, 241, 0.15)',
                          color: '#a5b4fc',
                          border: '1px solid rgba(99, 102, 241, 0.3)',
                          padding: '1px 6px',
                          borderRadius: 4,
                          fontSize: 10,
                          fontWeight: 600,
                        }}
                      >
                        Artist
                      </span>
                    </div>
                  );
                }

                if (item.kind === 'discover-album') {
                  return (
                    <div
                      key={`album-${item.id}`}
                      className={`cl ${isSelected ? 'on' : ''}`}
                      onClick={() => {
                        onSelectDiscoverItem?.(item);
                        onClose();
                      }}
                      onMouseEnter={() => setSelectedIndex(idx)}
                      style={{
                        borderLeft: isSelected ? '3px solid #38bdf8' : '3px solid transparent',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                        <CoverArt
                          src={item.thumb}
                          alt={item.title}
                          size={28}
                          type="album"
                          seed={item.title}
                          rounded={4}
                        />
                        <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflow: 'hidden' }}>
                          <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#f4f4f5' }}>
                            {item.title}
                          </span>
                          <span style={{ color: 'var(--mu)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.artist} {item.year ? `· ${item.year}` : ''} {item.trackCount ? `· ${item.trackCount} tracks` : ''}
                          </span>
                        </div>
                      </div>
                      <span
                        className="ty"
                        style={{
                          background: 'rgba(56, 189, 248, 0.15)',
                          color: '#38bdf8',
                          border: '1px solid rgba(56, 189, 248, 0.3)',
                          padding: '1px 6px',
                          borderRadius: 4,
                          fontSize: 10,
                          fontWeight: 600,
                        }}
                      >
                        Album
                      </span>
                    </div>
                  );
                }

                // Track item
                return (
                  <div
                    key={`track-${item.id}`}
                    className={`cl ${isSelected ? 'on' : ''}`}
                    onClick={() => {
                      onSelectDiscoverItem?.(item);
                      onClose();
                    }}
                    onMouseEnter={() => setSelectedIndex(idx)}
                    style={{
                      borderLeft: isSelected ? '3px solid #10b981' : '3px solid transparent',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flex: 1, minWidth: 0 }}>
                      <CoverArt
                        src={item.cover}
                        alt={item.title}
                        size={28}
                        type="album"
                        seed={item.album || item.title}
                        rounded={4}
                      />
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, overflow: 'hidden' }}>
                        <span style={{ fontWeight: 500, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', color: '#f4f4f5' }}>
                          {item.title}
                        </span>
                        <span style={{ color: 'var(--mu)', fontSize: 11, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {item.artist} · {item.album} · {fmtTrackDuration(item.duration)}
                        </span>
                      </div>
                    </div>
                    <span
                      className="ty"
                      style={{
                        background: 'rgba(16, 185, 129, 0.15)',
                        color: '#34d399',
                        border: '1px solid rgba(16, 185, 129, 0.25)',
                        padding: '1px 6px',
                        borderRadius: 4,
                        fontSize: 10,
                        fontWeight: 600,
                      }}
                    >
                      Track
                    </span>
                  </div>
                );
              })
            )
          )}
        </div>
      </div>
    </>
  );
};
