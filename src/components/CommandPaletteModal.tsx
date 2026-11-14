import React, { useState, useEffect, useRef } from 'react';
import type { LibraryNode, DeezerSession } from '../types';
import { getAllNodes, findNodePath } from '../utils';
import { CoverArt } from './CoverArt';
import { Radio, KeyRound, Unlink } from 'lucide-react';

interface Props {
  isOpen: boolean;
  onClose: () => void;
  allTreeNodes: LibraryNode[];
  onSelectNode: (node: LibraryNode) => void;
  deezerSession?: DeezerSession | null;
  onLinkArl?: (arl: string) => void;
  onUnlinkDeezer?: () => void;
}

type PaletteItem =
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

export const CommandPaletteModal: React.FC<Props> = ({
  isOpen,
  onClose,
  allTreeNodes,
  onSelectNode,
  deezerSession,
  onLinkArl,
  onUnlinkDeezer,
}) => {
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 100);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const allNodes = getAllNodes(allTreeNodes);
  const rawQ = query.trim();
  const q = rawQ.toLowerCase();

  // Detect quick commands: 'fs darl <CODE>' or 'fs dlink <CODE>'
  const commands: PaletteItem[] = [];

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
  const nodeMatches: PaletteItem[] = isStrictCommand
    ? []
    : allNodes
        .filter(n => {
          if (!q) return true;
          if (q.startsWith('fs ') || q.startsWith('fs')) return false;
          return n.name.toLowerCase().includes(q) || n.type.toLowerCase().includes(q);
        })
        .slice(0, 15)
        .map(node => ({ kind: 'node', node }));

  const items: PaletteItem[] = [...commands, ...nodeMatches];

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex(prev => (prev + 1 < items.length ? prev + 1 : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex(prev => (prev - 1 >= 0 ? prev - 1 : items.length - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      // If user typed 'fs darl <CODE>' directly, always execute linking immediately
      if (arlMatch && arlMatch[1]) {
        onLinkArl?.(arlMatch[1].trim());
        onClose();
        return;
      }
      const selected = items[selectedIndex];
      if (selected) {
        if (selected.kind === 'command') {
          selected.onSelect();
        } else {
          onSelectNode(selected.node);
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
        style={{ zIndex: 10001 }}
      >
        <input
          ref={inputRef}
          type="text"
          placeholder="Jump to a folder, or type 'fs darl <ARLHERE>'..."
          value={query}
          onChange={e => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          onKeyDown={handleKeyDown}
          autoComplete="off"
        />
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 2 }}>
          {items.length === 0 ? (
            <div style={{ color: 'var(--mu)', padding: '12px 6px', fontSize: 13 }}>
              No commands or containers match &ldquo;{query}&rdquo;
            </div>
          ) : (
            items.map((item, idx) => {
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
          )}
        </div>
      </div>
    </>
  );
};
