import React, { useState, useEffect, useMemo, useRef, useCallback, useLayoutEffect } from 'react';
import {
  SYSTEM_RECENTLY_PLAYED_ID,
  SYSTEM_FOLDER_ID,
  SYSTEM_ITEM_IDS,
  isSystemNode,
  type LibraryNode,
  type Track,
  type ColumnDef,
  type ColumnKey,
  type ClipboardState,
  type DeezerSession,
} from './types';
import {
  fetchTree,
  deleteTracksBatch,
  updateNode,
  deleteNode,
  createNode,
  deleteTrack,
  createTrack,
  moveTracksBatch,
  enrichTrackIsrc,
  fetchDiscogsArtwork,
  enrichAllIsrcs,
  importUniversalRelease,
  importSingleTrack,
  importArtistContainer,
  importArtistDiscography,
  fetchArtistProfile,
  fetchSettings,
  saveSettings,
  toggleAlbumsCompleted,
  pasteItems,
  linkDeezerArl,
  fetchDiscoverArtistDetails,
  fetchDiscoverAlbumDetails,
  discoverAlbumToNode,
  discoverArtistToNode,
  deduplicateAlbum,
  syncAlbumTracklist,
  searchDiscover,
  syncDeezerRecentlyPlayed,
  clientEnsureSystemItems,
  type SuggestedProject,
  type ArtistProfileData,
} from './api';
import {
  fmtDuration,
  fmtTotalRuntime,
  flattenTracks,
  findNodeById,
  findNodePath,
  isAlbumCompleted,
  getAlbumKeys,
  getDistinctCompletedCount,
} from './utils';

import { HybridSearchModal } from './components/HybridSearchModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { CommandPaletteModal, type DiscoverItem } from './components/CommandPaletteModal';
import { TrackEditDrawer } from './components/TrackEditDrawer';
import { ShareModal, type ShareTarget } from './components/ShareModal';
import { NewContainerModal } from './components/NewContainerModal';
import { NewTrackModal } from './components/NewTrackModal';
import { MoveTracksModal } from './components/MoveTracksModal';
import { NodeEditModal } from './components/NodeEditModal';
import { BackupModal } from './components/BackupModal';
import { SettingsModal, type AppCustomSettings } from './components/SettingsModal';
import { CoverArt, getFunkyPalette } from './components/CoverArt';
import { ContextMenu } from './components/ContextMenu';
import type { ContextMenuState } from './components/ContextMenu';
import { ArtistProfileHeader } from './components/ArtistProfileHeader';
import { FloatingMediaDrawer } from './components/FloatingMediaDrawer';
import { playerService, type PlayerState } from './services/playerService';
import {
  Search,
  FolderPlus,
  Plus,
  SlidersHorizontal,
  Layers,
  Settings,
  Sparkles,
  Disc,
  Disc3,
  MoreHorizontal,
  MoreVertical,
  Move,
  Folder,
  FolderOpen,
  ExternalLink,
  Check,
  Info,
  Radio,
  Library,
  ChevronDown,
  ChevronUp,
  FileText,
  FolderInput,
  Copy,
  Share2,
  Pin,
  Edit3,
  Trash2,
  CheckSquare,
  CheckCircle2,
  X,
  GripHorizontal,
  RotateCcw,
  Play,
  Pause,
  Loader2,
  Compass,
  FolderTree,
  Tag,
  Sliders,
} from 'lucide-react';

const COLUMNS: ColumnDef[] = [
  { key: 'track_no', label: '#', isMono: true },
  { key: 'title', label: 'Title' },
  { key: 'artist', label: 'Artist' },
  { key: 'album', label: 'Album' },
  { key: 'year', label: 'Year' },
  { key: 'format', label: 'Format' },
  { key: 'cat', label: 'Catalog no.', isMono: true },
  { key: 'bc', label: 'Barcode', isMono: true, isOptional: true },
  { key: 'mbid', label: 'MBID', isMono: true },
  { key: 'isrc', label: 'ISRC', isMono: true },
  { key: 'len', label: 'Length' },
  { key: 'bpm', label: 'BPM', isOptional: true },
  { key: 'key', label: 'Key', isOptional: true },
];

const DEFAULT_VISIBILITY: Record<ColumnKey, boolean> = {
  track_no: true,
  title: true,
  artist: true,
  album: true,
  year: true,
  format: true,
  cat: true,
  mbid: true,
  isrc: true,
  len: true,
  bc: false,
  bpm: false,
  key: false,
};

function isDescendant(tree: LibraryNode[], parentId: string, candidateChildId: string): boolean {
  const parentNode = findNodeById(tree, parentId);
  if (!parentNode) return false;
  const check = (node: LibraryNode): boolean => {
    if (node.id === candidateChildId) return true;
    for (const c of node.children || []) {
      if (check(c)) return true;
    }
    return false;
  };
  return (parentNode.children || []).some(check);
}

function flattenVisibleTree(nodes: LibraryNode[], openMap: Record<string, boolean>): LibraryNode[] {
  const result: LibraryNode[] = [];
  for (const n of nodes) {
    result.push(n);
    if (openMap[n.id] && n.children && n.children.length > 0) {
      result.push(...flattenVisibleTree(n.children, openMap));
    }
  }
  return result;
}

export interface Workspace {
  id: string;
  nodeId: string;
  history: string[];
  historyIndex: number;
}

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width?: number;
  height?: number;
}

const clampMenuCoordinates = (
  proposedX: number,
  proposedY: number,
  menuWidth: number,
  menuHeight: number
): { x: number; y: number } => {
  const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
  const SCREEN_PAD = 10;

  // Strictly clamp within window boundaries so it NEVER goes off screen/app
  const minX = SCREEN_PAD;
  const maxX = Math.max(minX, winW - menuWidth - SCREEN_PAD);
  const minY = SCREEN_PAD;
  const maxY = Math.max(minY, winH - menuHeight - SCREEN_PAD);

  const x = Math.max(minX, Math.min(maxX, proposedX));
  const y = Math.max(minY, Math.min(maxY, proposedY));

  return { x: Math.round(x), y: Math.round(y) };
};

interface NavMenuSavedState {
  isOpen: boolean;
  isPinned: boolean;
  position: { x: number; y: number } | null;
  width: number;
  height: number;
  dockSide?: 'floating' | 'left' | 'right';
}

const getInitialNavMenuState = (): NavMenuSavedState => {
  try {
    const saved = localStorage.getItem('fmsort_nav_menu_state');
    const savedDock = localStorage.getItem('fmsort_lib_dock_side');
    const dockSide: 'floating' | 'left' | 'right' =
      savedDock === 'left' || savedDock === 'right' || savedDock === 'floating'
        ? savedDock
        : 'floating';

    const savedDockedWidth = localStorage.getItem('fmsort_docked_sidebar_width');
    const parsedDockedW = savedDockedWidth ? parseInt(savedDockedWidth, 10) : NaN;
    const isDocked = dockSide === 'left' || dockSide === 'right';

    if (saved) {
      const parsed = JSON.parse(saved);
      const effectiveDockSide: 'floating' | 'left' | 'right' =
        parsed.dockSide === 'left' || parsed.dockSide === 'right' || parsed.dockSide === 'floating'
          ? parsed.dockSide
          : dockSide;

      let width = 340;
      if ((effectiveDockSide === 'left' || effectiveDockSide === 'right') && !isNaN(parsedDockedW) && parsedDockedW >= 200 && parsedDockedW <= 900) {
        width = parsedDockedW;
      } else if (typeof parsed.width === 'number' && parsed.width >= 200 && parsed.width <= 900) {
        width = parsed.width;
      }

      return {
        isOpen: parsed.isOpen !== undefined ? Boolean(parsed.isOpen) : (effectiveDockSide === 'left' || effectiveDockSide === 'right'),
        isPinned: Boolean(parsed.isPinned),
        position:
          parsed.position &&
          typeof parsed.position.x === 'number' &&
          !isNaN(parsed.position.x) &&
          typeof parsed.position.y === 'number' &&
          !isNaN(parsed.position.y)
            ? { x: parsed.position.x, y: parsed.position.y }
            : null,
        width,
        height: typeof parsed.height === 'number' && parsed.height >= 200 && parsed.height <= 1200 ? parsed.height : 480,
        dockSide: effectiveDockSide,
      };
    } else if (isDocked) {
      const width = !isNaN(parsedDockedW) && parsedDockedW >= 200 && parsedDockedW <= 900 ? parsedDockedW : 340;
      return {
        isOpen: true,
        isPinned: false,
        position: null,
        width,
        height: 480,
        dockSide,
      };
    }
  } catch {}
  return {
    isOpen: false,
    isPinned: false,
    position: null,
    width: 340,
    height: 480,
    dockSide: 'floating',
  };
};

export const App: React.FC = () => {
  const [workspaces, setWorkspaces] = useState<Workspace[]>(() => {
    try {
      const saved = localStorage.getItem('fmsort_workspaces');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
    return [{ id: 'ws-1', nodeId: '', history: [], historyIndex: 0 }];
  });
  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('fmsort_active_workspace_id');
      if (saved) return saved;
    } catch {}
    return 'ws-1';
  });

  const [workspacePickerOpen, setWorkspacePickerOpen] = useState(false);
  const [workspacePickerSearch, setWorkspacePickerSearch] = useState('');
  const workspacePickerRef = useRef<HTMLDivElement>(null);
  const workspaceAddContainerRef = useRef<HTMLDivElement>(null);
  const workspacesDockRef = useRef<HTMLDivElement>(null);
  const [pickerPosition, setPickerPosition] = useState<{ x: number; y: number; openBelow: boolean; alignLeft: boolean }>({
    x: 0,
    y: 0,
    openBelow: false,
    alignLeft: false,
  });

  // Detached-but-connected Library Window & Workspace Drawer (Independently Movable & Resizable)
  const initialNavMenuStateRef = useRef<NavMenuSavedState>(getInitialNavMenuState());
  const [treeDropdownOpen, setTreeDropdownOpen] = useState<boolean>(initialNavMenuStateRef.current.isOpen);
  const [isMenuPinned, setIsMenuPinned] = useState<boolean>(initialNavMenuStateRef.current.isPinned);
  const isMenuPinnedRef = useRef(isMenuPinned);
  isMenuPinnedRef.current = isMenuPinned;
  const isDraggingMenuRef = useRef(false);
  const isResizingDrawerRef = useRef(false);
  const [isInteracting, setIsInteracting] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{ x: number; y: number } | null>(initialNavMenuStateRef.current.position);
  const [menuWidth, setMenuWidth] = useState<number>(initialNavMenuStateRef.current.width);
  const [menuHeight, setMenuHeight] = useState<number>(initialNavMenuStateRef.current.height);
  const dropdownContainerRef = useRef<HTMLDivElement>(null);

  // Real Sidebar Docking Mode ('floating' | 'left' | 'right')
  const [libDockSide, setLibDockSide] = useState<'floating' | 'left' | 'right'>(() => {
    try {
      const saved = localStorage.getItem('fmsort_lib_dock_side');
      if (saved === 'left' || saved === 'right' || saved === 'floating') return saved;
      if (initialNavMenuStateRef.current.dockSide) return initialNavMenuStateRef.current.dockSide;
    } catch {}
    return 'floating';
  });

  useEffect(() => {
    try {
      localStorage.setItem('fmsort_lib_dock_side', libDockSide);
    } catch {}
  }, [libDockSide]);

  // Persist docked sidebar width separately for immediate restoration
  useEffect(() => {
    if (libDockSide === 'left' || libDockSide === 'right') {
      try {
        localStorage.setItem('fmsort_docked_sidebar_width', String(menuWidth));
      } catch {}
    }
  }, [menuWidth, libDockSide]);

  // Visual edge snap indicator when dragging library drawer
  const [snapGhostSide, setSnapGhostSide] = useState<'left' | 'right' | null>(null);

  // Independent Workspace Drawer Position
  const [wsDrawerPosition, setWsDrawerPosition] = useState<{ x: number; y: number } | null>(() => {
    try {
      const saved = localStorage.getItem('fmsort_ws_drawer_position');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (
          parsed &&
          typeof parsed.x === 'number' &&
          !isNaN(parsed.x) &&
          typeof parsed.y === 'number' &&
          !isNaN(parsed.y)
        ) {
          return { x: parsed.x, y: parsed.y };
        }
      }
    } catch {}
    return null;
  });
  const [isInteractingWs, setIsInteractingWs] = useState(false);
  const isDraggingWsRef = useRef(false);

  // Persist Workspace Drawer Position
  useEffect(() => {
    try {
      if (wsDrawerPosition) {
        localStorage.setItem('fmsort_ws_drawer_position', JSON.stringify(wsDrawerPosition));
      } else {
        localStorage.removeItem('fmsort_ws_drawer_position');
      }
    } catch {}
  }, [wsDrawerPosition]);

  // Save library window & docked sidebar state across page closes and reloads
  useEffect(() => {
    try {
      localStorage.setItem(
        'fmsort_nav_menu_state',
        JSON.stringify({
          isOpen: treeDropdownOpen,
          isPinned: isMenuPinned,
          position: menuPosition,
          width: menuWidth,
          height: menuHeight,
          dockSide: libDockSide,
        })
      );
    } catch (e) {
      console.warn('Could not save nav menu state to localStorage', e);
    }
  }, [treeDropdownOpen, isMenuPinned, menuPosition, menuWidth, menuHeight, libDockSide]);

  // Re-clamp library window and workspace drawer on window resize
  useEffect(() => {
    const handleWindowResize = () => {
      if (treeDropdownOpen && (libDockSide === 'left' || libDockSide === 'right')) {
        const maxAllowedW = Math.max(220, Math.min(500, window.innerWidth - 380));
        if (menuWidth > maxAllowedW) {
          setMenuWidth(Math.round(maxAllowedW));
        }
      }
      if (menuPosition) {
        const clamped = clampMenuCoordinates(menuPosition.x, menuPosition.y, menuWidth, menuHeight);
        if (clamped.x !== menuPosition.x || clamped.y !== menuPosition.y) {
          setMenuPosition(clamped);
        }
      }
      if (wsDrawerPosition) {
        const dockEl = workspacesDockRef.current;
        const rect = dockEl?.getBoundingClientRect();
        const w = rect?.width || 280;
        const h = rect?.height || 38;
        const clamped = clampMenuCoordinates(wsDrawerPosition.x, wsDrawerPosition.y, w, h);
        if (clamped.x !== wsDrawerPosition.x || clamped.y !== wsDrawerPosition.y) {
          setWsDrawerPosition(clamped);
        }
      }
    };

    handleWindowResize();
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [menuPosition, menuWidth, menuHeight, wsDrawerPosition, treeDropdownOpen, libDockSide]);

  // "Select Multiple" Mode state
  const [selectMultipleMode, setSelectMultipleMode] = useState(false);
  // Attached Control Drawer (Selection Actions) placement relative to Workspace Dock
  const [controlDrawerOpenBelow, setControlDrawerOpenBelow] = useState(false);
  const [controlDrawerAlignRight, setControlDrawerAlignRight] = useState(false);

  const dragHoverTimeoutRef = useRef<any>(null);
  const draggedTracksRef = useRef<number[]>([]);
  const draggedNodesRef = useRef<string[]>([]);
  const isSwitchingWorkspaceDragRef = useRef<boolean>(false);
  const activeWorkspaceIdRef = useRef<string>(activeWorkspaceId);
  const activeNodeIdRef = useRef<string>('');

  // Persist workspaces across page reloads
  useEffect(() => {
    try {
      if (workspaces.length > 0) {
        localStorage.setItem('fmsort_workspaces', JSON.stringify(workspaces));
      }
    } catch {}
  }, [workspaces]);

  useEffect(() => {
    try {
      if (activeWorkspaceId) {
        localStorage.setItem('fmsort_active_workspace_id', activeWorkspaceId);
      }
    } catch {}
  }, [activeWorkspaceId]);
  const [isWorkspaceDropTarget, setIsWorkspaceDropTarget] = useState<string | null>(null);
  const [pinnedCrateIds, setPinnedCrateIds] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('fmsort_pinned_crates');
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  // Category System State (Sections folders across library drawer & selectors)
  const [customCategories, setCustomCategories] = useState<string[]>(() => {
    try {
      const saved = localStorage.getItem('fmsort_custom_categories');
      let list: string[] = saved ? JSON.parse(saved) : [];
      // One-time cleanup: older builds persisted 4 built-in default categories.
      // Categories are now user-created only, so strip those legacy defaults once.
      if (!localStorage.getItem('fmsort_categories_v2')) {
        const legacyDefaults = ['Playlists', 'Genres', 'Collections', 'Archive'];
        list = list.filter(c => !legacyDefaults.includes(c));
        localStorage.setItem('fmsort_custom_categories', JSON.stringify(list));
        localStorage.setItem('fmsort_categories_v2', '1');
      }
      return Array.isArray(list) ? list : [];
    } catch {
      return [];
    }
  });

  const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('fmsort_collapsed_categories');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  const [isSectionByCategory, setIsSectionByCategory] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('fmsort_section_by_category');
      return saved !== null ? JSON.parse(saved) : true;
    } catch {
      return true;
    }
  });

  const [dragOverCategory, setDragOverCategory] = useState<string | null>(null);
  const [isDragOverUncategorized, setIsDragOverUncategorized] = useState(false);
  const [renamingCategory, setRenamingCategory] = useState<string | null>(null);
  const [categoryRenameDraft, setCategoryRenameDraft] = useState('');
  const [newContainerInitialCategory, setNewContainerInitialCategory] = useState<string | undefined>(undefined);
  const [clipboard, setClipboard] = useState<ClipboardState | null>(() => {
    try {
      const saved = sessionStorage.getItem('fmsort_clipboard');
      return saved ? JSON.parse(saved) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (clipboard) {
        sessionStorage.setItem('fmsort_clipboard', JSON.stringify(clipboard));
      } else {
        sessionStorage.removeItem('fmsort_clipboard');
      }
    } catch {}
  }, [clipboard]);
  const [tree, setTree] = useState<LibraryNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeNodeId, setActiveNodeId] = useState<string>('');
  const [openNodes, setOpenNodes] = useState<Record<string, boolean>>({
    f1: true,
    brain: true,
    neu: true,
    p1: true,
    g1: true,
    p2: true,
  });
  const [collapsedSections, setCollapsedSections] = useState<Record<string, boolean>>(() => {
    try {
      const saved = localStorage.getItem('fmsort_collapsed_sections');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });

  // Persist container collapse/expand choices across page reloads
  useEffect(() => {
    try {
      localStorage.setItem('fmsort_collapsed_sections', JSON.stringify(collapsedSections));
    } catch {}
  }, [collapsedSections]);
  const [loadingAlbumIds, setLoadingAlbumIds] = useState<Set<string>>(new Set());
  const [selectedTrackIds, setSelectedTrackIds] = useState<Set<number>>(new Set());
  const [visibleColumns, setVisibleColumns] = useState<Record<ColumnKey, boolean>>(() => {
    try {
      const saved = localStorage.getItem('fmsort_cols');
      return saved ? { ...DEFAULT_VISIBILITY, ...JSON.parse(saved) } : DEFAULT_VISIBILITY;
    } catch {
      return DEFAULT_VISIBILITY;
    }
  });
  const [sortConfig, setSortConfig] = useState<{ key: ColumnKey; direction: 'asc' | 'desc' } | null>(null);
  const [filterText, setFilterText] = useState('');
  const [isScrolled, setIsScrolled] = useState(false);
  const [activeTrack, setActiveTrack] = useState<Track | null>(null);

  // Modals state
  const [importModalOpen, setImportModalOpen] = useState(false);
  // Track if library sidebar was displaced from right to left by music search sidebar
  const displacedLibDockSideRef = useRef<boolean>(false);

  useEffect(() => {
    if (importModalOpen) {
      if (libDockSide === 'right') {
        displacedLibDockSideRef.current = true;
        setLibDockSide('left');
      }
    } else {
      if (displacedLibDockSideRef.current) {
        displacedLibDockSideRef.current = false;
        setLibDockSide('right');
      }
    }
  }, [importModalOpen]);

  const [searchInitialQuery, setSearchInitialQuery] = useState<string>('');
  const [searchInitialTargetNodeId, setSearchInitialTargetNodeId] = useState<string>('');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState(false);
  const [newContainerOpen, setNewContainerOpen] = useState(false);
  const [newTrackOpen, setNewTrackOpen] = useState(false);
  const [newTrackTargetNode, setNewTrackTargetNode] = useState<LibraryNode | null>(null);
  const [moveTracksOpen, setMoveTracksOpen] = useState(false);
  const [nodeEditOpen, setNodeEditOpen] = useState(false);
  const [nodeToEdit, setNodeToEdit] = useState<LibraryNode | null>(null);
  const [backupOpen, setBackupOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [deezerSession, setDeezerSession] = useState<DeezerSession | null>(() => {
    try {
      const s = localStorage.getItem('fmsort_deezer_session');
      if (s) return JSON.parse(s);
      const a = localStorage.getItem('fmsort_deezer_arl');
      if (a) return { isLinked: true, arl: a };
      return null;
    } catch {
      return null;
    }
  });
  const [playerState, setPlayerState] = useState<PlayerState>(playerService.getState());

  useEffect(() => {
    if (deezerSession?.arl) {
      playerService.setArl(deezerSession.arl);
    } else {
      playerService.setArl('');
    }
  }, [deezerSession]);

  useEffect(() => {
    const unsub = playerService.subscribe(setPlayerState);
    return unsub;
  }, []);

  const isDlinked = Boolean(deezerSession?.isLinked && deezerSession?.arl);

  const handleLinkArl = async (arl: string): Promise<{ ok: boolean; error?: string }> => {
    showToast('Connecting Deezer subscriber session...');
    try {
      const res = await linkDeezerArl(arl);
      if (res.ok && res.user) {
        const session: DeezerSession = {
          isLinked: true,
          arl: arl.trim(),
          user: res.user,
          linkedAt: new Date().toISOString(),
        };
        setDeezerSession(session);
        localStorage.setItem('fmsort_deezer_session', JSON.stringify(session));
        localStorage.setItem('fmsort_deezer_arl', arl.trim());
        playerService.setArl(arl.trim());
        showToast(`Linked Deezer as ${res.user.name} (${res.user.subscriptionType})`);
        return { ok: true };
      } else {
        const err = res.error || 'Failed to verify ARL cookie with Deezer';
        showToast(err);
        return { ok: false, error: err };
      }
    } catch (e: any) {
      const msg = e?.message || 'Error communicating with server';
      showToast(msg);
      return { ok: false, error: msg };
    }
  };

  const handleUnlinkDeezer = () => {
    playerService.stop();
    playerService.setArl('');
    setDeezerSession(null);
    localStorage.removeItem('fmsort_deezer_session');
    localStorage.removeItem('fmsort_deezer_arl');
    showToast('Deezer account unlinked');
  };
  const [statusEnabled, setStatusEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('fmsort_status_enabled') === 'true';
    } catch {
      return false;
    }
  });
  const [completedAlbumKeys, setCompletedAlbumKeys] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('fmsort_completed_album_keys');
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Per-folder Album Completion Mode state
  const [completionFolderIds, setCompletionFolderIds] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem('fmsort_completion_folder_ids');
      return stored ? new Set(JSON.parse(stored)) : new Set();
    } catch {
      return new Set();
    }
  });

  // Custom Interface & Behavior Settings
  const [appSettings, setAppSettings] = useState<AppCustomSettings>(() => {
    try {
      return {
        lockFloatingElements: localStorage.getItem('fmsort_lock_floating') === 'true',
        disableWorkspaces: localStorage.getItem('fmsort_disable_workspaces') === 'true',
        disableMusicPreviews: localStorage.getItem('fmsort_disable_previews') === 'true',
        disableDiscovery: localStorage.getItem('fmsort_disable_discovery') === 'true',
        disableContextMenu: localStorage.getItem('fmsort_disable_context_menu') === 'true',
        hideAlwaysOnUI: localStorage.getItem('fmsort_hide_always_on_ui') === 'true',
        syncDeezerRecentlyPlayed: localStorage.getItem('fmsort_sync_deezer_recently_played') === 'true',
      };
    } catch {
      return {
        lockFloatingElements: false,
        disableWorkspaces: false,
        disableMusicPreviews: false,
        disableDiscovery: false,
        disableContextMenu: false,
        hideAlwaysOnUI: false,
        syncDeezerRecentlyPlayed: false,
      };
    }
  });

  const handleUpdateAppSetting = useCallback(<K extends keyof AppCustomSettings>(key: K, val: AppCustomSettings[K]) => {
    setAppSettings(prev => {
      const next = { ...prev, [key]: val };
      try {
        const keyMap: Record<keyof AppCustomSettings, string> = {
          lockFloatingElements: 'fmsort_lock_floating',
          disableWorkspaces: 'fmsort_disable_workspaces',
          disableMusicPreviews: 'fmsort_disable_previews',
          disableDiscovery: 'fmsort_disable_discovery',
          disableContextMenu: 'fmsort_disable_context_menu',
          hideAlwaysOnUI: 'fmsort_hide_always_on_ui',
          syncDeezerRecentlyPlayed: 'fmsort_sync_deezer_recently_played',
        };
        localStorage.setItem(keyMap[key], String(val));
      } catch {}
      return next;
    });
  }, []);

  // PWA Install State & Event Handlers
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isAppInstalled, setIsAppInstalled] = useState<boolean>(() => {
    if (typeof window !== 'undefined') {
      return (
        window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as any).standalone === true ||
        document.referrer.includes('android-app://')
      );
    }
    return false;
  });

  useEffect(() => {
    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    const handleAppInstalled = () => {
      setIsAppInstalled(true);
      setDeferredPrompt(null);
    };
    window.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    window.addEventListener('appinstalled', handleAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      window.removeEventListener('appinstalled', handleAppInstalled);
    };
  }, []);

  const handleInstallApp = useCallback(async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const choiceResult = await deferredPrompt.userChoice;
      if (choiceResult?.outcome === 'accepted') {
        setIsAppInstalled(true);
      }
      setDeferredPrompt(null);
    } else {
      alert(
        'To install FMSort:\n\n• On Safari (macOS / iOS): Click "Share" and select "Add to Dock" or "Add to Home Screen".\n• On Chrome / Edge: Click the "Install" icon in the address bar (or Menu > Save and Share > Install FMSort).\n• The app runs standalone with offline caching.'
      );
    }
  }, [deferredPrompt]);

  // Dock tray drop target state (for opening dropped items into new workspace)
  const [isDockTrayDropTarget, setIsDockTrayDropTarget] = useState(false);
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const [addMusicMenuOpen, setAddMusicMenuOpen] = useState(false);
  const [heroBackdrop, setHeroBackdrop] = useState<string | null>(null);
  const [enrichingIsrc, setEnrichingIsrc] = useState(false);
  const [syncingTracklist, setSyncingTracklist] = useState(false);
  const [deduplicatingAlbumState, setDeduplicatingAlbumState] = useState(false);
  const [artistProfile, setArtistProfile] = useState<ArtistProfileData | null>(null);
  const [loadingProfile, setLoadingProfile] = useState(false);
  const [artistInfoExpanded, setArtistInfoExpanded] = useState(false);
  const [discoverNode, setDiscoverNode] = useState<LibraryNode | null>(null);
  const [savingDiscover, setSavingDiscover] = useState(false);
  const filterInputRef = useRef<HTMLInputElement>(null);

  // Streaming platform share modal
  const [shareModalOpen, setShareModalOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const [isSyncingHistory, setIsSyncingHistory] = useState(false);

  const handleOpenShare = (target: ShareTarget) => {
    setShareTarget(target);
    setShareModalOpen(true);
  };

  const handleOpenShareTrack = (track: Track) => {
    handleOpenShare({
      type: 'track',
      title: track.t,
      artist: track.a,
      album: track.al,
      isrc: track.isrc,
      mb: track.mb,
      cover_url: track.cover_url,
      year: track.y,
    });
  };

  // Custom Context Menu State
  const [contextMenu, setContextMenu] = useState<ContextMenuState>({
    isOpen: false,
    x: 0,
    y: 0,
    target: null,
  });

  // Toast notifications disabled
  const showToast = (_msg: string) => {};

  // Universal drag & drop state (tracks, folders, albums, artists)
  const [draggingTrackIds, setDraggingTrackIds] = useState<number[]>([]);
  const [draggingNodeIds, setDraggingNodeIds] = useState<string[]>([]);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [dropTargetNodeId, setDropTargetNodeId] = useState<string | null>(null);

  // Multi-item selection state for containers (artists, albums, folders)
  const [selectedNodeIds, setSelectedNodeIds] = useState<Set<string>>(new Set());

  const setSelectedNodeId = (id: string | null) => {
    if (!id) {
      setSelectedNodeIds(new Set());
    } else {
      setSelectedNodeIds(new Set([id]));
    }
  };

  const selectedNodeId = useMemo(() => {
    return selectedNodeIds.size === 1 ? Array.from(selectedNodeIds)[0] : null;
  }, [selectedNodeIds]);

  // Keep attached control drawer orientation updated relative to workspace drawer & window bounds
  useEffect(() => {
    if (wsDrawerPosition) {
      setControlDrawerOpenBelow(wsDrawerPosition.y < 54);
      setControlDrawerAlignRight(wsDrawerPosition.x + 460 > window.innerWidth - 12);
    } else {
      setControlDrawerOpenBelow(false);
      setControlDrawerAlignRight(false);
    }
  }, [wsDrawerPosition, selectedTrackIds.size, selectedNodeIds.size]);

  // Keep workspace selection popup attached cleanly to workspace drawer wherever it is moved
  useLayoutEffect(() => {
    if (!workspacePickerOpen || !workspaceAddContainerRef.current) return;

    const btnRect = workspaceAddContainerRef.current.getBoundingClientRect();
    // Open below only if drawer is near top of screen (< 360px from top)
    const openBelow = btnRect.top < 360;
    // Align left if the + button is closer than 350px to left edge
    const alignLeft = btnRect.right < 350;

    setPickerPosition({
      x: 0,
      y: 0,
      openBelow,
      alignLeft,
    });
  }, [
    workspacePickerOpen,
    wsDrawerPosition,
    controlDrawerOpenBelow,
    selectedTrackIds.size,
    selectedNodeIds.size,
  ]);

  const [menuSearch, setMenuSearch] = useState('');

  const slashTapTimeoutRef = useRef<any>(null);
  const lastSlashTapTimeRef = useRef<number>(0);
  const addMusicRef = useRef<HTMLDivElement>(null);
  const [isMcActive, setIsMcActive] = useState(false);
  const [mcWidth, setMcWidth] = useState(0);
  const columnMenuRef = useRef<HTMLTableHeaderCellElement>(null);
  const lastSelectedNodeIdRef = useRef<string | null>(null);
  const lastSelectedTrackIdRef = useRef<number | null>(null);

  const selectNode = (node: LibraryNode, pushHistory = true) => {
    setActiveNodeId(node.id);
    if (node.id.startsWith('discover:album:') && (!node.tracks || node.tracks.length === 0)) {
      const albumId = node.id.replace('discover:album:', '');
      fetchDiscoverAlbumDetails(albumId).then(details => {
        if (details) {
          const loadedNode = discoverAlbumToNode(details);
          setDiscoverNode(prev => {
            if (prev && prev.id.startsWith('discover:artist:')) {
              return {
                ...prev,
                children: prev.children.map(c => (c.id === node.id ? loadedNode : c)),
              };
            }
            return loadedNode;
          });
        }
      });
    }

    const path = findNodePath(tree, node.id) || [];
    setOpenNodes(prev => {
      const next = { ...prev };
      for (const p of path) next[p.id] = true;
      return next;
    });
    setSelectedTrackIds(new Set());
    setSelectedNodeIds(new Set([node.id]));
    lastSelectedNodeIdRef.current = node.id;
    if (!isMenuPinnedRef.current && libDockSide === 'floating') {
      setTreeDropdownOpen(false);
    }

    setWorkspaces(prev => prev.map(ws => {
      if (ws.id === activeWorkspaceId) {
        if (!pushHistory) {
          return { ...ws, nodeId: node.id };
        }
        const newHist = ws.history.slice(0, ws.historyIndex + 1);
        newHist.push(node.id);
        return { ...ws, nodeId: node.id, history: newHist, historyIndex: newHist.length - 1 };
      }
      return ws;
    }));

    if (pushHistory) {
      window.history.pushState(
        { nodeId: node.id, workspaceId: activeWorkspaceId, time: Date.now() },
        '',
        window.location.pathname
      );
    }
  };

  const activeNode = useMemo(() => {
    if (!activeNodeId) {
      return tree.length > 0 ? tree[0] : null;
    }
    if (activeNodeId.startsWith('discover:')) {
      if (discoverNode && discoverNode.id === activeNodeId) {
        return discoverNode;
      }
      if (discoverNode && discoverNode.children) {
        const child = discoverNode.children.find(c => c.id === activeNodeId);
        if (child) return child;
      }
      return discoverNode;
    }
    return findNodeById(tree, activeNodeId) || (tree.length > 0 ? tree[0] : null);
  }, [tree, activeNodeId, discoverNode]);

  const activePath = useMemo(() => {
    if (!activeNode) return [];
    if (activeNode.id.startsWith('discover:')) {
      if (discoverNode && discoverNode.id !== activeNode.id) {
        return [discoverNode, activeNode];
      }
      return [activeNode];
    }
    return findNodePath(tree, activeNode.id) || [];
  }, [tree, activeNode, discoverNode]);

  const activeFlatTracks = useMemo(() => {
    if (!activeNode) return [];
    return flattenTracks(activeNode);
  }, [activeNode]);

  const selectedNode = useMemo(() => {
    if (!selectedNodeId) return null;
    return findNodeById(tree, selectedNodeId);
  }, [tree, selectedNodeId]);

  // Check if album completion mode is active for a given container or any of its ancestors
  const isNodeCompletionEnabled = useCallback(
    (nodeId: string | null | undefined): boolean => {
      if (!nodeId) return false;
      if (completionFolderIds.has(nodeId)) return true;
      const path = findNodePath(tree, nodeId) || [];
      return path.some(p => completionFolderIds.has(p.id));
    },
    [completionFolderIds, tree]
  );

  const handleToggleFolderCompletion = async (folderId: string) => {
    const targetNode = findNodeById(tree, folderId);
    const folderName = targetNode?.name || 'Folder';
    const isCurrentlyEnabled = completionFolderIds.has(folderId);
    const nextSet = new Set(completionFolderIds);
    if (isCurrentlyEnabled) {
      nextSet.delete(folderId);
    } else {
      nextSet.add(folderId);
    }
    setCompletionFolderIds(nextSet);
    try {
      localStorage.setItem('fmsort_completion_folder_ids', JSON.stringify(Array.from(nextSet)));
      await saveSettings({ completionFolderIds: Array.from(nextSet) });
      showToast(
        isCurrentlyEnabled
          ? `Album completion mode disabled for "${folderName}"`
          : `Album completion mode enabled for "${folderName}"`
      );
    } catch {
      showToast('Saved completion mode state locally');
    }
  };

  // Workspace Drawer Max Width Constraint (Stops sizing horizontally ONLY if genuinely conflicting with Lib Drawer)
  const wsMaxWidth = useMemo(() => {
    if (!treeDropdownOpen) return undefined;

    const wsX = wsDrawerPosition ? wsDrawerPosition.x : 16;
    const wsY = wsDrawerPosition ? wsDrawerPosition.y : (typeof window !== 'undefined' ? window.innerHeight - 54 : 700);
    const winW = typeof window !== 'undefined' ? window.innerWidth : 1200;

    // When library drawer is docked as a sidebar, ws drawer should never be shrunk when nowhere near overlap
    if (libDockSide === 'left') {
      if (!wsDrawerPosition || wsX >= menuWidth) {
        return undefined;
      }
      return undefined;
    }

    if (libDockSide === 'right') {
      if (!wsDrawerPosition || wsX + 260 < winW - menuWidth) {
        return undefined;
      }
      const available = winW - menuWidth - wsX - 16;
      return available > 160 ? `${available}px` : undefined;
    }

    // Floating mode: only shrink if there is genuine vertical and horizontal overlap
    if (menuPosition) {
      const libX = menuPosition.x;
      const libY = menuPosition.y;
      const libH = menuHeight;
      const wsH = 38;
      const verticalConflict = !(wsY + wsH < libY || wsY > libY + libH);

      if (verticalConflict && libX > wsX && libX < wsX + 600) {
        return `${Math.max(160, libX - wsX - 8)}px`;
      }
    }

    return undefined;
  }, [treeDropdownOpen, libDockSide, menuWidth, menuHeight, menuPosition, wsDrawerPosition]);

  const firstSelectedTrack = useMemo(() => {
    if (selectedTrackIds.size === 0) return null;
    const firstId = Array.from(selectedTrackIds)[0];
    return activeFlatTracks.find(t => t.id === firstId) || null;
  }, [selectedTrackIds, activeFlatTracks]);

  const allLibraryTracks = useMemo(() => {
    const list: Track[] = [];
    for (const n of tree) {
      list.push(...flattenTracks(n));
    }
    return list;
  }, [tree]);

  const filteredRootNodes = useMemo(() => {
    if (!filterText) return tree;
    const q = filterText.toLowerCase();
    return tree.filter(n => n.name.toLowerCase().includes(q) || n.type.toLowerCase().includes(q));
  }, [tree, filterText]);

  const filteredMenuNodes = useMemo(() => {
    if (!menuSearch.trim()) return tree;
    const q = menuSearch.toLowerCase();
    const filterRec = (nodes: LibraryNode[]): LibraryNode[] => {
      const result: LibraryNode[] = [];
      for (const node of nodes) {
        const matchesSelf = node.name.toLowerCase().includes(q) || node.type.toLowerCase().includes(q);
        const filteredChildren = node.children ? filterRec(node.children) : [];
        if (matchesSelf || filteredChildren.length > 0) {
          result.push({
            ...node,
            children: filteredChildren.length > 0 ? filteredChildren : node.children,
          });
        }
      }
      return result;
    };
    return filterRec(tree);
  }, [tree, menuSearch]);

  // System items (Recently Played, …) rendered in a fixed strip above everything else
  // in the drawer, Discord-style. They are never part of categories or the pinned list.
  const systemNavNodes = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return SYSTEM_ITEM_IDS
      .map(id => findNodeById(tree, id))
      .filter((n): n is LibraryNode => !!n && (!q || n.name.toLowerCase().includes(q)));
  }, [tree, menuSearch]);

  // Navigation menu nodes in visual order: system items, user-pinned folders, then unpinned root folders.
  // (The legacy 'system' root folder is hidden entirely.)
  const displayedNavNodes = useMemo(() => {
    const baseNodes = menuSearch.trim() ? filteredMenuNodes : tree;

    const pinnedList: LibraryNode[] = [];
    pinnedCrateIds.forEach(id => {
      if (isSystemNode(id)) return;
      const found = findNodeById(baseNodes, id);
      if (found && !pinnedList.some(p => p.id === found.id)) {
        pinnedList.push(found);
      }
    });

    const pinnedSet = new Set(pinnedList.map(p => p.id));
    const unpinnedList = baseNodes.filter(n => !pinnedSet.has(n.id) && !isSystemNode(n.id));
    return [...systemNavNodes, ...pinnedList, ...unpinnedList];
  }, [tree, filteredMenuNodes, menuSearch, pinnedCrateIds, systemNavNodes]);

  // Separate pinned vs unpinned (non-system) nodes for categorized library drawer sections
  const { pinnedNavNodes, unpinnedNavNodes } = useMemo(() => {
    const pinned: LibraryNode[] = [];
    pinnedCrateIds.forEach(id => {
      if (isSystemNode(id)) return;
      const found = findNodeById(displayedNavNodes, id);
      if (found && !pinned.some(p => p.id === found.id)) pinned.push(found);
    });
    const pinnedSet = new Set(pinned.map(p => p.id));
    const unpinned = displayedNavNodes.filter(n => !pinnedSet.has(n.id) && !isSystemNode(n.id));
    return { pinnedNavNodes: pinned, unpinnedNavNodes: unpinned };
  }, [displayedNavNodes, pinnedCrateIds]);

  // All available categories derived from custom set + existing folders
  const allAvailableCategories = useMemo(() => {
    const set = new Set<string>(customCategories);
    const collect = (nodes: LibraryNode[]) => {
      for (const n of nodes) {
        if (n.category && n.category.trim() && !isSystemNode(n.id)) {
          set.add(n.category.trim());
        }
        if (n.children) collect(n.children);
      }
    };
    collect(tree);
    return Array.from(set);
  }, [customCategories, tree]);

  // Section folders into Categories for the library drawer. Folders without a category are
  // listed bare above the category sections (like Discord channels outside any category).
  const { categorySections, uncategorizedNavNodes } = useMemo(() => {
    const catMap = new Map<string, LibraryNode[]>();
    const uncategorized: LibraryNode[] = [];

    // Seed with user-created categories so empty categories still appear
    for (const cat of customCategories) {
      if (!catMap.has(cat)) catMap.set(cat, []);
    }

    for (const n of unpinnedNavNodes) {
      const cat = n.category?.trim();
      if (!cat) {
        uncategorized.push(n);
        continue;
      }
      if (!catMap.has(cat)) catMap.set(cat, []);
      catMap.get(cat)!.push(n);
    }

    const isSearching = Boolean(menuSearch.trim());
    const sections = Array.from(catMap.entries())
      .filter(([, nodes]) => !isSearching || nodes.length > 0)
      .sort(([a], [b]) => {
        // User-created categories keep their creation order; categories only found on nodes go after, A→Z
        const ia = customCategories.indexOf(a);
        const ib = customCategories.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b);
      })
      .map(([category, nodes]) => ({ category, nodes }));

    return { categorySections: sections, uncategorizedNavNodes: uncategorized };
  }, [unpinnedNavNodes, customCategories, menuSearch]);

  // Auto-resize Library Drawer smoothly when new lib items/folders are opened
  useEffect(() => {
    if (!treeDropdownOpen || isResizingDrawerRef.current) return;

    const visibleCount = flattenVisibleTree(displayedNavNodes, openNodes).length;
    // 47px header + 12px list padding + 28px per item + 8px breathing space
    const calculatedNeededH = 67 + Math.max(1, visibleCount) * 28;
    const maxH = typeof window !== 'undefined'
      ? Math.max(260, window.innerHeight - (menuPosition ? (menuPosition.y > 0 ? 30 : 60) : (wsDrawerPosition ? (window.innerHeight - wsDrawerPosition.y + 16) : 70)))
      : 800;

    const targetHeight = Math.min(maxH, Math.max(260, calculatedNeededH));

    if (targetHeight > menuHeight) {
      setMenuHeight(targetHeight);
      if (menuPosition) {
        const winH = window.innerHeight;
        if (menuPosition.y + targetHeight > winH - 10) {
          const clampedY = Math.max(10, winH - 10 - targetHeight);
          setMenuPosition(prev => prev ? { ...prev, y: Math.round(clampedY) } : null);
        }
      }
    }
  }, [openNodes, treeDropdownOpen, displayedNavNodes.length, menuPosition, wsDrawerPosition]);

  // Library Drawer Keyboard Navigation State
  const [focusedLibNodeId, setFocusedLibNodeId] = useState<string | null>(null);

  // Clear keyboard focus when Library Drawer closes
  useEffect(() => {
    if (!treeDropdownOpen) {
      setFocusedLibNodeId(null);
    }
  }, [treeDropdownOpen]);

  // Keep focused tree item visible in scroll view and focused
  useEffect(() => {
    if (treeDropdownOpen && focusedLibNodeId) {
      const el = document.getElementById(`lib-tree-node-${focusedLibNodeId}`);
      if (el) {
        if (document.activeElement !== el && !el.contains(document.activeElement)) {
          el.focus({ preventScroll: true });
        }
        el.scrollIntoView({ block: 'nearest' });
      }
    }
  }, [focusedLibNodeId, treeDropdownOpen]);

  // Magic slug: "?sear=" URL query parameter opens the Music Search Modal with the specified query
  useEffect(() => {
    const checkSearSlug = () => {
      try {
        const params = new URLSearchParams(window.location.search);
        if (params.has('sear')) {
          const queryText = params.get('sear') || '';
          const targetId = activeNodeIdRef.current || activeWorkspaceIdRef.current || 'uncategorized';
          setSearchInitialQuery(queryText);
          setSearchInitialTargetNodeId(targetId);
          setImportModalOpen(true);
        }
      } catch (err) {
        console.warn('Could not read ?sear= slug parameter:', err);
      }
    };

    checkSearSlug();
    window.addEventListener('popstate', checkSearSlug);
    return () => window.removeEventListener('popstate', checkSearSlug);
  }, []);

  const handleGoBack = () => {
    if (activePath.length > 1) {
      const parent = activePath[activePath.length - 2];
      if (parent) selectNode(parent);
    } else if (tree.length > 0) {
      selectNode(tree[0]);
    }
  };

  const allContainers = useMemo(() => {
    const list: LibraryNode[] = [];
    const walk = (nodes: LibraryNode[]) => {
      for (const n of nodes) {
        list.push(n);
        if (n.children && n.children.length > 0) {
          walk(n.children);
        }
      }
    };
    walk(tree);
    return list;
  }, [tree]);

  const togglePinCrate = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (isSystemNode(id)) return;
    setPinnedCrateIds(prev => {
      const next = prev.includes(id) ? prev.filter(x => x !== id) : [...prev, id];
      try {
        localStorage.setItem('fmsort_pinned_crates', JSON.stringify(next));
      } catch {}
      const node = findNodeById(tree, id);
      showToast(next.includes(id) ? `Pinned "${node?.name || 'folder'}" to submenu` : `Unpinned "${node?.name || 'folder'}"`);
      return next;
    });
  };

  const handleSetNodeCategory = async (node: LibraryNode, category: string | null) => {
    if (isSystemNode(node.id)) {
      showToast('System items cannot be assigned a category');
      return;
    }
    try {
      // Categories section root-level folders, so a nested folder is lifted to the root
      await updateNode(node.id, category ? { category, parent_id: null } : { category: null });
      if (category) rememberCategory(category);
      await loadTree(activeNodeIdRef.current || undefined);
      showToast(category ? `Moved "${node.name}" to category "${category}"` : `Cleared category for "${node.name}"`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update folder category');
    }
  };

  const handleBatchSetNodeCategory = async (nodes: LibraryNode[], category: string | null) => {
    const eligible = nodes.filter(n => !isSystemNode(n.id));
    if (eligible.length === 0) return;
    try {
      for (const node of eligible) {
        await updateNode(node.id, category ? { category, parent_id: null } : { category: null });
      }
      if (category) rememberCategory(category);
      await loadTree(activeNodeIdRef.current || undefined);
      showToast(category ? `Assigned ${eligible.length} folders to "${category}"` : `Cleared category for ${eligible.length} folders`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update folder categories');
    }
  };

  const persistCustomCategories = (next: string[]) => {
    try {
      localStorage.setItem('fmsort_custom_categories', JSON.stringify(next));
    } catch {}
  };

  // Make sure a category used on a folder is also in the user's category list (keeps its order stable)
  const rememberCategory = (name: string) => {
    setCustomCategories(prev => {
      if (prev.includes(name)) return prev;
      const next = [...prev, name];
      persistCustomCategories(next);
      return next;
    });
  };

  // Drop folders onto a category header (categoryName) or onto the uncategorized area (null)
  const handleDropOnCategory = async (e: React.DragEvent, categoryName: string | null) => {
    const nodesToUpdate = getDraggedNodeIds(e).filter(id => !isSystemNode(id));
    if (nodesToUpdate.length === 0) {
      clearDragState();
      return;
    }

    try {
      for (const id of nodesToUpdate) {
        // Categories section root-level folders: lift nested folders to the root when categorizing
        const node = findNodeById(tree, id);
        const updates: { category: string | null; parent_id?: null } = { category: categoryName };
        if (node?.parent_id) updates.parent_id = null;
        await updateNode(id, updates);
      }
      await loadTree(activeNodeIdRef.current || undefined);
      showToast(
        categoryName
          ? `Moved ${nodesToUpdate.length} folder(s) to "${categoryName}"`
          : `Removed category from ${nodesToUpdate.length} folder(s)`
      );
    } catch (err: any) {
      showToast(err?.message || 'Failed to update categories');
    } finally {
      clearDragState();
      setSelectedNodeIds(new Set());
    }
  };

  const handleAddCategoryPrompt = () => {
    const name = window.prompt('Enter new category name:');
    if (!name || !name.trim()) return;
    const clean = name.trim();
    if (allAvailableCategories.includes(clean)) {
      showToast(`Category "${clean}" already exists`);
      return;
    }
    rememberCategory(clean);
    if (!isSectionByCategory) {
      setIsSectionByCategory(true);
      try { localStorage.setItem('fmsort_section_by_category', 'true'); } catch {}
    }
    showToast(`Created category "${clean}"`);
  };

  // Collect every node (any depth) assigned to a category
  const collectNodesInCategory = (category: string): LibraryNode[] => {
    const out: LibraryNode[] = [];
    const walk = (nodes: LibraryNode[]) => {
      for (const n of nodes) {
        if (n.category?.trim() === category) out.push(n);
        if (n.children) walk(n.children);
      }
    };
    walk(tree);
    return out;
  };

  const handleRenameCategory = async (oldName: string, rawNewName: string) => {
    const newName = rawNewName.trim();
    setRenamingCategory(null);
    if (!newName || newName === oldName) return;
    if (allAvailableCategories.includes(newName)) {
      showToast(`Category "${newName}" already exists`);
      return;
    }
    try {
      for (const n of collectNodesInCategory(oldName)) {
        await updateNode(n.id, { category: newName });
      }
      setCustomCategories(prev => {
        const next = prev.includes(oldName) ? prev.map(c => (c === oldName ? newName : c)) : [...prev, newName];
        persistCustomCategories(next);
        return next;
      });
      setCollapsedCategories(prev => {
        if (!(oldName in prev)) return prev;
        const { [oldName]: wasCollapsed, ...rest } = prev;
        const next = { ...rest, [newName]: Boolean(wasCollapsed) };
        try { localStorage.setItem('fmsort_collapsed_categories', JSON.stringify(next)); } catch {}
        return next;
      });
      await loadTree(activeNodeIdRef.current || undefined);
      showToast(`Renamed category "${oldName}" to "${newName}"`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to rename category');
    }
  };

  // Deleting a category only removes the grouping: its folders become uncategorized, nothing is deleted
  const handleDeleteCategory = async (category: string) => {
    const members = collectNodesInCategory(category);
    const msg = members.length > 0
      ? `Delete category "${category}"? Its ${members.length} folder(s) will be kept and become uncategorized.`
      : `Delete empty category "${category}"?`;
    if (!confirm(msg)) return;
    try {
      for (const n of members) {
        await updateNode(n.id, { category: null });
      }
      setCustomCategories(prev => {
        const next = prev.filter(c => c !== category);
        persistCustomCategories(next);
        return next;
      });
      await loadTree(activeNodeIdRef.current || undefined);
      showToast(`Deleted category "${category}"`);
    } catch (err: any) {
      showToast(err?.message || 'Failed to delete category');
    }
  };

  const moveCrateOrder = async (nodeId: string, direction: 'up' | 'down', e: React.MouseEvent) => {
    e.stopPropagation();
    const node = findNodeById(tree, nodeId);
    if (!node) return;
    const parent = node.parent_id ? findNodeById(tree, node.parent_id) : null;
    const siblings = parent ? (parent.children || []) : tree;
    const idx = siblings.findIndex(s => s.id === nodeId);
    if (idx === -1) return;
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1;
    if (targetIdx < 0 || targetIdx >= siblings.length) return;

    const other = siblings[targetIdx];
    try {
      await Promise.all([
        updateNode(node.id, { sort_order: targetIdx }),
        updateNode(other.id, { sort_order: idx }),
      ]);
      await loadTree(activeNodeId);
      showToast(`Moved "${node.name}" ${direction}`);
    } catch {
      showToast('Failed to reorder folder');
    }
  };

  const movePinnedOrder = (idx: number, targetIdx: number) => {
    if (targetIdx < 0 || targetIdx >= pinnedCrateIds.length) return;
    setPinnedCrateIds(prev => {
      const copy = [...prev];
      const [removed] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, removed);
      try {
        localStorage.setItem('fmsort_pinned_crates', JSON.stringify(copy));
      } catch {}
      return copy;
    });
  };

  const openInNewWorkspace = (node: LibraryNode, switchTo: boolean = true) => {
    const existing = workspaces.find(ws => ws.nodeId === node.id);
    if (existing) {
      switchWorkspace(existing.id);
      showToast(`Switched to workspace "${node.name}"`);
      return;
    }

    const newWsId = `ws-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const newWs: Workspace = {
      id: newWsId,
      nodeId: node.id,
      history: [node.id],
      historyIndex: 0,
    };

    setWorkspaces(prev => [...prev, newWs]);
    if (switchTo) {
      setActiveWorkspaceId(newWsId);
      setActiveNodeId(node.id);
      setSelectedTrackIds(new Set());
      setSelectedNodeIds(new Set());
      window.history.replaceState({ nodeId: node.id, workspaceId: newWsId }, '', window.location.pathname);
    }
    showToast(`Opened "${node.name}" in new workspace`);
  };

  const switchWorkspace = (wsId: string, isDragging = false) => {
    const ws = workspaces.find(w => w.id === wsId);
    if (!ws) return;
    activeWorkspaceIdRef.current = ws.id;
    activeNodeIdRef.current = ws.nodeId;
    setActiveWorkspaceId(ws.id);
    setActiveNodeId(ws.nodeId);
    if (!isDragging) {
      setSelectedTrackIds(new Set());
      setSelectedNodeIds(new Set());
    }
    window.history.replaceState({ nodeId: ws.nodeId, workspaceId: ws.id }, '', window.location.pathname);
  };

  const findArtistInLibrary = (nodes: LibraryNode[], artistName: string): LibraryNode | null => {
    if (!artistName || !artistName.trim()) return null;
    const cleanTarget = artistName.trim().toLowerCase();

    let firstArtistMatch: LibraryNode | null = null;
    let firstFolderMatch: LibraryNode | null = null;

    const traverse = (items: LibraryNode[]): boolean => {
      for (const item of items) {
        if (item.id === SYSTEM_RECENTLY_PLAYED_ID || item.id.startsWith('discover:')) {
          continue;
        }
        const itemName = item.name.trim().toLowerCase();
        if (itemName === cleanTarget) {
          if (item.type === 'Artist') {
            firstArtistMatch = item;
            return true;
          } else if (!firstFolderMatch) {
            firstFolderMatch = item;
          }
        }
        if (item.children && item.children.length > 0) {
          if (traverse(item.children)) return true;
        }
      }
      return false;
    };

    traverse(nodes);
    return firstArtistMatch || firstFolderMatch;
  };

  const findAlbumInLibrary = (nodes: LibraryNode[], albumName: string, artistName?: string): LibraryNode | null => {
    if (!albumName || !albumName.trim()) return null;
    const cleanAlbum = albumName.trim().toLowerCase();
    const cleanArtist = artistName ? artistName.trim().toLowerCase() : '';

    let exactMatch: LibraryNode | null = null;
    let titleOnlyMatch: LibraryNode | null = null;

    const traverse = (items: LibraryNode[], parentName = ''): boolean => {
      for (const item of items) {
        if (item.id === SYSTEM_RECENTLY_PLAYED_ID || item.id.startsWith('discover:')) {
          continue;
        }
        const itemName = item.name.trim().toLowerCase();
        if (itemName === cleanAlbum) {
          const parentMatchesArtist = cleanArtist && parentName && parentName.toLowerCase() === cleanArtist;
          const tracksMatchArtist = cleanArtist && Boolean(item.tracks?.some(t => t.a && t.a.trim().toLowerCase() === cleanArtist));

          if (parentMatchesArtist || tracksMatchArtist) {
            exactMatch = item;
            return true;
          }
          if (!titleOnlyMatch) {
            titleOnlyMatch = item;
          }
        }
        if (item.children && item.children.length > 0) {
          if (traverse(item.children, item.name)) return true;
        }
      }
      return false;
    };

    traverse(nodes);
    return exactMatch || titleOnlyMatch;
  };

  const handleNavigateToArtist = async (artistName: string) => {
    if (!artistName || !artistName.trim()) return;
    const cleanName = artistName.trim();

    // 1. Check user's library first (earliest / first created)
    const libArtist = findArtistInLibrary(tree, cleanName);
    if (libArtist) {
      const existingWs = workspaces.find(ws => ws.nodeId === libArtist.id);
      if (existingWs) {
        switchWorkspace(existingWs.id);
      } else {
        selectNode(libArtist);
      }
      showToast(`Opened "${libArtist.name}" in Library`);
      return;
    }

    // 2. Discover mode fallback
    showToast(`Looking up "${cleanName}" in Discover...`);
    try {
      const results = await searchDiscover(cleanName);
      const matchedArtist =
        results.artists.find(a => a.name.toLowerCase() === cleanName.toLowerCase()) ||
        results.artists[0];

      if (!matchedArtist) {
        showToast(`Artist "${cleanName}" not found in Discover`);
        return;
      }

      const details = await fetchDiscoverArtistDetails(matchedArtist.id);
      if (!details) {
        showToast(`Failed to load details for "${cleanName}"`);
        return;
      }
      const node = discoverArtistToNode(details);
      setDiscoverNode(node);
      selectNode(node);
      showToast(`Opened "${details.name}" in Discover`);
    } catch (err) {
      console.warn('handleNavigateToArtist error:', err);
      showToast(`Failed to navigate to "${cleanName}"`);
    }
  };

  const handleNavigateToAlbum = async (albumName: string, artistName?: string) => {
    if (!albumName || !albumName.trim()) return;
    const cleanAlbum = albumName.trim();
    const cleanArtist = artistName ? artistName.trim() : '';

    // 1. Check user's library first (earliest / first created)
    const libAlbum = findAlbumInLibrary(tree, cleanAlbum, cleanArtist);
    if (libAlbum) {
      const existingWs = workspaces.find(ws => ws.nodeId === libAlbum.id);
      if (existingWs) {
        switchWorkspace(existingWs.id);
      } else {
        selectNode(libAlbum);
      }
      showToast(`Opened "${libAlbum.name}" in Library`);
      return;
    }

    // 2. Discover mode fallback
    const query = cleanArtist ? `${cleanArtist} ${cleanAlbum}` : cleanAlbum;
    showToast(`Looking up "${cleanAlbum}" in Discover...`);
    try {
      const results = await searchDiscover(query);
      const matchedAlbum =
        results.albums.find(a => {
          const titleMatch = a.title.toLowerCase() === cleanAlbum.toLowerCase();
          if (cleanArtist && a.artist) {
            return titleMatch && a.artist.toLowerCase() === cleanArtist.toLowerCase();
          }
          return titleMatch;
        }) || results.albums[0];

      if (!matchedAlbum) {
        showToast(`Album "${cleanAlbum}" not found in Discover`);
        return;
      }

      const details = await fetchDiscoverAlbumDetails(matchedAlbum.id);
      if (!details) {
        showToast(`Failed to load details for "${cleanAlbum}"`);
        return;
      }
      const node = discoverAlbumToNode(details);
      setDiscoverNode(node);
      selectNode(node);
      showToast(`Opened "${details.title}" in Discover`);
    } catch (err) {
      console.warn('handleNavigateToAlbum error:', err);
      showToast(`Failed to navigate to "${cleanAlbum}"`);
    }
  };

  const handleJumpToAlbum = async (track: Track) => {
    if (!track) return;
    let albumNode: LibraryNode | null = null;
    if (track.node_id && track.node_id !== SYSTEM_RECENTLY_PLAYED_ID && !track.node_id.startsWith('discover:')) {
      albumNode = findNodeById(tree, track.node_id);
    }
    if (!albumNode && track.al) {
      albumNode = findAlbumInLibrary(tree, track.al, track.a);
    }

    if (albumNode) {
      const existingWs = workspaces.find(ws => ws.nodeId === albumNode!.id);
      if (existingWs) {
        switchWorkspace(existingWs.id);
        const path = findNodePath(tree, albumNode.id) || [];
        setOpenNodes(prev => {
          const next = { ...prev };
          for (const p of path) next[p.id] = true;
          return next;
        });
        showToast(`Switched to workspace "${albumNode.name}"`);
      } else {
        selectNode(albumNode);
        showToast(`Opened album "${albumNode.name}"`);
      }
    } else {
      await handleNavigateToAlbum(track.al || track.t, track.a);
    }
  };

  const handleSyncDeezerRecentlyPlayed = async (): Promise<{ success: boolean; count: number; error?: string; message?: string }> => {
    if (isSyncingHistory) return { success: false, count: 0, message: 'Sync already in progress' };
    setIsSyncingHistory(true);
    showToast('Syncing Deezer recently played history...');
    try {
      const res = await syncDeezerRecentlyPlayed(deezerSession?.arl, true);
      if (res.success) {
        if (res.count > 0) {
          showToast(`Recently Played synced (${res.count} tracks)`);
        } else {
          showToast(res.message || 'Recently played is up to date (no new tracks)');
        }
        await loadTree(activeNodeIdRef.current || undefined);
        return { success: true, count: res.count, message: res.message };
      } else {
        const errMsg = res.error || 'Failed to sync recently played';
        showToast(errMsg);
        return { success: false, count: 0, error: errMsg };
      }
    } catch (err: any) {
      console.error('Failed to sync Deezer recently played:', err);
      const errMsg = err?.message || 'Failed to sync Deezer recently played';
      showToast(errMsg);
      return { success: false, count: 0, error: errMsg };
    } finally {
      setIsSyncingHistory(false);
    }
  };

  // Periodic Deezer Recently Played Sync Loop (45s+ rate limit compliant)
  useEffect(() => {
    if (!appSettings.syncDeezerRecentlyPlayed || !deezerSession?.isLinked || !deezerSession?.arl) {
      return;
    }

    let isMounted = true;
    const runSync = async () => {
      try {
        const res = await syncDeezerRecentlyPlayed(deezerSession.arl);
        if (isMounted && res.success) {
          await loadTree(activeNodeIdRef.current || undefined);
        }
      } catch (err: any) {
        console.warn('[Deezer Recently Played periodic sync warning]', err?.message);
      }
    };

    // Initial sync
    runSync();

    // 90s interval strictly within rate limits
    const intervalId = setInterval(runSync, 90 * 1000);

    return () => {
      isMounted = false;
      clearInterval(intervalId);
    };
  }, [appSettings.syncDeezerRecentlyPlayed, deezerSession?.isLinked, deezerSession?.arl]);

  const closeWorkspace = (wsId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (workspaces.length <= 1) {
      if (tree.length > 0 && activeNodeId !== tree[0].id) {
        selectNode(tree[0]);
        showToast('Reset workspace to library root');
      }
      return;
    }

    const idx = workspaces.findIndex(w => w.id === wsId);
    const remaining = workspaces.filter(w => w.id !== wsId);
    setWorkspaces(remaining);

    if (activeWorkspaceId === wsId) {
      const newIdx = Math.max(0, idx - 1);
      const nextWs = remaining[newIdx];
      activeWorkspaceIdRef.current = nextWs.id;
      activeNodeIdRef.current = nextWs.nodeId;
      setActiveWorkspaceId(nextWs.id);
      setActiveNodeId(nextWs.nodeId);
      window.history.replaceState({ nodeId: nextWs.nodeId, workspaceId: nextWs.id }, '', window.location.pathname);
    }
  };

  const handleWorkspaceChipDragOver = (e: React.DragEvent, wsId: string) => {
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    if (isWorkspaceDropTarget !== wsId) {
      setIsWorkspaceDropTarget(wsId);
    }
  };

  const handleWorkspaceChipDragEnter = (e: React.DragEvent, wsId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setIsWorkspaceDropTarget(wsId);
    if (dragHoverTimeoutRef.current) clearTimeout(dragHoverTimeoutRef.current);
    // Spring-loaded workspace hover switch: 180ms feels instantaneous and responsive
    dragHoverTimeoutRef.current = setTimeout(() => {
      isSwitchingWorkspaceDragRef.current = true;
      switchWorkspace(wsId, true);
      setTimeout(() => {
        isSwitchingWorkspaceDragRef.current = false;
      }, 350);
    }, 180);
  };

  const handleWorkspaceChipDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const currentTarget = e.currentTarget as HTMLElement;
    const related = e.relatedTarget as Node | null;
    if (related && currentTarget.contains(related)) {
      return; // Still inside chip
    }
    if (dragHoverTimeoutRef.current) {
      clearTimeout(dragHoverTimeoutRef.current);
      dragHoverTimeoutRef.current = null;
    }
    setIsWorkspaceDropTarget(null);
  };

  const handleWorkspaceChipDrop = async (e: React.DragEvent, wsId: string) => {
    e.preventDefault();
    e.stopPropagation();
    if (dragHoverTimeoutRef.current) {
      clearTimeout(dragHoverTimeoutRef.current);
      dragHoverTimeoutRef.current = null;
    }
    setIsWorkspaceDropTarget(null);

    const targetWs = workspaces.find(w => w.id === wsId);
    if (!targetWs) return;
    const targetNode = findNodeById(tree, targetWs.nodeId);
    if (!targetNode) return;

    // Switch to target workspace
    switchWorkspace(wsId);

    // 0. Dropped item from music search panel
    if (await handleSearchItemDrop(e, targetNode)) {
      return;
    }

    const trackIds = getDraggedTrackIds(e);
    const nodeIds = getDraggedNodeIds(e);

    if (trackIds.length > 0) {
      try {
        await moveTracksBatch(trackIds, targetNode.id);
        showToast(`Moved ${trackIds.length} track${trackIds.length > 1 ? 's' : ''} into "${targetNode.name}"`);
        clearDragState();
        setSelectedTrackIds(new Set());
        await loadTree(targetNode.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move tracks into workspace');
        clearDragState();
      }
      return;
    }

    if (nodeIds.length > 0) {
      const validIds = nodeIds.filter(
        id => id !== targetNode.id && !isDescendant(tree, id, targetNode.id)
      );
      if (validIds.length === 0) {
        showToast('Cannot move a container into its own subfolder');
        clearDragState();
        return;
      }
      try {
        await Promise.all(validIds.map(id => updateNode(id, { parent_id: targetNode.id })));
        const label = validIds.length === 1
          ? `"${findNodeById(tree, validIds[0])?.name || 'Container'}"`
          : `${validIds.length} containers`;
        showToast(`Moved ${label} into "${targetNode.name}"`);
        clearDragState();
        setSelectedNodeIds(new Set());
        await loadTree(targetNode.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move container into workspace');
        clearDragState();
      }
      return;
    }

    clearDragState();
  };

  // Workspace Dock Tray Drag & Drop (Drop containers or tracks into workspace drawer to open as new workspace window)
  const handleWorkspaceTrayDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (!isDockTrayDropTarget) {
      setIsDockTrayDropTarget(true);
    }
  };

  const handleWorkspaceTrayDragLeave = (e: React.DragEvent) => {
    const related = e.relatedTarget as Node | null;
    if (related && (e.currentTarget as Node).contains(related)) {
      return;
    }
    setIsDockTrayDropTarget(false);
  };

  const handleWorkspaceTrayDrop = (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDockTrayDropTarget(false);
    setIsWorkspaceDropTarget(null);

    const nodeIds = getDraggedNodeIds(e);
    const trackIds = getDraggedTrackIds(e);

    // If containers/nodes dropped from lib drawer or item UI table:
    if (nodeIds.length > 0) {
      const nodesToOpen = nodeIds.map(id => findNodeById(tree, id)).filter(Boolean) as LibraryNode[];
      if (nodesToOpen.length > 0) {
        nodesToOpen.forEach((node, idx) => {
          openInNewWorkspace(node, idx === nodesToOpen.length - 1);
        });
        clearDragState();
        return;
      }
    }

    // If tracks dropped from item UI table:
    if (trackIds.length > 0) {
      const firstTrack = activeFlatTracks.find(t => trackIds.includes(t.id));
      if (firstTrack?.al) {
        const albumNode = allContainers.find(
          c => c.type === 'Album' && c.name.toLowerCase() === firstTrack.al.toLowerCase()
        );
        if (albumNode) {
          openInNewWorkspace(albumNode);
          clearDragState();
          return;
        }
      }
      if (activeNode) {
        openInNewWorkspace(activeNode);
        clearDragState();
        return;
      }
    }

    clearDragState();
  };

  // 5-click counter to snap library drawer back to default location
  const libClickCountRef = useRef({ count: 0, timer: 0 });
  const handleLibHeaderClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button') || target.closest('input')) return;

    const now = Date.now();
    if (now - libClickCountRef.current.timer > 2000) {
      libClickCountRef.current.count = 0;
    }
    libClickCountRef.current.timer = now;
    libClickCountRef.current.count += 1;

    if (e.detail === 5 || libClickCountRef.current.count >= 5) {
      libClickCountRef.current.count = 0;
      setMenuPosition(null);
      setLibDockSide('floating');
      try {
        localStorage.setItem('fmsort_lib_dock_side', 'floating');
      } catch {}
    }
  };

  // 5-click counter to snap workspace drawer back to default location
  const wsClickCountRef = useRef({ count: 0, timer: 0 });
  const handleWsDockClick = (e: React.MouseEvent) => {
    const target = e.target as HTMLElement;
    if (
      target.closest('button') ||
      target.closest('input') ||
      target.closest('.selection-popup-bar') ||
      target.closest('.workspace-picker-popover')
    ) {
      return;
    }

    const now = Date.now();
    if (now - wsClickCountRef.current.timer > 2000) {
      wsClickCountRef.current.count = 0;
    }
    wsClickCountRef.current.timer = now;
    wsClickCountRef.current.count += 1;

    if (e.detail === 5 || wsClickCountRef.current.count >= 5) {
      wsClickCountRef.current.count = 0;
      setWsDrawerPosition(null);
      setControlDrawerOpenBelow(false);
      setControlDrawerAlignRight(false);
    }
  };

  // Navigational Submenu Drag & Move with Screen Clamping, Edge Snapping to Left/Right Real Sidebar
  const handleLibDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('input') || target.closest('button')) return;

    e.preventDefault();
    e.stopPropagation();

    const libEl = dropdownContainerRef.current;
    if (!libEl) return;
    const rect = libEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    isDraggingMenuRef.current = true;
    setIsInteracting(true);
    const initialPos = clampMenuCoordinates(rect.left, rect.top, rect.width, rect.height);
    setMenuPosition(initialPos);

    const handleMouseMove = (moveEv: MouseEvent) => {
      moveEv.preventDefault();
      const clamped = clampMenuCoordinates(
        moveEv.clientX - offsetX,
        moveEv.clientY - offsetY,
        rect.width,
        rect.height
      );
      setMenuPosition(clamped);

      // Edge snapping detection (left or right dock)
      if (moveEv.clientX <= 56) {
        setSnapGhostSide('left');
      } else if (moveEv.clientX >= window.innerWidth - 56) {
        setSnapGhostSide('right');
      } else {
        setSnapGhostSide(null);
      }
    };

    const handleMouseUp = (upEv: MouseEvent) => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);

      if (upEv.clientX <= 56) {
        setLibDockSide('left');
        setMenuPosition(null);
        setSnapGhostSide(null);
        try {
          localStorage.setItem('fmsort_lib_dock_side', 'left');
        } catch {}
      } else if (upEv.clientX >= window.innerWidth - 56) {
        setLibDockSide('right');
        setMenuPosition(null);
        setSnapGhostSide(null);
        try {
          localStorage.setItem('fmsort_lib_dock_side', 'right');
        } catch {}
      } else {
        setSnapGhostSide(null);
      }

      setTimeout(() => {
        isDraggingMenuRef.current = false;
        setIsInteracting(false);
      }, 60);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Undock a docked sidebar by dragging its header away from the edge
  const handleDockedHeaderDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (target.closest('input') || target.closest('button')) return;

    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    let hasUndocked = false;

    const handleMouseMove = (moveEv: MouseEvent) => {
      const dx = Math.abs(moveEv.clientX - startX);
      const dy = Math.abs(moveEv.clientY - startY);
      if (!hasUndocked && (dx > 16 || dy > 16)) {
        hasUndocked = true;
        setLibDockSide('floating');
        isDraggingMenuRef.current = true;
        setIsInteracting(true);
      }

      if (hasUndocked) {
        const clamped = clampMenuCoordinates(
          moveEv.clientX - 140,
          moveEv.clientY - 20,
          menuWidth,
          menuHeight
        );
        setMenuPosition(clamped);

        if (moveEv.clientX <= 56) {
          setSnapGhostSide('left');
        } else if (moveEv.clientX >= window.innerWidth - 56) {
          setSnapGhostSide('right');
        } else {
          setSnapGhostSide(null);
        }
      }
    };

    const handleMouseUp = (upEv: MouseEvent) => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);

      if (hasUndocked) {
        if (upEv.clientX <= 56) {
          setLibDockSide('left');
          setMenuPosition(null);
          try {
            localStorage.setItem('fmsort_lib_dock_side', 'left');
          } catch {}
        } else if (upEv.clientX >= window.innerWidth - 56) {
          setLibDockSide('right');
          setMenuPosition(null);
          try {
            localStorage.setItem('fmsort_lib_dock_side', 'right');
          } catch {}
        } else {
          setLibDockSide('floating');
          try {
            localStorage.setItem('fmsort_lib_dock_side', 'floating');
          } catch {}
        }
        setSnapGhostSide(null);
        setTimeout(() => {
          isDraggingMenuRef.current = false;
          setIsInteracting(false);
        }, 60);
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Resize docked sidebar width
  const handleSidebarResizeStart = (e: React.MouseEvent, side: 'left' | 'right') => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startW = menuWidth;
    let latestW = startW;
    isResizingDrawerRef.current = true;
    setIsInteracting(true);

    const handleMouseMove = (moveEv: MouseEvent) => {
      moveEv.preventDefault();
      const deltaX = side === 'left' ? (moveEv.clientX - startX) : (startX - moveEv.clientX);
      const maxSidebarW = Math.max(260, Math.min(500, window.innerWidth - 440));
      const newW = Math.max(220, Math.min(maxSidebarW, startW + deltaX));
      latestW = Math.round(newW);
      setMenuWidth(latestW);
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      try {
        localStorage.setItem('fmsort_docked_sidebar_width', String(latestW));
        localStorage.setItem('fmsort_lib_dock_side', side);
      } catch {}
      setTimeout(() => {
        isResizingDrawerRef.current = false;
        setIsInteracting(false);
      }, 60);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Workspace Drawer Independent Drag & Move with Screen Clamping
  const handleWsDragStart = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement;
    if (
      target.closest('input') ||
      target.closest('button') ||
      target.closest('.workspace-chip') ||
      target.closest('.selection-popup-bar')
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const dockEl = workspacesDockRef.current;
    if (!dockEl) return;
    const rect = dockEl.getBoundingClientRect();
    const offsetX = e.clientX - rect.left;
    const offsetY = e.clientY - rect.top;

    isDraggingWsRef.current = true;
    setIsInteractingWs(true);
    const initialPos = clampMenuCoordinates(rect.left, rect.top, rect.width, rect.height);
    setWsDrawerPosition(initialPos);

    const handleMouseMove = (moveEv: MouseEvent) => {
      moveEv.preventDefault();
      const clamped = clampMenuCoordinates(
        moveEv.clientX - offsetX,
        moveEv.clientY - offsetY,
        rect.width,
        rect.height
      );
      setWsDrawerPosition(clamped);
      setControlDrawerOpenBelow(clamped.y < 54);
      setControlDrawerAlignRight(clamped.x + 460 > window.innerWidth - 12);
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      setTimeout(() => {
        isDraggingWsRef.current = false;
        setIsInteractingWs(false);
      }, 60);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Library Window Vertical Resizing from Any Corner
  const handleLibResizeStart = (
    e: React.MouseEvent,
    corner: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right' | 'top' | 'corner'
  ) => {
    e.preventDefault();
    e.stopPropagation();
    isResizingDrawerRef.current = true;
    setIsInteracting(true);

    const startY = e.clientY;
    const startHeight = menuHeight;
    const rect = dropdownContainerRef.current?.getBoundingClientRect();
    const currentTop = rect ? rect.top : (menuPosition?.y || 100);
    const currentLeft = rect ? rect.left : (menuPosition?.x || 16);
    const startPos = menuPosition ? { ...menuPosition } : { x: currentLeft, y: currentTop };

    const isTopCorner = corner === 'top-left' || corner === 'top-right' || corner === 'top';

    const handleMouseMove = (moveEv: MouseEvent) => {
      moveEv.preventDefault();
      const deltaY = moveEv.clientY - startY;
      let newHeight = startHeight;

      const visibleCount = flattenVisibleTree(displayedNavNodes, openNodes).length;
      const calculatedNeededH = 67 + Math.max(1, visibleCount) * 28;

      if (isTopCorner) {
        // Dragging top corners upward increases height
        const proposedHeight = startHeight - deltaY;
        const maxHeight = Math.max(260, startPos.y + startHeight - 10);
        const minAllowedHeight = Math.min(maxHeight, calculatedNeededH);
        newHeight = Math.max(minAllowedHeight, Math.min(maxHeight, proposedHeight));

        if (menuPosition) {
          const newY = Math.max(10, startPos.y - (newHeight - startHeight));
          setMenuPosition({ x: startPos.x, y: Math.round(newY) });
        }
      } else {
        // Dragging bottom corners downward increases height
        const proposedHeight = startHeight + deltaY;
        const maxHeight = window.innerHeight - startPos.y - 10;
        const minAllowedHeight = Math.min(maxHeight, calculatedNeededH);
        newHeight = Math.max(minAllowedHeight, Math.min(maxHeight, proposedHeight));
      }

      setMenuHeight(Math.round(newHeight));
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      setTimeout(() => {
        isResizingDrawerRef.current = false;
        setIsInteracting(false);
      }, 50);
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const loadTree = async (preferredNodeId?: string) => {
    try {
      await clientEnsureSystemItems().catch(() => {});
      const data = await fetchTree();
      setTree(data);

      const curWsId = activeWorkspaceIdRef.current || activeWorkspaceId;
      const curActiveNodeId = activeNodeIdRef.current || activeNodeId;

      let targetId = '';
      if (preferredNodeId && (findNodeById(data, preferredNodeId) || preferredNodeId.startsWith('discover:'))) {
        targetId = preferredNodeId;
      } else if (curActiveNodeId && (findNodeById(data, curActiveNodeId) || curActiveNodeId.startsWith('discover:'))) {
        targetId = curActiveNodeId;
      } else {
        const curWs = workspaces.find(w => w.id === curWsId);
        if (curWs && curWs.nodeId && findNodeById(data, curWs.nodeId)) {
          targetId = curWs.nodeId;
        } else {
          const historyNodeId = window.history.state?.nodeId;
          if (historyNodeId && findNodeById(data, historyNodeId)) {
            targetId = historyNodeId;
          } else if (data.length > 0) {
            targetId = data[0].id;
          }
        }
      }

      if (targetId) {
        setActiveNodeId(targetId);
        activeNodeIdRef.current = targetId;
        setWorkspaces(prev => {
          const updated = prev.map(ws => {
            if (ws.id === curWsId) {
              return {
                ...ws,
                nodeId: targetId,
                history: ws.history.length === 0 ? [targetId] : ws.history,
              };
            }
            if ((!ws.nodeId || !findNodeById(data, ws.nodeId)) && data.length > 0) {
              return {
                ...ws,
                nodeId: data[0].id,
                history: ws.history.length === 0 ? [data[0].id] : ws.history,
              };
            }
            return ws;
          });
          try {
            localStorage.setItem('fmsort_workspaces', JSON.stringify(updated));
          } catch {}
          return updated;
        });
        window.history.replaceState({ nodeId: targetId, workspaceId: curWsId }, '', window.location.pathname);
      }
    } catch (err) {
      console.error('Failed to load library:', err);
    } finally {
      setLoading(false);
    }
  };

  // Browser Back/Forward navigation without URL slugs
  useEffect(() => {
    const handlePopState = (e: PopStateEvent) => {
      const targetWsId = e.state?.workspaceId;
      if (targetWsId && workspaces.some(w => w.id === targetWsId)) {
        setActiveWorkspaceId(targetWsId);
      }
      const targetId = e.state?.nodeId;
      if (targetId) {
        const targetNode = findNodeById(tree, targetId);
        if (targetNode) {
          selectNode(targetNode, false);
          return;
        }
      }
      if (tree.length > 0) {
        selectNode(tree[0], false);
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, [tree, workspaces]);

  useEffect(() => {
    loadTree();
    fetchSettings()
      .then(s => {
        if (typeof s.statusEnabled === 'boolean') {
          setStatusEnabled(s.statusEnabled);
          try {
            localStorage.setItem('fmsort_status_enabled', String(s.statusEnabled));
          } catch {}
        }
        if (Array.isArray(s.completedAlbumKeys)) {
          setCompletedAlbumKeys(new Set(s.completedAlbumKeys));
          try {
            localStorage.setItem('fmsort_completed_album_keys', JSON.stringify(s.completedAlbumKeys));
          } catch {}
        }
        if (Array.isArray(s.completionFolderIds)) {
          setCompletionFolderIds(new Set(s.completionFolderIds));
          try {
            localStorage.setItem('fmsort_completion_folder_ids', JSON.stringify(s.completionFolderIds));
          } catch {}
        }
      })
      .catch(err => console.warn('Could not load settings:', err));
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('fmsort_cols', JSON.stringify(visibleColumns));
    } catch (e) {
      console.warn('Could not save column preferences', e);
    }
  }, [visibleColumns]);

  // Click outside to close menus
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (isDraggingMenuRef.current || isResizingDrawerRef.current || isDraggingWsRef.current) return;
      if (addMusicRef.current && !addMusicRef.current.contains(e.target as Node)) {
        setAddMusicMenuOpen(false);
      }
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
      if (!isMenuPinnedRef.current && treeDropdownOpen && libDockSide === 'floating') {
        const isClickInsideLib = dropdownContainerRef.current?.contains(e.target as Node);
        const isClickInsideDock = workspacesDockRef.current?.contains(e.target as Node);
        if (!isClickInsideLib && !isClickInsideDock) {
          setTreeDropdownOpen(false);
        }
      }
      if (
        workspacePickerRef.current &&
        !workspacePickerRef.current.contains(e.target as Node) &&
        !workspaceAddContainerRef.current?.contains(e.target as Node)
      ) {
        setWorkspacePickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [treeDropdownOpen, libDockSide]);

  // Keyboard shortcuts for Command Palette, Back navigation, and Workspace Dock
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setCommandPaletteOpen(true);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 't') {
        e.preventDefault();
        setWorkspacePickerOpen(prev => !prev);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'w') {
        e.preventDefault();
        closeWorkspace(activeWorkspaceId);
      } else if (e.ctrlKey && e.key === 'Tab') {
        e.preventDefault();
        const currentIdx = workspaces.findIndex(w => w.id === activeWorkspaceId);
        const nextIdx = e.shiftKey
          ? (currentIdx - 1 + workspaces.length) % workspaces.length
          : (currentIdx + 1) % workspaces.length;
        if (workspaces[nextIdx]) switchWorkspace(workspaces[nextIdx].id);
      } else if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key >= '1' && e.key <= '9') {
        const targetIdx = parseInt(e.key, 10) - 1;
        if (targetIdx < workspaces.length) {
          e.preventDefault();
          switchWorkspace(workspaces[targetIdx].id);
        }
      } else if (e.key === 'Escape') {
        if (!isMenuPinnedRef.current && libDockSide === 'floating') {
          setTreeDropdownOpen(false);
        }
        setWorkspacePickerOpen(false);
        setSelectedTrackIds(new Set());
        setSelectedNodeIds(new Set());
        setSelectMultipleMode(false);
        setContextMenu(prev => ({ ...prev, isOpen: false }));
        setImportModalOpen(false);
        setCommandPaletteOpen(false);
        setNewContainerOpen(false);
        setNewTrackOpen(false);
        setMoveTracksOpen(false);
        setNodeEditOpen(false);
        setNodeToEdit(null);
        setBackupOpen(false);
        setColumnMenuOpen(false);
        setAddMusicMenuOpen(false);
        setActiveTrack(null);
      } else if (
        (e.key === 'Backspace' || (e.altKey && e.key === 'ArrowLeft') || e.key === '[') &&
        !['INPUT', 'TEXTAREA'].includes((e.target as HTMLElement)?.tagName)
      ) {
        if (activeNodeId) {
          e.preventDefault();
          handleGoBack();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeNodeId, activePath, workspaces, activeWorkspaceId]);


  const handleImportSuggestedProject = async (project: SuggestedProject) => {
    if (!activeNode) return;
    try {
      showToast(`Importing "${project.title}"...`);
      await importUniversalRelease(
        project.source,
        project.id,
        activeNode.id,
        true,
        project.cover_url
      );
      showToast(`Added "${project.title}" to ${activeNode.name}`);
    } catch (err: any) {
      console.error('Failed to import project:', err);
      showToast(err.message || 'Failed to import project');
      throw err;
    }
  };

  const handleSelectDiscoverItem = async (item: DiscoverItem) => {
    setCommandPaletteOpen(false);
    try {
      if (item.kind === 'discover-artist') {
        const details = await fetchDiscoverArtistDetails(item.id);
        if (!details) {
          showToast(`Failed to load details for "${item.name}"`);
          return;
        }
        const node = discoverArtistToNode(details);
        setDiscoverNode(node);
        selectNode(node);
      } else if (item.kind === 'discover-album') {
        const details = await fetchDiscoverAlbumDetails(item.id);
        if (!details) {
          showToast(`Failed to load details for "${item.title}"`);
          return;
        }
        const node = discoverAlbumToNode(details);
        setDiscoverNode(node);
        selectNode(node);
      } else if (item.kind === 'discover-track') {
        if (item.albumId) {
          const details = await fetchDiscoverAlbumDetails(item.albumId);
          if (details) {
            const node = discoverAlbumToNode(details);
            setDiscoverNode(node);
            selectNode(node);
            const foundTrack =
              node.tracks.find(t => t.mb === `deezer-${item.id}` || t.t.toLowerCase() === item.title.toLowerCase()) ||
              node.tracks[0];
            if (foundTrack) {
              setSelectedTrackIds(new Set([foundTrack.id]));
              playerService.playTrack(foundTrack, node.tracks, deezerSession?.arl);
            }
            return;
          }
        }
        // Fallback: single track node
        const trackNode: LibraryNode = {
          id: `discover:track:${item.id}`,
          parent_id: null,
          type: 'Album',
          name: item.album || item.title,
          sort_order: 0,
          cover_url: item.cover,
          children: [],
          tracks: [
            {
              id: -Math.abs(Number(item.id)),
              node_id: `discover:track:${item.id}`,
              t: item.title,
              a: item.artist,
              al: item.album,
              y: item.year || 0,
              f: 'Digital',
              c: '—',
              bc: '—',
              mb: `deezer-${item.id}`,
              isrc: item.isrc || '',
              len: item.duration || 0,
              bpm: 0,
              key: '',
              sort_order: 0,
              cover_url: item.cover,
            },
          ],
        };
        setDiscoverNode(trackNode);
        selectNode(trackNode);
        setSelectedTrackIds(new Set([trackNode.tracks[0].id]));
        playerService.playTrack(trackNode.tracks[0], trackNode.tracks, deezerSession?.arl);
      }
    } catch (err: any) {
      console.warn('Discover item load error:', err);
    }
  };

  const handleSaveDiscoverToLibrary = async (targetNodeArg?: LibraryNode) => {
    const nodeToSave = targetNodeArg || activeNode;
    if (!nodeToSave || !nodeToSave.id.startsWith('discover:')) return;
    setSavingDiscover(true);
    try {
      const targetCrateId = selectedNodeId && selectedNodeId !== nodeToSave.id && !selectedNodeId.startsWith('discover:') ? selectedNodeId : 'root';
      if (nodeToSave.type === 'Album') {
        const albumIdMatch = nodeToSave.id.match(/^discover:album:(\d+)$/);
        if (albumIdMatch) {
          const releaseId = albumIdMatch[1];
          const res = await importUniversalRelease('deezer', releaseId, targetCrateId, true, nodeToSave.cover_url);
          await loadTree(res.destNodeId);
          setActiveNodeId(res.destNodeId);
          showToast(`Saved "${nodeToSave.name}" to your library!`);
          return;
        }
        // Fallback: create node and insert tracks manually
        const newAlbum = await createNode({
          parent_id: targetCrateId !== 'root' ? targetCrateId : null,
          type: 'Album',
          name: nodeToSave.name,
          cover_url: nodeToSave.cover_url || '',
        });
        for (let i = 0; i < (nodeToSave.tracks || []).length; i++) {
          const t = nodeToSave.tracks[i];
          await createTrack(newAlbum.id, {
            t: t.t,
            a: t.a,
            al: t.al,
            y: t.y,
            f: t.f,
            c: t.c,
            bc: t.bc,
            mb: t.mb,
            isrc: t.isrc,
            len: t.len,
            sort_order: i,
            cover_url: t.cover_url,
          });
        }
        await loadTree(newAlbum.id);
        setActiveNodeId(newAlbum.id);
        showToast(`Saved "${nodeToSave.name}" to your library!`);
      } else if (nodeToSave.type === 'Artist') {
        const res = await importArtistContainer(nodeToSave.name, targetCrateId, nodeToSave.cover_url);
        await loadTree(res.destNodeId);
        setActiveNodeId(res.destNodeId);
        showToast(`Saved artist "${nodeToSave.name}" to your library!`);
      }
    } catch (err: any) {
      console.warn('Failed to save discover item to library:', err);
      showToast(err?.message || 'Failed to save to library');
    } finally {
      setSavingDiscover(false);
    }
  };

  const handleEnrichActiveTracksIsrc = async () => {
    if (!activeFlatTracks.length) return;
    setEnrichingIsrc(true);
    try {
      const ids = activeFlatTracks.filter(t => !t.isrc || t.isrc === '—').map(t => t.id);
      await enrichAllIsrcs(ids);
      await loadTree(activeNodeId || undefined);
    } catch (err: any) {
      console.warn('Failed to resolve ISRCs:', err);
    } finally {
      setEnrichingIsrc(false);
    }
  };

  const handleSyncAlbumTracklist = async (targetAlbumId?: string) => {
    const albumId = targetAlbumId || (activeNode?.type === 'Album' ? activeNode.id : null);
    if (!albumId || albumId.startsWith('discover:')) return;
    setSyncingTracklist(true);
    try {
      const res = await syncAlbumTracklist(albumId);
      showToast(`Synced tracklist: ${res.totalTracks} tracks (${res.addedCount} added, ${res.updatedCount} updated)`);
      await loadTree(albumId);
    } catch (err: any) {
      console.warn('Failed to sync tracklist:', err);
      showToast(err?.message || 'Failed to sync tracklist');
    } finally {
      setSyncingTracklist(false);
    }
  };

  const handleDeduplicateAlbum = async (targetAlbumId?: string) => {
    const albumId = targetAlbumId || (activeNode?.type === 'Album' ? activeNode.id : null);
    if (!albumId || albumId.startsWith('discover:')) return;
    setDeduplicatingAlbumState(true);
    try {
      const res = await deduplicateAlbum(albumId);
      if (res.removedCount > 0) {
        showToast(`Deduplicated: removed ${res.removedCount} duplicate track${res.removedCount === 1 ? '' : 's'}`);
      } else {
        showToast('No duplicate tracks found. Track sequence verified.');
      }
      await loadTree(albumId);
    } catch (err: any) {
      console.warn('Failed to deduplicate album:', err);
      showToast(err?.message || 'Failed to deduplicate album');
    } finally {
      setDeduplicatingAlbumState(false);
    }
  };

  const activeAlbumHasDuplicates = useMemo(() => {
    if (!activeNode || activeNode.type !== 'Album' || activeNode.id.startsWith('discover:')) return false;
    const seenTitles = new Set<string>();
    const seenSortOrders = new Set<number>();
    for (const t of activeFlatTracks) {
      const norm = t.t.toLowerCase()
        .replace(/\s*[\(\[](?:feat\.?|featuring)[^\)\]]*[\)\]]/gi, '')
        .replace(/\s*-\s*(?:feat\.?|featuring).*$/gi, '')
        .replace(/\s*[\(\[](?:(?:\d{4}\s+)?(?:remaster(?:ed)?|digital master|album version|single version|radio edit|edit|mono|stereo|deluxe|bonus|live|expanded)[\s\w\/-]*|(?:\d{4}))[\)\]].*$/i, '')
        .replace(/\s*-\s*(?:(?:\d{4}\s+)?remaster(?:ed)?|digital master|album version|single version|radio edit|edit|mono|stereo).*$/i, '')
        .replace(/[^\w\s]/g, '')
        .trim();
      if (seenTitles.has(norm)) return true;
      seenTitles.add(norm);
      if (t.sort_order !== undefined && t.sort_order > 0) {
        if (seenSortOrders.has(t.sort_order)) return true;
        seenSortOrders.add(t.sort_order);
      }
    }
    return false;
  }, [activeNode, activeFlatTracks]);

  // Fetch & manage bigger Discogs art backdrop for active Album / Artist / Folder
  useEffect(() => {
    let isCurrent = true;
    if (!activeNode) {
      setHeroBackdrop(null);
      return;
    }

    // Folders never pull ambient backdrop from child album cover art (funky generative backdrop instead)
    if (activeNode.type === 'Folder') {
      setHeroBackdrop(null);
      return;
    }

    if (activeNode.type !== 'Album' && activeNode.type !== 'Artist') {
      setHeroBackdrop(null);
      return;
    }

    // When completion tracking is active for this album, uncompleted albums do not display their ambient backdrop
    const activeArtist = activeNode.tracks?.[0]?.a || (activePath.length > 1 && activePath[activePath.length - 2]?.type === 'Artist' ? activePath[activePath.length - 2].name : '');
    const isActiveAlbumCompleted = isAlbumCompleted(activeArtist, activeNode.name, completedAlbumKeys);
    if (isNodeCompletionEnabled(activeNode.id) && activeNode.type === 'Album' && !isActiveAlbumCompleted) {
      setHeroBackdrop(null);
      return;
    }

    // 1. Initial immediate backdrop from node's cover or track's cover (only for single albums)
    const immediateCover = activeNode.cover_url || (activeNode.type === 'Album' ? activeNode.tracks?.[0]?.cover_url : null) || null;
    setHeroBackdrop(immediateCover);

    // 2. Fetch bigger art from Discogs
    const queryType = activeNode.type === 'Artist' ? 'artist' : 'release';
    const cleanQueryName = activeNode.name.replace(/\s*[\(\[](?:(?:\d{4}\s+)?(?:digital|master|remaster(?:ed)?|deluxe|anniversary|expanded|bonus|edition|version|reissue|definitive|mono|stereo|special|collector'?s|live|explicit|clean|vinyl|lp|cd|single|ep)[\s\w-]*|(?:\d{4}))[\)\]].*$/i, '').trim() || activeNode.name;
    fetchDiscogsArtwork(cleanQueryName, queryType)
      .then(art => {
        if (!isCurrent) return;
        if (art && art.cover_image) {
          setHeroBackdrop(art.cover_image);
          // Persist onto node if none was set (only for saved library nodes)
          if (!activeNode.id.startsWith('discover:') && !activeNode.cover_url) {
            updateNode(activeNode.id, { cover_url: art.cover_image }).catch(() => {});
          }
        }
      })
      .catch(() => {});

    return () => {
      isCurrent = false;
    };
  }, [activeNode?.id, activeNode?.name, activeNode?.type, activeNode?.cover_url, isNodeCompletionEnabled, completedAlbumKeys]);

  // Reset artist profile state on container change (auto-collapsed by default)
  useEffect(() => {
    setArtistInfoExpanded(false);
    setArtistProfile(null);
    setLoadingProfile(false);
  }, [activeNode?.id]);

  const handleToggleArtistInfo = async () => {
    const next = !artistInfoExpanded;
    setArtistInfoExpanded(next);

    // Only load from network at the point in time the user uncollapses it
    if (next && !artistProfile && !loadingProfile && activeNode?.name) {
      setLoadingProfile(true);
      try {
        const profile = await fetchArtistProfile(activeNode.name);
        setArtistProfile(profile);
        if (profile?.backdropUrl && !activeNode.cover_url) {
          setHeroBackdrop(profile.backdropUrl);
        }
      } catch (err) {
        console.warn('Failed to load artist profile:', err);
      } finally {
        setLoadingProfile(false);
      }
    }
  };

  // Context Menu Trigger Handlers
  const handleTrackContextMenu = (e: React.MouseEvent, track: Track) => {
    if (appSettings.disableContextMenu || e.shiftKey) return;
    e.preventDefault();
    e.stopPropagation();

    const isMulti = selectedTrackIds.has(track.id) && selectedTrackIds.size > 1;
    let activeTrackSelection = selectedTrackIds;
    if (!selectedTrackIds.has(track.id) && !isMulti) {
      activeTrackSelection = new Set([track.id]);
      setSelectedTrackIds(activeTrackSelection);
    }

    const currentSelectedTracks = activeFlatTracks.filter(t => activeTrackSelection.has(t.id));

    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      target: {
        type: 'track',
        track,
        isMulti,
        count: isMulti ? activeTrackSelection.size : 1,
        selectedTracks: currentSelectedTracks.length > 0 ? currentSelectedTracks : [track],
      },
    });
  };

  const handleNodeContextMenu = (e: React.MouseEvent, node: LibraryNode) => {
    if (appSettings.disableContextMenu) return;
    e.preventDefault();
    e.stopPropagation();

    const isMulti = selectedNodeIds.has(node.id) && selectedNodeIds.size > 1;
    let activeSelection = selectedNodeIds;
    if (!selectedNodeIds.has(node.id) && !isMulti) {
      activeSelection = new Set([node.id]);
      setSelectedNodeIds(activeSelection);
    }

    const currentSelectedNodes = Array.from(activeSelection)
      .map(id => findNodeById(tree, id))
      .filter((n): n is LibraryNode => Boolean(n));

    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      target: {
        type: 'node',
        node,
        isMulti,
        count: isMulti ? activeSelection.size : 1,
        selectedNodes: currentSelectedNodes,
      },
    });
  };

  const handleTableContextMenu = (e: React.MouseEvent) => {
    if (appSettings.disableContextMenu || e.shiftKey) return;
    if ((e.target as HTMLElement).closest('.t') || (e.target as HTMLElement).closest('.folder-item-hero-row') || (e.target as HTMLElement).closest('.h')) return;
    e.preventDefault();

    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      target: {
        type: 'table',
        activeNode,
      },
    });
  };

  const handleSidebarContextMenu = (e: React.MouseEvent) => {
    if (appSettings.disableContextMenu || e.shiftKey) return;
    if ((e.target as HTMLElement).closest('.n')) return;
    e.preventDefault();

    setContextMenu({
      isOpen: true,
      x: e.clientX,
      y: e.clientY,
      target: {
        type: 'sidebar',
      },
    });
  };

  const handleResolveIsrcAction = async (track: Track) => {
    if (track.node_id === SYSTEM_RECENTLY_PLAYED_ID || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Cannot modify metadata in Recently Played (read-only)');
      return;
    }
    showToast(`Searching ISRC for "${track.t}"...`);
    try {
      const res = await enrichTrackIsrc(track.id);
      if (res.updated) {
        showToast(`ISRC resolved: ${res.isrc}`);
        await loadTree(activeNodeId || undefined);
      } else {
        showToast('No ISRC found in digital music catalog');
      }
    } catch {
      showToast('Failed to resolve ISRC');
    }
  };

  const handleBatchResolveIsrcAction = async () => {
    if (activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Cannot modify metadata in Recently Played (read-only)');
      return;
    }
    const ids = Array.from(selectedTrackIds);
    if (ids.length === 0) return;
    showToast(`Resolving ISRCs for ${ids.length} tracks...`);
    try {
      const res = await enrichAllIsrcs(ids);
      showToast(`Resolved ${res.updatedCount} ISRCs`);
      await loadTree(activeNodeId || undefined);
    } catch {
      showToast('Failed to batch resolve ISRCs');
    }
  };

  const handleDeleteTrackAction = async (track: Track) => {
    if (track.node_id === SYSTEM_RECENTLY_PLAYED_ID || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Cannot delete tracks from Recently Played (read-only)');
      return;
    }
    if (!confirm(`Delete track "${track.t}"?`)) return;
    try {
      await deleteTrack(track.id);
      showToast(`Deleted "${track.t}"`);
      await loadTree(activeNodeId || undefined);
    } catch {
      showToast('Failed to delete track');
    }
  };

  const handleBatchDeleteTracksAction = async () => {
    if (activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Cannot delete tracks from Recently Played (read-only)');
      return;
    }
    const ids = Array.from(selectedTrackIds);
    if (ids.length === 0) return;
    if (!confirm(`Delete ${ids.length} selected tracks?`)) return;
    try {
      await deleteTracksBatch(ids);
      setSelectedTrackIds(new Set());
      showToast(`Deleted ${ids.length} tracks`);
      await loadTree(activeNodeId || undefined);
    } catch {
      showToast('Failed to delete tracks');
    }
  };

  const handleDeleteNodeAction = async (node: LibraryNode) => {
    if (node.id === SYSTEM_FOLDER_ID) {
      showToast('The System folder is permanent and cannot be deleted');
      return;
    }
    if (node.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Recently Played is a system folder and cannot be deleted');
      return;
    }
    if (!confirm(`Delete container "${node.name}" and all its contents?`)) return;
    try {
      await deleteNode(node.id);
      showToast(`Deleted "${node.name}"`);
      await loadTree();
    } catch {
      showToast('Failed to delete container');
    }
  };

  const handleBatchDeleteNodesAction = async (nodesToDelete: LibraryNode[]) => {
    const validNodes = nodesToDelete.filter(n => n.id !== SYSTEM_RECENTLY_PLAYED_ID && n.id !== SYSTEM_FOLDER_ID);
    if (validNodes.length === 0) {
      showToast('System folders cannot be deleted');
      return;
    }
    if (!confirm(`Delete ${validNodes.length} selected containers and all their contents?`)) return;
    try {
      await Promise.all(validNodes.map(n => deleteNode(n.id)));
      showToast(`Deleted ${validNodes.length} containers`);
      setSelectedNodeIds(new Set());
      await loadTree();
    } catch {
      showToast('Failed to delete containers');
    }
  };

  const handleImportArtistDiscographyAction = async (targetNodes: LibraryNode[]) => {
    const artists = targetNodes.filter(n => n.type === 'Artist');
    if (artists.length === 0) return;

    if (artists.length === 1) {
      showToast(`Importing complete discography for "${artists[0].name}"...`);
    } else {
      showToast(`Importing complete discographies for ${artists.length} artists...`);
    }

    try {
      const res = await importArtistDiscography({
        artistNodeIds: artists.map(a => a.id),
      });

      if (res.importedAlbums > 0) {
        showToast(`Imported ${res.importedAlbums} albums & ${res.importedTracks} tracks for ${artists.length === 1 ? `"${artists[0].name}"` : `${res.artistsProcessed} artists`}!`);
      } else {
        showToast(`Discography up-to-date. No new releases found.`);
      }

      // Auto-expand the artist nodes so user immediately sees the new subfolders!
      setOpenNodes(prev => {
        const next = { ...prev };
        artists.forEach(a => {
          next[a.id] = true;
        });
        return next;
      });

      await loadTree(activeNodeId || undefined);
    } catch (err: any) {
      showToast(err?.message || 'Failed to import discography');
    }
  };

  const handleRefreshArtworkAction = async (node: LibraryNode) => {
    showToast(`Searching Discogs for ${node.name}...`);
    try {
      const art = await fetchDiscogsArtwork(node.name, node.type === 'Artist' ? 'artist' : 'release');
      if (art && art.cover_image) {
        await updateNode(node.id, { cover_url: art.cover_image });
        showToast(`Discogs artwork updated!`);
        await loadTree(activeNodeId || undefined);
      } else {
        showToast('No artwork found on Discogs');
      }
    } catch {
      showToast('Failed to refresh artwork');
    }
  };

  const handleBatchRefreshArtworkAction = async (nodes: LibraryNode[]) => {
    if (nodes.length === 0) return;
    showToast(`Searching Discogs artwork for ${nodes.length} containers...`);
    let updated = 0;
    for (const node of nodes) {
      try {
        const art = await fetchDiscogsArtwork(node.name, node.type === 'Artist' ? 'artist' : 'release');
        if (art && art.cover_image) {
          await updateNode(node.id, { cover_url: art.cover_image });
          updated++;
        }
      } catch {
        // Continue with others
      }
    }
    showToast(`Updated artwork for ${updated} / ${nodes.length} containers`);
    await loadTree(activeNodeId || undefined);
  };

  const handleResolveNodeIsrcsAction = async (node: LibraryNode) => {
    const trs = flattenTracks(node);
    const missing = trs.filter(t => !t.isrc || t.isrc === '—').map(t => t.id);
    if (missing.length === 0) {
      showToast('All tracks already have ISRCs');
      return;
    }
    showToast(`Resolving ${missing.length} missing ISRCs...`);
    try {
      const res = await enrichAllIsrcs(missing);
      showToast(`Resolved ${res.updatedCount} ISRCs`);
      await loadTree(activeNodeId || undefined);
    } catch {
      showToast('Failed to resolve ISRCs');
    }
  };

  const handleBatchResolveNodeIsrcsAction = async (nodes: LibraryNode[]) => {
    if (nodes.length === 0) return;
    const allTracks = nodes.flatMap(n => flattenTracks(n));
    const missing = allTracks.filter(t => !t.isrc || t.isrc === '—').map(t => t.id);
    if (missing.length === 0) {
      showToast(`All tracks in the ${nodes.length} selected containers already have ISRCs`);
      return;
    }
    showToast(`Resolving ${missing.length} missing ISRCs across ${nodes.length} containers...`);
    try {
      const res = await enrichAllIsrcs(missing);
      showToast(`Resolved ${res.updatedCount} ISRCs`);
      await loadTree(activeNodeId || undefined);
    } catch {
      showToast('Failed to resolve ISRCs');
    }
  };

  // Settings & Status Tracking Handlers
  const handleToggleStatus = async (enabled: boolean) => {
    setStatusEnabled(enabled);
    try {
      localStorage.setItem('fmsort_status_enabled', String(enabled));
    } catch {}
    try {
      await saveSettings({ statusEnabled: enabled });
      showToast(enabled ? 'Album Completion Status enabled' : 'Album Completion Status disabled');
    } catch (e) {
      console.error(e);
    }
  };

  const handleResetCompleted = async () => {
    setCompletedAlbumKeys(new Set());
    try {
      localStorage.removeItem('fmsort_completed_album_keys');
    } catch {}
    try {
      await saveSettings({ completedAlbumKeys: [] });
      showToast('Cleared all completed albums');
    } catch (e) {
      console.error(e);
    }
  };

  const handleToggleAlbumCompleted = async (artistName?: string, albumName?: string, targetCompleted?: boolean) => {
    if (!albumName) return;
    const keys = getAlbumKeys(artistName, albumName);
    if (keys.length === 0) return;

    const currentCompleted = isAlbumCompleted(artistName, albumName, completedAlbumKeys);
    const newCompleted = targetCompleted !== undefined ? targetCompleted : !currentCompleted;

    const nextSet = new Set(completedAlbumKeys);
    keys.forEach(k => {
      if (newCompleted) nextSet.add(k);
      else nextSet.delete(k);
    });
    setCompletedAlbumKeys(nextSet);
    try {
      localStorage.setItem('fmsort_completed_album_keys', JSON.stringify(Array.from(nextSet)));
    } catch {}

    try {
      const res = await toggleAlbumsCompleted(keys, newCompleted);
      if (res.completedAlbumKeys) {
        setCompletedAlbumKeys(new Set(res.completedAlbumKeys));
      }
      showToast(newCompleted ? `Marked "${albumName}" as completed` : `Marked "${albumName}" as incomplete`);
    } catch (err) {
      console.error('Failed to update album status:', err);
    }
  };

  const handleBatchToggleAlbumsCompleted = async (albums: { artist?: string; album: string }[], completed: boolean) => {
    const allKeys: string[] = [];
    albums.forEach(a => {
      getAlbumKeys(a.artist, a.album).forEach(k => allKeys.push(k));
    });
    if (allKeys.length === 0) return;

    const nextSet = new Set(completedAlbumKeys);
    allKeys.forEach(k => {
      if (completed) nextSet.add(k);
      else nextSet.delete(k);
    });
    setCompletedAlbumKeys(nextSet);
    try {
      localStorage.setItem('fmsort_completed_album_keys', JSON.stringify(Array.from(nextSet)));
    } catch {}

    try {
      const res = await toggleAlbumsCompleted(allKeys, completed);
      if (res.completedAlbumKeys) {
        setCompletedAlbumKeys(new Set(res.completedAlbumKeys));
      }
      showToast(completed ? `Marked ${albums.length} album(s) as completed` : `Marked ${albums.length} album(s) as incomplete`);
    } catch (err) {
      console.error('Failed to batch update album status:', err);
    }
  };

  const toggleNodeExpansion = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setOpenNodes(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const isSectionCollapsed = (child: LibraryNode, depth: number): boolean => {
    if (child.id in collapsedSections) {
      return collapsedSections[child.id];
    }
    // Sub-containers (artists, albums, subfolders) are collapsed by default so folder and artist pages stay clean and organized
    return true;
  };

  const toggleSectionCollapse = (id: string, currentlyCollapsed: boolean) => {
    const nextCollapsed = !currentlyCollapsed;
    setCollapsedSections(prev => ({ ...prev, [id]: nextCollapsed }));

    // When uncollapsing an unindexed discover album that has no tracks loaded yet, fetch them immediately!
    if (!nextCollapsed && id.startsWith('discover:album:')) {
      const existingChild = discoverNode?.children?.find(c => c.id === id);
      if (!existingChild || !existingChild.tracks || existingChild.tracks.length === 0) {
        setLoadingAlbumIds(prev => new Set(prev).add(id));
        const albumId = id.replace('discover:album:', '');
        fetchDiscoverAlbumDetails(albumId)
          .then(details => {
            if (details) {
              const loadedNode = discoverAlbumToNode(details);
              setDiscoverNode(prev => {
                if (!prev) return prev;
                return {
                  ...prev,
                  children: (prev.children || []).map(c =>
                    c.id === id
                      ? {
                          ...c,
                          tracks: loadedNode.tracks,
                          cover_url: loadedNode.cover_url || c.cover_url,
                        }
                      : c
                  ),
                };
              });
            }
          })
          .catch(err => {
            console.warn('[toggleSectionCollapse discover album error]', err);
          })
          .finally(() => {
            setLoadingAlbumIds(prev => {
              const next = new Set(prev);
              next.delete(id);
              return next;
            });
          });
      }
    }
  };

  const toggleTrackSelect = (id: number) => {
    setSelectedTrackIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAllCurrent = () => {
    if (selectedTrackIds.size === activeFlatTracks.length && activeFlatTracks.length > 0) {
      setSelectedTrackIds(new Set());
    } else {
      setSelectedTrackIds(new Set(activeFlatTracks.map(t => t.id)));
    }
  };

  const handleSort = (key: ColumnKey) => {
    setSortConfig(prev => {
      if (!prev || prev.key !== key) {
        return { key, direction: 'asc' };
      }
      if (prev.direction === 'asc') {
        return { key, direction: 'desc' };
      }
      return null;
    });
  };

  // Copy & Paste Handlers for Tracks & Containers
  const copyToOsClipboard = (text: string) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        navigator.clipboard.writeText(text).catch(() => {});
      }
    } catch {}
  };

  const copySelectedItems = (
    operation: 'copy' | 'cut' = 'copy',
    specificTracks?: Track[],
    specificNode?: LibraryNode,
    specificNodes?: LibraryNode[]
  ) => {
    // Prevent cutting items from Recently Played system crate
    if (operation === 'cut') {
      if (
        activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID ||
        specificNode?.id === SYSTEM_RECENTLY_PLAYED_ID ||
        specificNodes?.some(n => n.id === SYSTEM_RECENTLY_PLAYED_ID) ||
        specificTracks?.some(t => t.node_id === SYSTEM_RECENTLY_PLAYED_ID) ||
        selectedNodeIds.has(SYSTEM_RECENTLY_PLAYED_ID)
      ) {
        showToast('Recently Played folder is read-only (cannot cut)');
        return;
      }
    }

    // 1. Specific nodes provided (e.g. from multi-node context menu)
    if (specificNodes && specificNodes.length > 0) {
      const nodeIds = specificNodes.map(n => n.id);
      const label = specificNodes.length === 1 ? `"${specificNodes[0].name}"` : `${specificNodes.length} containers`;
      const newClip: ClipboardState = {
        operation,
        type: 'nodes',
        nodeIds,
        count: specificNodes.length,
        label,
      };
      setClipboard(newClip);
      copyToOsClipboard(specificNodes.map(n => n.name).join('\n'));
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} ${label}`);
      return;
    }

    // 2. Specific single node provided (e.g. from context menu)
    if (specificNode) {
      const newClip: ClipboardState = {
        operation,
        type: 'nodes',
        nodeIds: [specificNode.id],
        count: 1,
        label: `"${specificNode.name}"`,
      };
      setClipboard(newClip);
      copyToOsClipboard(specificNode.name);
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} "${specificNode.name}"`);
      return;
    }

    // 3. Specific tracks provided (e.g. from context menu)
    if (specificTracks && specificTracks.length > 0) {
      const trackIds = specificTracks.map(t => t.id);
      const label = specificTracks.length === 1 ? `"${specificTracks[0].t}"` : `${specificTracks.length} tracks`;
      const newClip: ClipboardState = {
        operation,
        type: 'tracks',
        trackIds,
        count: specificTracks.length,
        label,
      };
      setClipboard(newClip);
      copyToOsClipboard(specificTracks.map(t => `${t.a} - ${t.t}`).join('\n'));
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} ${label}`);
      return;
    }

    // 4. Selection of tracks
    if (selectedTrackIds.size > 0) {
      const trackIds = Array.from(selectedTrackIds);
      const tracks = allLibraryTracks.filter(t => selectedTrackIds.has(t.id));
      const label = trackIds.length === 1
        ? `"${tracks[0]?.t || 'Track'}"`
        : `${trackIds.length} tracks`;
      const newClip: ClipboardState = {
        operation,
        type: 'tracks',
        trackIds,
        count: trackIds.length,
        label,
      };
      setClipboard(newClip);
      copyToOsClipboard(tracks.map(t => `${t.a} - ${t.t}`).join('\n'));
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} ${label}`);
      return;
    }

    // 5. Selection of nodes
    if (selectedNodeIds.size > 0) {
      const nodeIds = Array.from(selectedNodeIds);
      const nodes = nodeIds.map(id => findNodeById(tree, id)).filter(Boolean) as LibraryNode[];
      const label = nodeIds.length === 1
        ? `"${nodes[0]?.name || 'Container'}"`
        : `${nodeIds.length} containers`;
      const newClip: ClipboardState = {
        operation,
        type: 'nodes',
        nodeIds,
        count: nodeIds.length,
        label,
      };
      setClipboard(newClip);
      copyToOsClipboard(nodes.map(n => n.name).join('\n'));
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} ${label}`);
      return;
    }

    // 6. Active focused track
    if (activeTrack) {
      const newClip: ClipboardState = {
        operation,
        type: 'tracks',
        trackIds: [activeTrack.id],
        count: 1,
        label: `"${activeTrack.t}"`,
      };
      setClipboard(newClip);
      copyToOsClipboard(`${activeTrack.a} - ${activeTrack.t}`);
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} "${activeTrack.t}"`);
      return;
    }

    // 7. Active node
    if (activeNode) {
      const newClip: ClipboardState = {
        operation,
        type: 'nodes',
        nodeIds: [activeNode.id],
        count: 1,
        label: `"${activeNode.name}"`,
      };
      setClipboard(newClip);
      copyToOsClipboard(activeNode.name);
      showToast(`${operation === 'cut' ? 'Cut' : 'Copied'} "${activeNode.name}"`);
      return;
    }

    showToast('Nothing selected to copy');
  };

  const pasteClipboard = async (targetNodeId?: string) => {
    if (!clipboard) {
      showToast('Clipboard is empty');
      return;
    }

    // Target node resolution:
    // 1. Explicit targetNodeId provided (e.g. from context menu)
    // 2. Currently selected container (selectedNode)
    // 3. Container of currently selected track (firstSelectedTrack?.node_id)
    // 4. Active container (activeNode)
    const targetNode =
      (targetNodeId && findNodeById(tree, targetNodeId)) ||
      (selectedNode) ||
      (firstSelectedTrack?.node_id && findNodeById(tree, firstSelectedTrack.node_id)) ||
      activeNode ||
      (tree.length > 0 ? tree[0] : null);

    if (!targetNode) {
      showToast('No folder open to paste into');
      return;
    }

    if (targetNode.id === SYSTEM_RECENTLY_PLAYED_ID) {
      showToast('Cannot paste into Recently Played folder (read-only)');
      return;
    }

    // Cyclical prevention for containers
    if (clipboard.type === 'nodes' && clipboard.nodeIds) {
      const isSelfOrDescendant = clipboard.nodeIds.some(
        id => id === targetNode.id || isDescendant(tree, id, targetNode.id)
      );
      if (isSelfOrDescendant) {
        showToast('Cannot paste a container into itself or its own subfolder');
        return;
      }
    }

    try {
      const res = await pasteItems({
        targetNodeId: targetNode.id,
        trackIds: clipboard.trackIds,
        nodeIds: clipboard.nodeIds,
        operation: clipboard.operation,
      });

      const isCut = clipboard.operation === 'cut';
      const actionWord = isCut ? 'Moved' : 'Pasted';
      showToast(`${actionWord} ${clipboard.label} into "${targetNode.name}"`);

      // Uncollapse the target container so the pasted items are immediately visible in the list UI
      setCollapsedSections(prev => ({ ...prev, [targetNode.id]: false }));

      if (isCut) {
        setClipboard(null);
      }

      // Highlight/select newly pasted items in the list UI
      if (res.newTrackIds && res.newTrackIds.length > 0) {
        setSelectedTrackIds(new Set(res.newTrackIds));
        setSelectedNodeIds(new Set());
      } else if (res.newNodeIds && res.newNodeIds.length > 0) {
        setSelectedNodeIds(new Set(res.newNodeIds));
        setSelectedTrackIds(new Set());
      }

      // Reload tree keeping the user on their active view
      await loadTree(activeNodeId || targetNode.id);
    } catch (err: any) {
      showToast(err?.message || 'Failed to paste items');
    }
  };

  // Universal Drag & Drop Handlers (Tracks & Containers)
  const clearDragState = () => {
    if (dragHoverTimeoutRef.current) {
      clearTimeout(dragHoverTimeoutRef.current);
      dragHoverTimeoutRef.current = null;
    }
    isSwitchingWorkspaceDragRef.current = false;
    draggedTracksRef.current = [];
    draggedNodesRef.current = [];
    setDraggingTrackIds([]);
    setDraggingNodeId(null);
    setDraggingNodeIds([]);
    setDropTargetNodeId(null);
    setIsWorkspaceDropTarget(null);
  };

  const getDraggedTrackIds = (e?: React.DragEvent): number[] => {
    if (draggedTracksRef.current.length > 0) return draggedTracksRef.current;
    if (draggingTrackIds.length > 0) return draggingTrackIds;
    if (e && e.dataTransfer) {
      try {
        const raw = e.dataTransfer.getData('text/fmsort-tracks');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
      } catch {}
    }
    return [];
  };

  const getDraggedNodeIds = (e?: React.DragEvent): string[] => {
    if (draggedNodesRef.current.length > 0) return draggedNodesRef.current;
    if (draggingNodeIds.length > 0) return draggingNodeIds;
    if (draggingNodeId) return [draggingNodeId];
    if (e && e.dataTransfer) {
      try {
        const raw = e.dataTransfer.getData('text/fmsort-nodes');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) return parsed;
        }
        const single = e.dataTransfer.getData('text/fmsort-node');
        if (single) return [single];
      } catch {}
    }
    return [];
  };

  const handleTrackDragStart = (e: React.DragEvent, track: Track) => {
    e.stopPropagation();
    const ids = selectedTrackIds.has(track.id) ? Array.from(selectedTrackIds) : [track.id];
    setDraggingTrackIds(ids);
    draggedTracksRef.current = ids;
    setDraggingNodeId(null);
    setDraggingNodeIds([]);
    draggedNodesRef.current = [];
    e.dataTransfer.setData('text/fmsort-type', 'tracks');
    e.dataTransfer.setData('text/fmsort-tracks', JSON.stringify(ids));
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleNodeDragStart = (e: React.DragEvent, node: LibraryNode) => {
    e.stopPropagation();
    const ids = selectedNodeIds.has(node.id) ? Array.from(selectedNodeIds) : [node.id];
    if (!selectedNodeIds.has(node.id)) {
      setSelectedNodeIds(new Set([node.id]));
    }
    setDraggingNodeIds(ids);
    setDraggingNodeId(node.id);
    draggedNodesRef.current = ids;
    setDraggingTrackIds([]);
    draggedTracksRef.current = [];
    e.dataTransfer.setData('text/fmsort-type', 'node');
    e.dataTransfer.setData('text/fmsort-nodes', JSON.stringify(ids));
    e.dataTransfer.setData('text/fmsort-node', node.id);
    e.dataTransfer.effectAllowed = 'move';
  };

  const handleDragEnd = () => {
    if (isSwitchingWorkspaceDragRef.current) {
      // Ignore synthetic dragend fired when workspace unmounts old table rows
      return;
    }
    clearDragState();
  };

  // Import handler for music search panel drag & drop items
  const handleSearchItemDrop = async (e: React.DragEvent, targetNode: LibraryNode): Promise<boolean> => {
    if (!targetNode || targetNode.id.startsWith('discover:') || targetNode.id === SYSTEM_RECENTLY_PLAYED_ID) {
      if (targetNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
        showToast('Recently Played folder is read-only');
      }
      return false;
    }
    try {
      const searchTrackRaw = e.dataTransfer.getData('text/fmsort-search-track');
      if (searchTrackRaw) {
        const data = JSON.parse(searchTrackRaw);
        const res = await importSingleTrack({
          trackId: data.trackId,
          title: data.title,
          artist: data.artist,
          album: data.album,
          duration: data.duration,
          coverUrl: data.coverUrl,
          isrc: data.isrc,
          targetNodeId: targetNode.id,
          createAlbumContainer: false,
        });
        showToast(`Imported "${data.title}" into "${targetNode.name}"`);
        clearDragState();
        await loadTree(targetNode.id);
        return true;
      }

      const searchAlbumRaw = e.dataTransfer.getData('text/fmsort-search-album');
      if (searchAlbumRaw) {
        const data = JSON.parse(searchAlbumRaw);
        const { destNodeId } = await importUniversalRelease(data, targetNode.id);
        showToast(`Imported album "${data.title}" into "${targetNode.name}"`);
        clearDragState();
        await loadTree(destNodeId || targetNode.id);
        return true;
      }

      const searchArtistRaw = e.dataTransfer.getData('text/fmsort-search-artist');
      if (searchArtistRaw) {
        const data = JSON.parse(searchArtistRaw);
        const { destNodeId } = await importArtistContainer(data.name, targetNode.id, data.thumb);
        showToast(`Imported artist "${data.name}" into "${targetNode.name}"`);
        clearDragState();
        await loadTree(destNodeId || targetNode.id);
        return true;
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to import dropped search item');
      clearDragState();
      return true;
    }
    return false;
  };

  const handleNodeDragOver = (e: React.DragEvent, targetNode: LibraryNode) => {
    if (targetNode.id.startsWith('discover:')) {
      return;
    }
    const isSelfOrDescendant = draggingNodeIds.some(
      id => id === targetNode.id || isDescendant(tree, id, targetNode.id)
    ) || (draggedNodesRef.current.some(
      id => id === targetNode.id || isDescendant(tree, id, targetNode.id)
    ));
    if (isSelfOrDescendant) {
      return;
    }
    const isSearch = e.dataTransfer.types.includes('text/fmsort-search-track') ||
      e.dataTransfer.types.includes('text/fmsort-search-album') ||
      e.dataTransfer.types.includes('text/fmsort-search-artist');
    const hasTracks = draggingTrackIds.length > 0 || draggedTracksRef.current.length > 0 || e.dataTransfer.types.includes('text/fmsort-tracks');
    const hasNodes = draggingNodeIds.length > 0 || draggingNodeId || draggedNodesRef.current.length > 0 || e.dataTransfer.types.includes('text/fmsort-nodes');
    if (hasTracks || hasNodes || isSearch) {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = 'copy';
      setDropTargetNodeId(targetNode.id);
    }
  };

  const handleNodeDragLeave = (e: React.DragEvent, targetNode: LibraryNode) => {
    e.preventDefault();
    e.stopPropagation();
    const currentTarget = e.currentTarget as HTMLElement;
    const related = e.relatedTarget as Node | null;
    if (related && currentTarget.contains(related)) {
      return;
    }
    if (dropTargetNodeId === targetNode.id) {
      setDropTargetNodeId(null);
    }
  };

  const handleNodeDrop = async (e: React.DragEvent, targetNode: LibraryNode) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetNodeId(null);

    if (targetNode.id.startsWith('discover:') || isSystemNode(targetNode.id)) {
      if (targetNode.id === SYSTEM_RECENTLY_PLAYED_ID) {
        showToast('Recently Played folder is read-only');
      }
      clearDragState();
      return;
    }

    // 0. Dropped item from music search panel
    if (await handleSearchItemDrop(e, targetNode)) {
      return;
    }

    const trackIds = getDraggedTrackIds(e);
    const nodeIds = getDraggedNodeIds(e);

    // 1. Moving tracks into this container
    if (trackIds.length > 0) {
      if (activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
        showToast('Cannot move tracks out of Recently Played folder (read-only)');
        clearDragState();
        return;
      }
      try {
        await moveTracksBatch(trackIds, targetNode.id);
        showToast(`Moved ${trackIds.length} track${trackIds.length > 1 ? 's' : ''} into "${targetNode.name}"`);
        clearDragState();
        setSelectedTrackIds(new Set());
        await loadTree(activeNode?.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move tracks');
        clearDragState();
      }
      return;
    }

    // 2. Moving / Sorting containers (Folder, Album, Artist, etc.)
    if (nodeIds.length > 0) {
      if (nodeIds.some(id => isSystemNode(id))) {
        showToast('System items cannot be moved');
        clearDragState();
        return;
      }
      const validIds = nodeIds.filter(
        id => id !== targetNode.id && !isDescendant(tree, id, targetNode.id)
      );
      if (validIds.length === 0) {
        showToast('Cannot move a container into its own subfolder');
        clearDragState();
        return;
      }

      // 2A. Pinned Crates Reordering: If both source and target are pinned, reorder in pinned list
      if (validIds.length === 1 && pinnedCrateIds.includes(validIds[0]) && pinnedCrateIds.includes(targetNode.id)) {
        const sourceId = validIds[0];
        const sourcePinnedIdx = pinnedCrateIds.indexOf(sourceId);
        const targetPinnedIdx = pinnedCrateIds.indexOf(targetNode.id);
        if (sourcePinnedIdx !== -1 && targetPinnedIdx !== -1 && sourcePinnedIdx !== targetPinnedIdx) {
          const newPinned = [...pinnedCrateIds];
          const [removed] = newPinned.splice(sourcePinnedIdx, 1);
          newPinned.splice(targetPinnedIdx, 0, removed);
          setPinnedCrateIds(newPinned);
          try {
            localStorage.setItem('fmsort_pinned_crates', JSON.stringify(newPinned));
          } catch {}
          const sourceNode = findNodeById(tree, sourceId);
          showToast(`Reordered "${sourceNode?.name || 'crate'}"`);
          clearDragState();
          setSelectedNodeIds(new Set());
          return;
        }
      }

      // 2B. Sibling Crates Reordering: If source and target share the same parent, sort by moving
      if (validIds.length === 1 && !e.altKey) {
        const sourceId = validIds[0];
        const sourceNode = findNodeById(tree, sourceId);
        if (sourceNode && (sourceNode.parent_id || null) === (targetNode.parent_id || null)) {
          const parent = targetNode.parent_id ? findNodeById(tree, targetNode.parent_id) : null;
          const siblings = parent ? (parent.children || []) : tree;
          const sourceIdx = siblings.findIndex(s => s.id === sourceNode.id);
          const targetIdx = siblings.findIndex(s => s.id === targetNode.id);

          if (sourceIdx !== -1 && targetIdx !== -1 && sourceIdx !== targetIdx) {
            const reordered = [...siblings];
            const [removed] = reordered.splice(sourceIdx, 1);
            reordered.splice(targetIdx, 0, removed);

            try {
              await Promise.all(
                reordered.map((node, newOrder) => updateNode(node.id, { sort_order: newOrder }))
              );
              await loadTree(activeNodeId);
              showToast(`Reordered "${sourceNode.name}"`);
              clearDragState();
              setSelectedNodeIds(new Set());
              return;
            } catch (err: any) {
              console.warn('Failed to reorder siblings:', err);
            }
          }
        }
      }

      // 2C. Moving into target container (different parent or holding Alt)
      try {
        await Promise.all(validIds.map(id => updateNode(id, { parent_id: targetNode.id })));
        const label = validIds.length === 1
          ? `"${findNodeById(tree, validIds[0])?.name || 'Container'}"`
          : `${validIds.length} containers`;
        showToast(`Moved ${label} into "${targetNode.name}"`);
        clearDragState();
        setSelectedNodeIds(new Set());
        await loadTree(activeNode?.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move container');
        clearDragState();
      }
      return;
    }

    clearDragState();
  };

  const handleEmptySpaceDragOver = (e: React.DragEvent) => {
    if (activeNode?.id.startsWith('discover:')) {
      return;
    }
    const isSearch = e.dataTransfer.types.includes('text/fmsort-search-track') ||
      e.dataTransfer.types.includes('text/fmsort-search-album') ||
      e.dataTransfer.types.includes('text/fmsort-search-artist');
    const hasTracks = draggingTrackIds.length > 0 || draggedTracksRef.current.length > 0 || e.dataTransfer.types.includes('text/fmsort-tracks');
    const hasNodes = draggingNodeIds.length > 0 || draggingNodeId || draggedNodesRef.current.length > 0 || e.dataTransfer.types.includes('text/fmsort-nodes');
    if (hasTracks || hasNodes || isSearch) {
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      if (dropTargetNodeId !== 'empty-space') {
        setDropTargetNodeId('empty-space');
      }
    }
  };

  const handleEmptySpaceDragLeave = (e: React.DragEvent) => {
    const currentTarget = e.currentTarget as HTMLElement;
    const related = e.relatedTarget as Node | null;
    if (!related || !currentTarget.contains(related)) {
      if (dropTargetNodeId === 'empty-space') {
        setDropTargetNodeId(null);
      }
    }
  };

  const handleEmptySpaceDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetNodeId(null);

    const targetNode = activeNode || (tree.length > 0 ? tree[0] : null);
    if (!targetNode || targetNode.id.startsWith('discover:') || targetNode.id === SYSTEM_RECENTLY_PLAYED_ID) {
      if (targetNode?.id === SYSTEM_RECENTLY_PLAYED_ID) {
        showToast('Recently Played folder is read-only');
      } else if (!targetNode) {
        showToast('No active folder open to drop into');
      }
      clearDragState();
      return;
    }

    // 0. Dropped item from music search panel
    if (await handleSearchItemDrop(e, targetNode)) {
      return;
    }

    const trackIds = getDraggedTrackIds(e);
    const nodeIds = getDraggedNodeIds(e);

    // 1. Moving tracks into active folder (loose / uncategorized inside active folder)
    if (trackIds.length > 0) {
      try {
        // Exclude tracks that already belong directly to targetNode
        const alreadyInTarget = allLibraryTracks.filter(
          t => trackIds.includes(t.id) && t.node_id === targetNode.id
        );
        const idsToMove = trackIds.filter(
          id => !alreadyInTarget.some(t => t.id === id)
        );

        if (idsToMove.length === 0) {
          showToast(`Track${trackIds.length > 1 ? 's are' : ' is'} already in "${targetNode.name}"`);
          clearDragState();
          return;
        }

        await moveTracksBatch(idsToMove, targetNode.id);
        const count = idsToMove.length;
        showToast(`Moved ${count} track${count > 1 ? 's' : ''} into "${targetNode.name}"`);
        clearDragState();
        setSelectedTrackIds(new Set());
        await loadTree(targetNode.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move tracks into folder');
        clearDragState();
      }
      return;
    }

    // 2. Moving containers into active folder
    if (nodeIds.length > 0) {
      const validIds = nodeIds.filter(
        id => id !== targetNode.id && !isDescendant(tree, id, targetNode.id)
      );
      if (validIds.length === 0) {
        showToast('Cannot move a container into itself or its own subfolder');
        clearDragState();
        return;
      }

      // Filter out containers that are already direct children of targetNode
      const nodesToMove = validIds.filter(id => {
        const n = findNodeById(tree, id);
        return n && n.parent_id !== targetNode.id;
      });

      if (nodesToMove.length === 0) {
        showToast(`Container${validIds.length > 1 ? 's are' : ' is'} already in "${targetNode.name}"`);
        clearDragState();
        return;
      }

      try {
        await Promise.all(nodesToMove.map(id => updateNode(id, { parent_id: targetNode.id })));
        const label = nodesToMove.length === 1
          ? `"${findNodeById(tree, nodesToMove[0])?.name || 'Container'}"`
          : `${nodesToMove.length} containers`;
        showToast(`Moved ${label} into "${targetNode.name}"`);
        clearDragState();
        setSelectedNodeIds(new Set());
        await loadTree(targetNode.id);
      } catch (err: any) {
        showToast(err?.message || 'Failed to move container into folder');
        clearDragState();
      }
      return;
    }

    clearDragState();
  };

  const handleTrackClick = (track: Track, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedNodeIds(new Set());

    const visibleTracks = activeFlatTracks;

    // Shift-click contiguous range selection across tracks
    if (e.shiftKey && lastSelectedTrackIdRef.current !== null && visibleTracks.length > 0) {
      const lastIdx = visibleTracks.findIndex(t => t.id === lastSelectedTrackIdRef.current);
      const currIdx = visibleTracks.findIndex(t => t.id === track.id);

      if (lastIdx !== -1 && currIdx !== -1) {
        const start = Math.min(lastIdx, currIdx);
        const end = Math.max(lastIdx, currIdx);
        const rangeTracks = visibleTracks.slice(start, end + 1);
        const rangeIds = rangeTracks.map(t => t.id);

        setSelectedTrackIds(prev => {
          const next = (e.metaKey || e.ctrlKey) ? new Set(prev) : new Set<number>();
          rangeIds.forEach(id => next.add(id));
          return next;
        });
        return;
      }
    }

    lastSelectedTrackIdRef.current = track.id;

    if (e.metaKey || e.ctrlKey) {
      setSelectedTrackIds(prev => {
        const next = new Set(prev);
        if (next.has(track.id)) next.delete(track.id);
        else next.add(track.id);
        return next;
      });
    } else if (e.shiftKey) {
      setSelectedTrackIds(new Set([track.id]));
    }
  };

  const handleTrackDoubleClick = (track: Track, e: React.MouseEvent) => {
    e.stopPropagation();
    setSelectedNodeIds(new Set());
    lastSelectedTrackIdRef.current = track.id;

    if (e.metaKey || e.ctrlKey) {
      setSelectedTrackIds(prev => {
        const next = new Set(prev);
        if (next.has(track.id)) next.delete(track.id);
        else next.add(track.id);
        return next;
      });
    } else {
      setSelectedTrackIds(prev => {
        if (prev.size === 1 && prev.has(track.id)) {
          return new Set();
        }
        return new Set([track.id]);
      });
    }
  };

  const handleNodeClick = (
    node: LibraryNode,
    hasSubItems: boolean,
    isCollapsed: boolean,
    e: React.MouseEvent
  ) => {
    e.stopPropagation();
    setSelectedTrackIds(new Set());

    // Sibling range selection across visible child albums / containers
    const visibleSiblingNodes = activeNode?.children || [];

    if (e.shiftKey && lastSelectedNodeIdRef.current && visibleSiblingNodes.length > 0) {
      const lastIdx = visibleSiblingNodes.findIndex(n => n.id === lastSelectedNodeIdRef.current);
      const currIdx = visibleSiblingNodes.findIndex(n => n.id === node.id);

      if (lastIdx !== -1 && currIdx !== -1) {
        const start = Math.min(lastIdx, currIdx);
        const end = Math.max(lastIdx, currIdx);
        const rangeNodes = visibleSiblingNodes.slice(start, end + 1);
        const rangeIds = rangeNodes.map(n => n.id);

        setSelectedNodeIds(prev => {
          const next = (e.metaKey || e.ctrlKey) ? new Set(prev) : new Set<string>();
          rangeIds.forEach(id => next.add(id));
          return next;
        });
        return;
      }
    }

    lastSelectedNodeIdRef.current = node.id;

    if (selectMultipleMode || e.shiftKey || e.metaKey || e.ctrlKey) {
      setSelectedNodeIds(prev => {
        const next = new Set(prev);
        if (next.has(node.id)) next.delete(node.id);
        else next.add(node.id);
        return next;
      });
    } else {
      const wasAlreadySelectedOnly = selectedNodeIds.size === 1 && selectedNodeIds.has(node.id);
      setSelectedNodeIds(new Set([node.id]));
      if (wasAlreadySelectedOnly && hasSubItems) {
        toggleSectionCollapse(node.id, isCollapsed);
      }
    }
  };

  // Keyboard keybinds for selected items without right-clicking
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (
        importModalOpen ||
        commandPaletteOpen ||
        newContainerOpen ||
        newTrackOpen ||
        moveTracksOpen ||
        nodeEditOpen ||
        backupOpen ||
        settingsOpen ||
        columnMenuOpen
      ) {
        return;
      }

      // Arrow & Action Navigation inside Library Drawer
      if (treeDropdownOpen) {
        const visible = flattenVisibleTree(displayedNavNodes, openNodes);
        const currentIdx = focusedLibNodeId ? visible.findIndex(n => n.id === focusedLibNodeId) : -1;

        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (visible.length === 0) return;
          if (document.activeElement?.closest('.drawer-menu-header-row') || currentIdx === -1) {
            setFocusedLibNodeId(visible[0].id);
            return;
          }
          const nextIdx = currentIdx < visible.length - 1 ? currentIdx + 1 : 0;
          setFocusedLibNodeId(visible[nextIdx].id);
          return;
        }

        if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (visible.length === 0) return;
          if (currentIdx <= 0) {
            const cmdkBtn = dropdownContainerRef.current?.querySelector<HTMLElement>('.drawer-cmdk-trigger-btn');
            if (cmdkBtn) {
              cmdkBtn.focus();
              setFocusedLibNodeId(null);
              return;
            }
          }
          const prevIdx = currentIdx > 0 ? currentIdx - 1 : visible.length - 1;
          setFocusedLibNodeId(visible[prevIdx].id);
          return;
        }

        if (e.key === 'ArrowRight') {
          if (currentIdx !== -1) {
            e.preventDefault();
            const node = visible[currentIdx];
            const hasChildren = node.children && node.children.length > 0;
            const isOpen = openNodes[node.id];

            if (hasChildren && !isOpen) {
              setOpenNodes(prev => ({ ...prev, [node.id]: true }));
              return;
            }

            const rowEl = document.getElementById(`lib-tree-node-${node.id}`);
            if (rowEl) {
              const moreBtn = rowEl.querySelector<HTMLElement>('.node-more-btn');
              const pinBtn = rowEl.querySelector<HTMLElement>('.tree-pin-btn');
              if (document.activeElement === pinBtn && moreBtn) {
                moreBtn.focus();
              } else if (pinBtn) {
                pinBtn.focus();
              } else if (moreBtn) {
                moreBtn.focus();
              }
            }
            return;
          }
        }

        if (e.key === 'ArrowLeft') {
          if (currentIdx !== -1) {
            e.preventDefault();
            const node = visible[currentIdx];
            const rowEl = document.getElementById(`lib-tree-node-${node.id}`);

            if (rowEl && rowEl.contains(document.activeElement) && document.activeElement !== rowEl) {
              rowEl.focus();
              return;
            }

            const hasChildren = node.children && node.children.length > 0;
            const isOpen = openNodes[node.id];

            if (hasChildren && isOpen) {
              setOpenNodes(prev => ({ ...prev, [node.id]: false }));
              return;
            }

            const path = findNodePath(displayedNavNodes, node.id);
            if (path && path.length > 1) {
              const parent = path[path.length - 2];
              setFocusedLibNodeId(parent.id);
            }
            return;
          }
        }

        if (e.key === 'Enter') {
          if (currentIdx !== -1) {
            const node = visible[currentIdx];
            const rowEl = document.getElementById(`lib-tree-node-${node.id}`);
            if (rowEl && rowEl.contains(document.activeElement) && document.activeElement !== rowEl) {
              return;
            }
            e.preventDefault();
            selectNode(node);
            return;
          }
        }
      }

      // Settings Modal on ⌘, / Ctrl+,
      if ((e.metaKey || e.ctrlKey) && (e.key === ',' || e.key === '<')) {
        e.preventDefault();
        setSettingsOpen(true);
        return;
      }

      // Export / Backup on ⌘E / Ctrl+E
      if ((e.metaKey || e.ctrlKey) && (e.key === 'e' || e.key === 'E')) {
        e.preventDefault();
        setBackupOpen(true);
        return;
      }

      // Back navigation: Backspace (when nothing selected), Alt+Left, or '['
      if (
        (e.key === '[' || (e.altKey && e.key === 'ArrowLeft') || (e.key === 'Backspace' && selectedNodeIds.size === 0 && selectedTrackIds.size === 0))
      ) {
        e.preventDefault();
        handleGoBack();
        return;
      }

      // Forward navigation: Alt+Right or ']'
      if (e.key === ']' || (e.altKey && e.key === 'ArrowRight')) {
        e.preventDefault();
        window.history.forward();
        return;
      }

      // Quick filter focus on ⌘F / Ctrl+F
      if ((e.metaKey || e.ctrlKey) && (e.key === 'f' || e.key === 'F')) {
        e.preventDefault();
        filterInputRef.current?.focus();
        return;
      }

      // Select All on ⌘A / Ctrl+A
      if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A')) {
        e.preventDefault();
        const hasChildren = activeNode?.children && activeNode.children.length > 0;
        const hasTracks = activeFlatTracks.length > 0;

        if (hasChildren && (selectedNodeIds.size > 0 || selectedTrackIds.size === 0)) {
          setSelectedTrackIds(new Set());
          setSelectedNodeIds(new Set(activeNode.children.map(c => c.id)));
          showToast(`Selected all ${activeNode.children.length} containers`);
        } else if (hasTracks) {
          setSelectedNodeIds(new Set());
          setSelectedTrackIds(new Set(activeFlatTracks.map(t => t.id)));
          showToast(`Selected all ${activeFlatTracks.length} tracks`);
        }
        return;
      }

      // Deselect All or Dismiss Popups on Escape
      if (e.key === 'Escape') {
        if (workspacePickerOpen) {
          e.preventDefault();
          setWorkspacePickerOpen(false);
          setWorkspacePickerSearch('');
          return;
        }
        if (selectedNodeIds.size > 0 || selectedTrackIds.size > 0) {
          e.preventDefault();
          setSelectedNodeIds(new Set());
          setSelectedTrackIds(new Set());
        }
        return;
      }

      // Toggle Album Completion Status on 'c' / 'C'
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'c' || e.key === 'C')) {
        if (selectedNode && selectedNode.type === 'Album') {
          e.preventDefault();
          handleToggleAlbumCompleted(selectedNode.tracks?.[0]?.a, selectedNode.name);
          return;
        }
        if (firstSelectedTrack && firstSelectedTrack.al) {
          e.preventDefault();
          handleToggleAlbumCompleted(firstSelectedTrack.a, firstSelectedTrack.al);
          return;
        }
        if (activeNode && activeNode.type === 'Album') {
          e.preventDefault();
          const activeArtist = activeNode.tracks?.[0]?.a || (activePath.length > 1 && activePath[activePath.length - 2]?.type === 'Artist' ? activePath[activePath.length - 2].name : '');
          handleToggleAlbumCompleted(activeArtist, activeNode.name);
          return;
        }
      }

      // Create New Container on 'n' / 'N'
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'n' || e.key === 'N')) {
        if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
        e.preventDefault();
        setNewContainerOpen(true);
        return;
      }

      // Add Track Manually on 't' / 'T'
      if (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 't' || e.key === 'T')) {
        if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
        e.preventDefault();
        setNewTrackOpen(true);
        return;
      }

      // Copy (⌘C / Ctrl+C)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'c' || e.key === 'C')) {
        const hasSelection = (window.getSelection()?.toString() || '').trim().length > 0;
        if (!hasSelection && (selectedTrackIds.size > 0 || selectedNodeIds.size > 0 || activeTrack || activeNode)) {
          e.preventDefault();
          copySelectedItems('copy');
          return;
        }
      }

      // Cut (⌘X / Ctrl+X)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'x' || e.key === 'X')) {
        if (activeNode?.id.startsWith('discover:')) return;
        const hasSelection = (window.getSelection()?.toString() || '').trim().length > 0;
        if (!hasSelection && (selectedTrackIds.size > 0 || selectedNodeIds.size > 0 || activeTrack || activeNode)) {
          e.preventDefault();
          copySelectedItems('cut');
          return;
        }
      }

      // Paste (⌘V / Ctrl+V)
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === 'v' || e.key === 'V')) {
        if (activeNode?.id.startsWith('discover:')) return;
        if (clipboard) {
          e.preventDefault();
          pasteClipboard();
          return;
        }
      }

      // Toggle Workspace Dropdown: ⌘\ / Ctrl+\
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && (e.key === '\\' || e.code === 'Backslash')) {
        e.preventDefault();
        setWorkspaceDropdownOpen(prev => !prev);
        return;
      }

      // Library Drawer Keybind: '/' to open/close drawer, rapid double-tap to pin
      if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key === '/') {
        e.preventDefault();
        const now = Date.now();
        const timeSinceLast = now - lastSlashTapTimeRef.current;

        if (timeSinceLast > 0 && timeSinceLast < 280) {
          // Double-tap: PIN drawer
          lastSlashTapTimeRef.current = 0;
          if (slashTapTimeoutRef.current) {
            clearTimeout(slashTapTimeoutRef.current);
            slashTapTimeoutRef.current = null;
          }
          setTreeDropdownOpen(true);
          setIsMenuPinned(prev => {
            const next = !prev;
            showToast(next ? 'Library pinned' : 'Library unpinned');
            return next;
          });
        } else {
          // Single-tap: Toggle drawer (open/close) unless double-tap follows
          lastSlashTapTimeRef.current = now;
          if (slashTapTimeoutRef.current) {
            clearTimeout(slashTapTimeoutRef.current);
          }
          slashTapTimeoutRef.current = setTimeout(() => {
            slashTapTimeoutRef.current = null;
            setTreeDropdownOpen(prev => !prev);
          }, 240);
        }
        return;
      }

      // Music Search & Add keybind: 'a' / 'A', 's' / 'S', or ⌘I / Ctrl+I
      const isSearchShortcut =
        (!e.metaKey && !e.ctrlKey && !e.altKey && (e.key === 'a' || e.key === 'A' || e.key === 's' || e.key === 'S')) ||
        ((e.metaKey || e.ctrlKey) && (e.key === 'i' || e.key === 'I'));

      if (isSearchShortcut) {
        if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
        e.preventDefault();
        const targetId = selectedNode && selectedNode.id !== SYSTEM_RECENTLY_PLAYED_ID
          ? selectedNode.id
          : firstSelectedTrack && firstSelectedTrack.node_id !== SYSTEM_RECENTLY_PLAYED_ID
            ? (firstSelectedTrack.parent_id || 'uncategorized')
            : (activeNode?.id !== SYSTEM_RECENTLY_PLAYED_ID ? (activeNode?.id || 'uncategorized') : 'uncategorized');
        setSearchInitialQuery('');
        setSearchInitialTargetNodeId(targetId);
        setImportModalOpen(true);
        return;
      }

      // Container (Node) Shortcuts
      if (selectedNodeIds.size > 0) {
        if (selectedNode) {
          if (e.key === 'Enter') {
            e.preventDefault();
            selectNode(selectedNode);
            return;
          }
          if (e.key === 'e' || e.key === 'E') {
            if (selectedNode.id.startsWith('discover:') || selectedNode.id === SYSTEM_RECENTLY_PLAYED_ID) return;
            e.preventDefault();
            setNodeToEdit(selectedNode);
            setNodeEditOpen(true);
            return;
          }
          if (e.key === 'r' || e.key === 'R') {
            if (selectedNode.id.startsWith('discover:') || selectedNode.id === SYSTEM_RECENTLY_PLAYED_ID) return;
            e.preventDefault();
            handleResolveNodeIsrcsAction(selectedNode);
            return;
          }
          if (e.key === 'a' || e.key === 'A') {
            if (selectedNode.id.startsWith('discover:') || selectedNode.id === SYSTEM_RECENTLY_PLAYED_ID) return;
            e.preventDefault();
            setNewTrackOpen(true);
            return;
          }
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          if (Array.from(selectedNodeIds).some(id => id.startsWith('discover:') || id === SYSTEM_RECENTLY_PLAYED_ID)) return;
          e.preventDefault();
          if (selectedNodeIds.size === 1 && selectedNode) {
            handleDeleteNodeAction(selectedNode);
          } else {
            const nodesToDelete = Array.from(selectedNodeIds)
              .map(id => findNodeById(tree, id))
              .filter((n): n is LibraryNode => Boolean(n));
            handleBatchDeleteNodesAction(nodesToDelete);
          }
          return;
        }
      }

      // Track Shortcuts
      if (selectedTrackIds.size > 0) {
        if (e.key === 'r' || e.key === 'R') {
          if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
          e.preventDefault();
          if (selectedTrackIds.size === 1 && firstSelectedTrack) {
            handleResolveIsrcAction(firstSelectedTrack);
          } else {
            handleBatchResolveIsrcAction();
          }
          return;
        }
        if (e.key === 'm' || e.key === 'M') {
          if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
          e.preventDefault();
          setMoveTracksOpen(true);
          return;
        }
        if (e.key === 'Backspace' || e.key === 'Delete') {
          if (activeNode?.id.startsWith('discover:') || activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID) return;
          e.preventDefault();
          if (selectedTrackIds.size === 1 && firstSelectedTrack) {
            handleDeleteTrackAction(firstSelectedTrack);
          } else {
            handleBatchDeleteTracksAction();
          }
          return;
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (slashTapTimeoutRef.current) {
        clearTimeout(slashTapTimeoutRef.current);
      }
    };
  }, [
    selectedNodeId,
    selectedNodeIds,
    selectedNode,
    selectedTrackIds,
    firstSelectedTrack,
    importModalOpen,
    commandPaletteOpen,
    newContainerOpen,
    newTrackOpen,
    moveTracksOpen,
    nodeEditOpen,
    backupOpen,
    settingsOpen,
    columnMenuOpen,
    activeNode,
    activeNodeId,
    activePath,
    activeTrack,
    clipboard,
    workspacePickerOpen,
    treeDropdownOpen,
    focusedLibNodeId,
    displayedNavNodes,
    openNodes,
  ]);

  // Helper to sort tracks
  const sortTracks = (tracks: Track[]): Track[] => {
    if (!sortConfig) {
      return [...tracks].sort((a, b) => ((a.sort_order ?? 0) - (b.sort_order ?? 0)) || (a.id - b.id));
    }
    const { key, direction } = sortConfig;
    const mult = direction === 'asc' ? 1 : -1;

    return [...tracks].sort((a, b) => {
      let va: any = '';
      let vb: any = '';

      switch (key) {
        case 'track_no':
          va = a.sort_order ?? 0;
          vb = b.sort_order ?? 0;
          break;
        case 'title':
          va = a.t.toLowerCase();
          vb = b.t.toLowerCase();
          break;
        case 'artist':
          va = a.a.toLowerCase();
          vb = b.a.toLowerCase();
          break;
        case 'album':
          va = a.al.toLowerCase();
          vb = b.al.toLowerCase();
          break;
        case 'year':
          va = a.y || 0;
          vb = b.y || 0;
          break;
        case 'format':
          va = a.f.toLowerCase();
          vb = b.f.toLowerCase();
          break;
        case 'cat':
          va = a.c.toLowerCase();
          vb = b.c.toLowerCase();
          break;
        case 'bc':
          va = a.bc.toLowerCase();
          vb = b.bc.toLowerCase();
          break;
        case 'mbid':
          va = a.mb.toLowerCase();
          vb = b.mb.toLowerCase();
          break;
        case 'isrc':
          va = a.isrc.toLowerCase();
          vb = b.isrc.toLowerCase();
          break;
        case 'len':
          va = a.len || 0;
          vb = b.len || 0;
          break;
        case 'bpm':
          va = a.bpm || 0;
          vb = b.bpm || 0;
          break;
        case 'key':
          va = a.key.toLowerCase();
          vb = b.key.toLowerCase();
          break;
      }

      if (va > vb) return 1 * mult;
      if (va < vb) return -1 * mult;
      return ((a.sort_order ?? 0) - (b.sort_order ?? 0)) || (a.id - b.id);
    });
  };

  // Helper to sort container nodes (folders)
  const sortNodes = (nodes: LibraryNode[]): LibraryNode[] => {
    if (!sortConfig) return nodes;
    const { key, direction } = sortConfig;
    const mult = direction === 'asc' ? 1 : -1;

    return [...nodes].sort((a, b) => {
      let va: any = '';
      let vb: any = '';

      switch (key) {
        case 'track_no':
          va = a.sort_order ?? 0;
          vb = b.sort_order ?? 0;
          break;
        case 'title':
        case 'album':
          va = a.name.toLowerCase();
          vb = b.name.toLowerCase();
          break;
        case 'artist': {
          const artA = a.tracks?.[0]?.a || a.name;
          const artB = b.tracks?.[0]?.a || b.name;
          va = artA.toLowerCase();
          vb = artB.toLowerCase();
          break;
        }
        case 'year': {
          const ya = a.tracks?.[0]?.y || (a as any).year || 0;
          const yb = b.tracks?.[0]?.y || (b as any).year || 0;
          return (ya - yb) * mult;
        }
        case 'format':
          va = ((a as any).format || (a.tracks?.[0]?.f) || a.type).toLowerCase();
          vb = ((b as any).format || (b.tracks?.[0]?.f) || b.type).toLowerCase();
          break;
        case 'cat':
          va = (a.tracks?.[0]?.c || '').toLowerCase();
          vb = (b.tracks?.[0]?.c || '').toLowerCase();
          break;
        case 'len': {
          const la = flattenTracks(a).reduce((sum, t) => sum + (t.len || 0), 0);
          const lb = flattenTracks(b).reduce((sum, t) => sum + (t.len || 0), 0);
          return (la - lb) * mult;
        }
        default:
          va = a.name.toLowerCase();
          vb = b.name.toLowerCase();
          break;
      }

      if (va > vb) return 1 * mult;
      if (va < vb) return -1 * mult;
      return 0;
    });
  };

  // Deep search predicate for tracks across title, artist, album, cat, barcode, MBID, ISRC, etc.
  const trackMatches = (t: Track, query: string): boolean => {
    if (!query) return true;
    const q = query.toLowerCase();
    return Boolean(
      (t.t && t.t.toLowerCase().includes(q)) ||
      (t.a && t.a.toLowerCase().includes(q)) ||
      (t.al && t.al.toLowerCase().includes(q)) ||
      (t.c && t.c.toLowerCase().includes(q)) ||
      (t.bc && t.bc.toLowerCase().includes(q)) ||
      (t.mb && t.mb.toLowerCase().includes(q)) ||
      (t.isrc && t.isrc.toLowerCase().includes(q)) ||
      (t.f && t.f.toLowerCase().includes(q)) ||
      (t.key && t.key.toLowerCase().includes(q)) ||
      (t.y ? String(t.y).includes(q) : false) ||
      (t.bpm ? String(t.bpm).includes(q) : false)
    );
  };

  // Deep recursive search predicate for folders at any depth
  const nodeMatchesSearch = (node: LibraryNode, query: string): boolean => {
    if (!query) return true;
    const q = query.toLowerCase();
    if (node.name && node.name.toLowerCase().includes(q)) return true;
    if (node.type && node.type.toLowerCase().includes(q)) return true;
    if (node.tracks && node.tracks.some(t => trackMatches(t, q))) return true;
    if (node.children && node.children.some(child => nodeMatchesSearch(child, q))) return true;
    return false;
  };

  // Render tree node recursively in navigation submenu
  const renderTreeNode = (n: LibraryNode, depth: number) => {
    const hasChildren = n.children && n.children.length > 0;
    const isOpen = openNodes[n.id] ?? false;
    const isActive = activeNode?.id === n.id;
    const isSelected = selectedNodeIds.has(n.id);
    const isTarget = dropTargetNodeId === n.id;
    const isDragging = draggingNodeIds.includes(n.id) || draggingNodeId === n.id;
    const isSystem = isSystemNode(n.id);
    const isPinned = !isSystem && pinnedCrateIds.includes(n.id);

    return (
      <React.Fragment key={n.id}>
        <div
          id={`lib-tree-node-${n.id}`}
          className={`n ${isActive ? 'on' : ''} ${isSelected ? 'is-selected' : ''} ${isTarget ? 'is-drop-target' : ''} ${isDragging ? 'is-dragging' : ''} ${focusedLibNodeId === n.id ? 'is-keyboard-focused' : ''} ${isSystem ? 'is-system-folder' : ''}`}
          style={{ paddingLeft: `${6 + depth * 14}px` }}
          tabIndex={0}
          role="treeitem"
          aria-selected={isActive || isSelected}
          onClick={(e) => {
            if (e.shiftKey && lastSelectedNodeIdRef.current) {
              e.stopPropagation();
              setSelectedTrackIds(new Set());
              const flatVisible = flattenVisibleTree(tree, openNodes);
              const lastIdx = flatVisible.findIndex(item => item.id === lastSelectedNodeIdRef.current);
              const currIdx = flatVisible.findIndex(item => item.id === n.id);
              if (lastIdx !== -1 && currIdx !== -1) {
                const start = Math.min(lastIdx, currIdx);
                const end = Math.max(lastIdx, currIdx);
                const rangeIds = flatVisible.slice(start, end + 1).map(item => item.id);
                setSelectedNodeIds(prev => {
                  const next = (e.metaKey || e.ctrlKey) ? new Set(prev) : new Set<string>();
                  rangeIds.forEach(id => next.add(id));
                  return next;
                });
                return;
              }
            }
            lastSelectedNodeIdRef.current = n.id;

            if (e.shiftKey || e.metaKey || e.ctrlKey) {
              e.stopPropagation();
              setSelectedTrackIds(new Set());
              setSelectedNodeIds(prev => {
                const next = new Set(prev);
                if (next.has(n.id)) next.delete(n.id);
                else next.add(n.id);
                return next;
              });
            } else {
              selectNode(n);
              if (hasChildren) {
                setOpenNodes(prev => ({ ...prev, [n.id]: !prev[n.id] }));
              }
            }
          }}
          onContextMenu={e => handleNodeContextMenu(e, n)}
          onAuxClick={e => {
            if (e.button === 1) {
              e.preventDefault();
              openInNewWorkspace(n);
            }
          }}
          draggable={!isSystem}
          onDragStart={e => !isSystem && handleNodeDragStart(e, n)}
          onDragEnd={handleDragEnd}
          onDragOver={e => handleNodeDragOver(e, n)}
          onDragLeave={e => handleNodeDragLeave(e, n)}
          onDrop={e => handleNodeDrop(e, n)}
        >
          <span
            className={`ar ${isOpen ? 'o' : ''}`}
            onClick={e => (hasChildren ? toggleNodeExpansion(n.id, e) : undefined)}
          >
            {hasChildren ? '›' : ''}
          </span>
          <CoverArt
            id={n.id}
            src={n.cover_url || null}
            alt={n.name}
            size={18}
            type="folder"
            seed={n.name}
            rounded={3}
          />
          <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', flex: 1, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <span>{n.name}</span>
          </span>

          {/* Quick pin & manage buttons on hover / focus */}
          <div className="tree-node-actions" onClick={e => e.stopPropagation()}>
            {!isSystem && (
              <button
                type="button"
                className={`tree-pin-btn ${isPinned ? 'pinned' : ''}`}
                title={isPinned ? 'Unpin folder' : 'Pin folder to top'}
                tabIndex={0}
                onClick={e => togglePinCrate(n.id, e)}
                onKeyDown={e => {
                  if (e.key === 'ArrowLeft') {
                    e.preventDefault();
                    document.getElementById(`lib-tree-node-${n.id}`)?.focus();
                  } else if (e.key === 'ArrowRight') {
                    e.preventDefault();
                    const moreBtn = document.getElementById(`lib-tree-node-${n.id}`)?.querySelector<HTMLElement>('.node-more-btn');
                    moreBtn?.focus();
                  }
                }}
              >
                <Pin size={11} style={isPinned ? { color: '#f59e0b', fill: '#f59e0b' } : undefined} />
              </button>
            )}
            <button
              type="button"
              className="node-more-btn"
              title={`Manage ${n.name}`}
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                setNodeToEdit(n);
                setNodeEditOpen(true);
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const pinBtn = document.getElementById(`lib-tree-node-${n.id}`)?.querySelector<HTMLElement>('.tree-pin-btn');
                  if (pinBtn) pinBtn.focus();
                  else document.getElementById(`lib-tree-node-${n.id}`)?.focus();
                }
              }}
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        </div>
        {isOpen && hasChildren && n.children.map(c => renderTreeNode(c, depth + 1))}
      </React.Fragment>
    );
  };

  // Filtered nodes for the unified workspace crate selection popup
  const filteredPickerNodes = useMemo(() => {
    const baseNodes = displayedNavNodes;
    if (!workspacePickerSearch.trim()) return baseNodes;

    const q = workspacePickerSearch.trim().toLowerCase();
    const filterRec = (nodes: LibraryNode[]): LibraryNode[] => {
      const out: LibraryNode[] = [];
      for (const n of nodes) {
        const matchesSelf = n.name.toLowerCase().includes(q) || (n.type && n.type.toLowerCase().includes(q));
        const filteredChildren = n.children ? filterRec(n.children) : [];
        if (matchesSelf || filteredChildren.length > 0) {
          out.push({
            ...n,
            children: filteredChildren.length > 0 ? filteredChildren : n.children,
          });
        }
      }
      return out;
    };
    return filterRec(baseNodes);
  }, [displayedNavNodes, workspacePickerSearch]);

  // Render tree node in unified workspace crate picker popup
  const renderPickerTreeNode = (n: LibraryNode, depth: number) => {
    const hasChildren = n.children && n.children.length > 0;
    const isSearching = Boolean(workspacePickerSearch.trim());
    const isOpen = isSearching || (openNodes[n.id] ?? false);
    const isCurrentActive = activeNode?.id === n.id;
    const isPinned = pinnedCrateIds.includes(n.id);
    const openWs = workspaces.find(w => w.nodeId === n.id);

    return (
      <React.Fragment key={`ws-pick-${n.id}`}>
        <div
          className={`workspace-picker-tree-item ${isCurrentActive ? 'is-active-view' : ''} ${openWs ? 'is-open-ws' : ''}`}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          onClick={() => {
            if (openWs) {
              switchWorkspace(openWs.id);
            } else {
              openInNewWorkspace(n);
            }
            setWorkspacePickerOpen(false);
            setWorkspacePickerSearch('');
          }}
          title={openWs ? `Switch to "${n.name}" workspace` : `Open "${n.name}" in new workspace`}
        >
          <span
            className={`ar ${isOpen ? 'o' : ''}`}
            onClick={e => {
              if (hasChildren) {
                toggleNodeExpansion(n.id, e);
              }
            }}
          >
            {hasChildren ? '›' : ''}
          </span>
          <CoverArt
            id={n.id}
            src={n.cover_url || null}
            alt={n.name}
            size={18}
            type={n.type === 'Artist' ? 'artist' : n.type === 'Playlist' ? 'playlist' : n.type === 'Folder' ? 'folder' : 'album'}
            seed={n.name}
            rounded={n.type === 'Artist' ? 'full' : 3}
          />
          <span className="workspace-picker-item-name">{n.name}</span>
          <div className="workspace-picker-item-meta">
            {n.category && !isSystemNode(n.id) ? (
              <span className="workspace-picker-cat-badge">{n.category}</span>
            ) : null}
            <span className="workspace-picker-type-badge">{n.type}</span>
            {n.tracks && n.tracks.length > 0 && (
              <span className="workspace-picker-count-badge">{n.tracks.length}</span>
            )}
          </div>
        </div>
        {isOpen && hasChildren && n.children.map(c => renderPickerTreeNode(c, depth + 1))}
      </React.Fragment>
    );
  };

  // Render table rows recursively for current node and its children
  const renderSections = (n: LibraryNode, depth: number): React.ReactNode[] => {
    const activeCols = COLUMNS.filter(c => visibleColumns[c.key]);
    const colSpan = activeCols.length + 1;
    const nodesOut: React.ReactNode[] = [];

    const q = filterText.trim().toLowerCase();

    // Filter tracks if filterText is active
    let nodeTracks = n.tracks || [];
    if (q) {
      const containerMatchedDirectly = n.name.toLowerCase().includes(q) || n.type.toLowerCase().includes(q);
      if (!containerMatchedDirectly) {
        nodeTracks = nodeTracks.filter(t => trackMatches(t, q));
      }
    }

    // Map each track in this container to its unique 1-based sequence
    const trackOrderMap = new Map<number, number>();
    const seenOrders = new Set<number>();
    let hasConflictingOrders = false;
    for (const t of (n.tracks || [])) {
      if (t.sort_order === undefined || t.sort_order <= 0 || seenOrders.has(t.sort_order)) {
        hasConflictingOrders = true;
        break;
      }
      seenOrders.add(t.sort_order);
    }

    (n.tracks || []).forEach((t, i) => {
      // If authentic unique positive sort_orders already exist, keep them; otherwise use clean sequential 1..N
      const num = hasConflictingOrders ? (i + 1) : (t.sort_order ?? (i + 1));
      trackOrderMap.set(t.id, num);
    });

    const sorted = sortTracks(nodeTracks);

    // Track rows
    sorted.forEach((t, idx) => {
      const isSelected = selectedTrackIds.has(t.id);
      const completionActiveForTrack = isNodeCompletionEnabled(n.id);
      const isTrackAlbumIncomplete = completionActiveForTrack && Boolean(t.al) && !isAlbumCompleted(t.a, t.al, completedAlbumKeys);
      nodesOut.push(
        <tr
          key={`t-${t.id}`}
          className={`t ${isSelected ? 's is-selected' : ''} ${draggingTrackIds.includes(t.id) ? 'is-dragging' : ''} ${isTrackAlbumIncomplete ? 'album-incomplete' : ''}`}
          tabIndex={0}
          role="row"
          draggable={true}
          onDragStart={e => handleTrackDragStart(e, t)}
          onDragEnd={handleDragEnd}
          onClick={e => handleTrackClick(t, e)}
          onDoubleClick={e => handleTrackDoubleClick(t, e)}
          onContextMenu={e => handleTrackContextMenu(e, t)}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              const next = e.currentTarget.nextElementSibling as HTMLElement | null;
              if (next && next.classList.contains('t')) next.focus();
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              const prev = e.currentTarget.previousElementSibling as HTMLElement | null;
              if (prev && prev.classList.contains('t')) prev.focus();
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              const moreBtn = e.currentTarget.querySelector<HTMLElement>('.node-more-btn');
              if (moreBtn) moreBtn.focus();
            } else if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              setSelectedTrackIds(prev => {
                const next = new Set(prev);
                if (next.has(t.id)) next.delete(t.id);
                else next.add(t.id);
                return next;
              });
              lastSelectedTrackIdRef.current = t.id;
            }
          }}
        >
          {activeCols.map((col, colIdx) => {
            const cellStyle = colIdx === 0 ? { paddingLeft: `${14 + depth * 18}px` } : undefined;
            const titleCellStyle = { paddingLeft: `${(colIdx === 0 ? 14 : 6) + depth * 18}px` };

            if (col.key === 'track_no') {
              const trackNum = trackOrderMap.get(t.id) ?? (idx + 1);
              return (
                <td
                  key={col.key}
                  className="mono"
                  style={{
                    textAlign: 'right',
                    paddingRight: 10,
                    color: 'var(--mu)',
                    fontSize: '11px',
                    userSelect: 'none',
                    width: 38,
                  }}
                >
                  {trackNum}
                </td>
              );
            }
            if (col.key === 'title') {
              return (
                <td key={col.key} style={titleCellStyle}>
                  <div className="tree-node-cell" style={{ display: 'flex', alignItems: 'center', gap: 8, position: 'relative' }}>
                    {!appSettings.disableMusicPreviews && (
                      <button
                        type="button"
                        className="track-play-btn"
                        onMouseEnter={() => playerService.prewarmTrack(t)}
                        onClick={(e) => {
                          e.stopPropagation();
                          const isCurrent = playerState.currentTrack?.id === t.id;
                          if (isCurrent && playerState.isPlaying) {
                            playerService.pause();
                          } else if (isCurrent) {
                            playerService.resume();
                          } else {
                            playerService.playTrack(t, sorted, deezerSession?.arl);
                          }
                        }}
                        style={{
                          background: playerState.currentTrack?.id === t.id && playerState.isPlaying
                            ? 'rgba(255, 255, 255, 0.22)'
                            : 'rgba(255, 255, 255, 0.08)',
                          border: '1px solid ' + (playerState.currentTrack?.id === t.id && playerState.isPlaying
                            ? 'rgba(255, 255, 255, 0.45)'
                            : 'rgba(255, 255, 255, 0.15)'),
                          color: playerState.currentTrack?.id === t.id ? '#ffffff' : '#d4d4d8',
                          cursor: 'pointer',
                          padding: 0,
                          borderRadius: '50%',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 20,
                          height: 20,
                          flexShrink: 0,
                          transition: 'all 0.15s ease',
                        }}
                        title={playerState.currentTrack?.id === t.id && playerState.isPlaying ? 'Pause' : isDlinked ? 'Play full track on Deezer' : 'Play 30s preview'}
                      >
                        {playerState.currentTrack?.id === t.id && playerState.isLoading ? (
                          <Loader2 size={11} className="animate-spin" />
                        ) : playerState.currentTrack?.id === t.id && playerState.isPlaying ? (
                          <Pause size={10} fill="currentColor" />
                        ) : (
                          <Play size={10} fill="currentColor" style={{ marginLeft: 1 }} />
                        )}
                      </button>
                    )}
                    <CoverArt
                      id={t.id}
                      src={t.cover_url || (n.type === 'Album' ? n.cover_url : null)}
                      alt={t.t}
                      size={24}
                      type="track"
                      seed={t.al || t.t || t.a}
                      rounded={4}
                    />
                    <span
                      className={`ttl ${playerState.currentTrack?.id === t.id ? 'is-playing' : ''}`}
                      tabIndex={0}
                      style={playerState.currentTrack?.id === t.id ? { color: '#ffffff', fontWeight: 600 } : undefined}
                    >
                      {t.t}
                    </span>
                  </div>
                </td>
              );
            }
            if (col.key === 'artist') {
              return (
                <td key={col.key} style={cellStyle}>
                  {t.a ? (
                    <span
                      className="table-nav-link"
                      title={`Go to ${t.a}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNavigateToArtist(t.a);
                      }}
                    >
                      {t.a}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              );
            }
            if (col.key === 'album') {
              return (
                <td key={col.key} style={cellStyle}>
                  {t.al ? (
                    <span
                      className="table-nav-link"
                      title={`Go to ${t.al}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleNavigateToAlbum(t.al, t.a);
                      }}
                    >
                      {t.al}
                    </span>
                  ) : (
                    '—'
                  )}
                </td>
              );
            }
            if (col.key === 'year') return <td key={col.key} style={cellStyle}>{t.y || '—'}</td>;
            if (col.key === 'format') return <td key={col.key} style={cellStyle}>{t.f || '—'}</td>;
            if (col.key === 'cat') return <td key={col.key} style={cellStyle} className="mono">{t.c || '—'}</td>;
            if (col.key === 'bc') return <td key={col.key} style={cellStyle} className="mono">{t.bc || '—'}</td>;
            if (col.key === 'mbid') {
              const displayMbid = t.mb && t.mb.length > 8 ? `${t.mb.slice(0, 8)}…` : t.mb || '—';
              return (
                <td key={col.key} style={cellStyle} className="mono" title={t.mb}>
                  {displayMbid}
                </td>
              );
            }
            if (col.key === 'isrc') return <td key={col.key} style={cellStyle} className="mono">{t.isrc || '—'}</td>;
            if (col.key === 'len') return <td key={col.key} style={cellStyle} className="mono">{fmtDuration(t.len)}</td>;
            if (col.key === 'bpm') return <td key={col.key} style={cellStyle} className="mono">{t.bpm || '—'}</td>;
            if (col.key === 'key') return <td key={col.key} style={cellStyle} className="mono">{t.key || '—'}</td>;
            return <td key={col.key} style={cellStyle}>—</td>;
          })}
          <td style={{ width: 36, textAlign: 'right', paddingRight: 8 }}>
            <button
              type="button"
              className="node-more-btn track-more-btn"
              title="More options"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                handleTrackContextMenu(e, t);
              }}
              onKeyDown={e => {
                if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  const row = e.currentTarget.closest('tr');
                  row?.focus();
                }
              }}
            >
              <MoreHorizontal size={13} />
            </button>
          </td>
        </tr>
      );
    });

    // Sub-containers aligned with table rows and structured in tree layout
    if (n.children && n.children.length > 0) {
      let nodeChildren = n.children;
      if (q) {
        nodeChildren = nodeChildren.filter(child => nodeMatchesSearch(child, q));
      }
      nodeChildren = sortNodes(nodeChildren);

      nodeChildren.forEach(child => {
        const isDiscoverAlbum = child.id.startsWith('discover:album:');
        const childTracks = flattenTracks(child);
        const hasSubItems = (child.children && child.children.length > 0) || childTracks.length > 0 || isDiscoverAlbum;
        const isCollapsed = q ? false : (hasSubItems ? isSectionCollapsed(child, depth) : true);
        const isNodeSelected = selectedNodeIds.has(child.id);
        const isDropTarget = dropTargetNodeId === child.id;
        const isDragging = draggingNodeIds.includes(child.id) || draggingNodeId === child.id;

        const isChildAlbum = child.type === 'Album';
        const childArtist = child.tracks?.[0]?.a || (n.type === 'Artist' ? n.name : (activeNode?.type === 'Artist' ? activeNode.name : ''));
        const isChildCompleted = isChildAlbum ? isAlbumCompleted(childArtist, child.name, completedAlbumKeys) : false;
        const completionActiveForChild = isNodeCompletionEnabled(child.id);
        const isAlbumIncomplete = completionActiveForChild && isChildAlbum && !isChildCompleted;
        const isAlbumCompletedState = completionActiveForChild && isChildAlbum && isChildCompleted;

        nodesOut.push(
          <tr
            key={`h-${child.id}`}
            className={`t container-row ${child.type.toLowerCase()}-row ${!hasSubItems ? 'is-empty' : ''} ${isNodeSelected ? 's is-selected' : ''} ${isDropTarget ? 'is-drop-target' : ''} ${isDragging ? 'is-dragging' : ''} ${isAlbumIncomplete ? 'album-incomplete' : ''} ${isAlbumCompletedState ? 'album-completed' : ''}`}
            tabIndex={0}
            role="row"
            data-context-type="node"
            data-node-id={child.id}
            draggable={!child.id.startsWith('discover:')}
            onDragStart={e => handleNodeDragStart(e, child)}
            onDragEnd={handleDragEnd}
            onDragOver={e => handleNodeDragOver(e, child)}
            onDragLeave={e => handleNodeDragLeave(e, child)}
            onDrop={e => handleNodeDrop(e, child)}
            onClick={e => handleNodeClick(child, hasSubItems, isCollapsed, e)}
            onDoubleClick={() => selectNode(child)}
            onContextMenu={e => handleNodeContextMenu(e, child)}
            onAuxClick={e => {
              if (e.button === 1) {
                e.preventDefault();
                openInNewWorkspace(child);
              }
            }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                const next = e.currentTarget.nextElementSibling as HTMLElement | null;
                if (next && next.classList.contains('t')) next.focus();
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                const prev = e.currentTarget.previousElementSibling as HTMLElement | null;
                if (prev && prev.classList.contains('t')) prev.focus();
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                if (hasSubItems && isCollapsed) {
                  toggleSectionCollapse(child.id, isCollapsed);
                } else {
                  const moreBtn = e.currentTarget.querySelector<HTMLElement>('.node-more-btn');
                  if (moreBtn) moreBtn.focus();
                }
              } else if (e.key === 'ArrowLeft') {
                e.preventDefault();
                if (hasSubItems && !isCollapsed) {
                  toggleSectionCollapse(child.id, isCollapsed);
                }
              } else if (e.key === 'Enter') {
                e.preventDefault();
                selectNode(child);
              }
            }}
          >
            {activeCols.map((col, colIdx) => {
              const cellStyle = colIdx === 0 ? { paddingLeft: `${14 + depth * 18}px` } : undefined;
              const titleCellStyle = { paddingLeft: `${(colIdx === 0 ? 14 : 6) + depth * 18}px` };

              if (col.key === 'track_no') {
                return (
                  <td
                    key={col.key}
                    style={{ textAlign: 'right', paddingRight: 10, color: 'transparent', fontSize: '11px', userSelect: 'none', width: 38 }}
                    className="mono"
                  >
                    —
                  </td>
                );
              }

              if (col.key === 'title') {
                return (
                  <td key={col.key} style={titleCellStyle}>
                    <div className="tree-node-cell" style={{ display: 'flex', alignItems: 'center', gap: 8, position: 'relative' }}>
                      {/* Expand / Collapse Chevron */}
                      {loadingAlbumIds.has(child.id) ? (
                        <span style={{ width: 14, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
                          <Loader2 size={12} className="animate-spin" style={{ color: '#818cf8' }} />
                        </span>
                      ) : hasSubItems ? (
                        <span
                          className={`ar ${isCollapsed ? '' : 'o'}`}
                          title={isCollapsed ? 'Expand' : 'Collapse'}
                          onClick={e => {
                            e.stopPropagation();
                            toggleSectionCollapse(child.id, isCollapsed);
                          }}
                        >
                          ›
                        </span>
                      ) : (
                        <span className="ar empty" style={{ width: 14 }} />
                      )}

                      {/* CoverArt (Folders and Playlists keep their own container cover or procedural avatar, never borrowing track 1's cover) */}
                      <CoverArt
                        id={child.id}
                        src={child.type === 'Folder' || child.type === 'Playlist' ? (child.cover_url || null) : (child.cover_url || child.tracks?.[0]?.cover_url || null)}
                        alt={child.name}
                        size={24}
                        type={child.type === 'Artist' ? 'artist' : child.type === 'Playlist' ? 'playlist' : child.type === 'Folder' ? 'folder' : 'album'}
                        seed={child.name}
                        rounded={child.type === 'Artist' ? 'full' : 4}
                      />

                      {/* Name */}
                      <span className="ttl container-ttl">
                        {child.name}
                      </span>
                    </div>
                  </td>
                );
              }

              if (col.key === 'artist') {
                const artistDisplay = child.type === 'Album'
                  ? (child.tracks?.[0]?.a || '—')
                  : child.type === 'Artist'
                    ? child.name
                    : '—';
                return (
                  <td key={col.key} style={cellStyle}>
                    {artistDisplay && artistDisplay !== '—' ? (
                      <span
                        className="table-nav-link"
                        title={`Go to ${artistDisplay}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleNavigateToArtist(artistDisplay);
                        }}
                      >
                        {artistDisplay}
                      </span>
                    ) : (
                      '—'
                    )}
                  </td>
                );
              }

              if (col.key === 'album') {
                const albumDisplay = child.type === 'Album'
                  ? child.name
                  : child.type === 'Artist'
                    ? (child.children?.length ? `${child.children.length} releases` : '—')
                    : '—';
                const isClickableAlbum = child.type === 'Album';
                return (
                  <td key={col.key} style={cellStyle}>
                    {isClickableAlbum && albumDisplay && albumDisplay !== '—' ? (
                      <span
                        className="table-nav-link"
                        title={`Go to ${albumDisplay}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleNavigateToAlbum(child.name, child.tracks?.[0]?.a);
                        }}
                      >
                        {albumDisplay}
                      </span>
                    ) : (
                      albumDisplay
                    )}
                  </td>
                );
              }

              if (col.key === 'year') {
                const yearDisplay = child.type === 'Album'
                  ? (child.tracks?.[0]?.y || (child as any).year || '—')
                  : '—';
                return <td key={col.key} style={cellStyle}>{yearDisplay}</td>;
              }

              if (col.key === 'format') {
                const formatDisplay = child.type === 'Album'
                  ? (child.tracks?.[0]?.f || (child as any).format || 'Album')
                  : child.type;
                return <td key={col.key} style={cellStyle}>{formatDisplay}</td>;
              }

              if (col.key === 'cat') {
                const catDisplay = child.type === 'Album' ? (child.tracks?.[0]?.c || '—') : '—';
                return <td key={col.key} style={cellStyle} className="mono">{catDisplay}</td>;
              }

              if (col.key === 'bc') {
                const bcDisplay = child.type === 'Album' ? (child.tracks?.[0]?.bc || '—') : '—';
                return <td key={col.key} style={cellStyle} className="mono">{bcDisplay}</td>;
              }

              if (col.key === 'mbid') {
                const mb = child.type === 'Album' ? (child.tracks?.[0]?.mb || '') : '';
                const displayMbid = mb && mb.length > 8 ? `${mb.slice(0, 8)}…` : mb || '—';
                return (
                  <td key={col.key} style={cellStyle} className="mono" title={mb || undefined}>
                    {displayMbid}
                  </td>
                );
              }

              if (col.key === 'isrc') {
                if (child.type === 'Album') {
                  const withIsrc = childTracks.filter(t => t.isrc && t.isrc !== '—').length;
                  return (
                    <td key={col.key} style={cellStyle} className="mono">
                      {childTracks.length > 0 ? `${withIsrc}/${childTracks.length}` : '—'}
                    </td>
                  );
                }
                return <td key={col.key} style={cellStyle}>—</td>;
              }

              if (col.key === 'len') {
                const totalSeconds = childTracks.reduce((p, x) => p + (x.len || 0), 0);
                const lenDisplay = totalSeconds > 0
                  ? fmtDuration(totalSeconds)
                  : (child as any).trackCount ? `${(child as any).trackCount} tracks` : (child.children?.length ? `${child.children.length} items` : '—');
                return <td key={col.key} style={cellStyle} className="mono">{lenDisplay}</td>;
              }

              if (col.key === 'bpm') return <td key={col.key} style={cellStyle}>—</td>;
              if (col.key === 'key') return <td key={col.key} style={cellStyle}>—</td>;

              return <td key={col.key} style={cellStyle}>—</td>;
            })}

            <td style={{ width: 36, textAlign: 'right', paddingRight: 8 }}>
              {!child.id.startsWith('discover:') && (
                <button
                  type="button"
                  className="node-more-btn"
                  title={`Manage ${child.name}`}
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    setNodeToEdit(child);
                    setNodeEditOpen(true);
                  }}
                  onKeyDown={e => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      const row = e.currentTarget.closest('tr');
                      row?.focus();
                    }
                  }}
                >
                  <MoreHorizontal size={13} />
                </button>
              )}
            </td>
          </tr>
        );

        if (hasSubItems && !isCollapsed) {
          nodesOut.push(...renderSections(child, depth + 1));
        }
      });
    }

    return nodesOut;
  };

  // Reusable Studio Dark Glass Library Drawer & Real Sidebar Panel
  const renderLibraryDrawerPanel = (isDockedSidebar: boolean) => (
    <div className={`drawer-library-expanded-panel ${isDockedSidebar ? 'is-docked' : ''}`}>
      {/* Draggable Header with CMD+K Shortcut & Dock Toggle */}
      <div
        className="drawer-menu-header-row"
        onMouseDown={isDockedSidebar ? handleDockedHeaderDragStart : handleLibDragStart}
        onClick={handleLibHeaderClick}
        title={
          isDockedSidebar
            ? "Drag header to undock into floating window · Click 5 times to snap back"
            : "Drag header to move · Drag to left/right edge to dock as real sidebar · Click 5 times to snap back"
        }
      >
        <button
          type="button"
          className="drawer-cmdk-trigger-btn"
          tabIndex={0}
          onClick={() => {
            if (!isMenuPinnedRef.current && !isDockedSidebar) {
              setTreeDropdownOpen(false);
            }
            setCommandPaletteOpen(true);
          }}
          onMouseDown={e => e.stopPropagation()}
          title="Open Command Palette (⌘K)"
          onKeyDown={e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              const visible = flattenVisibleTree(displayedNavNodes, openNodes);
              if (visible.length > 0) setFocusedLibNodeId(visible[0].id);
            } else if (e.key === 'ArrowRight') {
              e.preventDefault();
              const pinBtn = dropdownContainerRef.current?.querySelector<HTMLElement>('.drawer-pin-compact-btn');
              pinBtn?.focus();
            }
          }}
        >
          <Search size={12} className="drawer-cmdk-icon" />
          <span className="drawer-cmdk-label">Search library &amp; commands...</span>
          <kbd className="drawer-cmdk-kbd">⌘K</kbd>
        </button>

        {/* Compact Simple Pin Button */}
        <button
          type="button"
          className={`drawer-pin-compact-btn ${isMenuPinned ? 'is-pinned' : ''}`}
          tabIndex={0}
          onClick={() => setIsMenuPinned(!isMenuPinned)}
          onMouseDown={e => e.stopPropagation()}
          title={isMenuPinned ? 'Unpin window (click outside will close)' : 'Pin window (stay open)'}
          aria-label={isMenuPinned ? 'Unpin window' : 'Pin window'}
          onKeyDown={e => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              const visible = flattenVisibleTree(displayedNavNodes, openNodes);
              if (visible.length > 0) setFocusedLibNodeId(visible[0].id);
            } else if (e.key === 'ArrowLeft') {
              e.preventDefault();
              const cmdkBtn = dropdownContainerRef.current?.querySelector<HTMLElement>('.drawer-cmdk-trigger-btn');
              cmdkBtn?.focus();
            }
          }}
        >
          <Pin size={12} style={isMenuPinned ? { color: '#f59e0b', fill: '#f59e0b' } : undefined} />
        </button>

        {/* Category Grouping Toggle Button */}
        <button
          type="button"
          className={`drawer-category-toggle-btn ${isSectionByCategory ? 'active' : ''}`}
          tabIndex={0}
          onClick={() => {
            setIsSectionByCategory(prev => {
              const next = !prev;
              try { localStorage.setItem('fmsort_section_by_category', JSON.stringify(next)); } catch {}
              return next;
            });
          }}
          onMouseDown={e => e.stopPropagation()}
          title={isSectionByCategory ? 'Sectioning by Category (Active) · Click for flat tree' : 'Enable Category sectioning'}
          aria-label="Toggle Category sectioning"
        >
          <FolderTree size={12} />
        </button>

        {/* Add New Category Button */}
        <button
          type="button"
          className="drawer-category-toggle-btn"
          tabIndex={0}
          onClick={handleAddCategoryPrompt}
          onMouseDown={e => e.stopPropagation()}
          title="Create new Category section"
          aria-label="New Category"
        >
          <Plus size={12} />
        </button>
      </div>

      {/* Directory Tree List with Custom Scrollbar */}
      <div className="drawer-tree-list custom-fmsort-scrollbar">
        {loading ? (
          <div style={{ color: 'var(--mu)', padding: '16px 12px', fontSize: 12 }}>Loading library...</div>
        ) : tree.length === 0 ? (
          <div className="empty-sidebar-box" style={{ padding: 14 }}>
            <CoverArt size={28} type="folder" seed="Library" rounded={6} style={{ marginBottom: 6 }} />
            <div style={{ fontWeight: 600, fontSize: 12, marginBottom: 3, color: '#f4f4f5' }}>Blank Library</div>
            <p style={{ fontSize: 11, color: 'var(--mu)', margin: '0 0 10px', lineHeight: 1.4 }}>
              No crates in your library yet.
            </p>
          </div>
        ) : (
          <>
            {/* 1. System items strip (Recently Played, …) — always on top, Discord-style */}
            {systemNavNodes.length > 0 && (
              <div className="drawer-system-section" role="group" aria-label="System">
                {systemNavNodes.map(n => renderTreeNode(n, 0))}
              </div>
            )}

            {systemNavNodes.length > 0 && (displayedNavNodes.length > systemNavNodes.length || categorySections.length > 0) && (
              <div className="drawer-section-divider" />
            )}

            {!isSectionByCategory ? (
              displayedNavNodes.filter(n => !isSystemNode(n.id)).map(n => renderTreeNode(n, 0))
            ) : (
              <>
                {/* 2. User-pinned folders */}
                {pinnedNavNodes.length > 0 && (
                  <div className="drawer-pinned-section">
                    {pinnedNavNodes.map(n => renderTreeNode(n, 0))}
                  </div>
                )}

                {pinnedNavNodes.length > 0 && (uncategorizedNavNodes.length > 0 || categorySections.length > 0) && (
                  <div className="drawer-section-divider" />
                )}

                {/* 3. Uncategorized folders (no header). Dropping a folder here clears its category. */}
                <div
                  className={`drawer-uncategorized-section ${isDragOverUncategorized ? 'is-drag-over' : ''} ${categorySections.length > 0 && uncategorizedNavNodes.length === 0 ? 'is-empty' : ''}`}
                  onDragOver={e => {
                    if (!e.dataTransfer.types.includes('text/fmsort-nodes') || categorySections.length === 0) return;
                    e.preventDefault();
                    setIsDragOverUncategorized(true);
                  }}
                  onDragLeave={e => {
                    const related = e.relatedTarget as Node | null;
                    if (related && (e.currentTarget as HTMLElement).contains(related)) return;
                    setIsDragOverUncategorized(false);
                  }}
                  onDrop={e => {
                    if (!e.dataTransfer.types.includes('text/fmsort-nodes') || categorySections.length === 0) return;
                    e.preventDefault();
                    setIsDragOverUncategorized(false);
                    handleDropOnCategory(e, null);
                  }}
                >
                  {uncategorizedNavNodes.map(n => renderTreeNode(n, 0))}
                </div>

                {/* 4. Folders sectioned by user-created categories */}
                {categorySections.map(sec => (
                  <div key={sec.category} className="drawer-category-section">
                    <div
                      className={`drawer-category-header ${dragOverCategory === sec.category ? 'is-drag-over' : ''}`}
                      onClick={() => {
                        if (renamingCategory === sec.category) return;
                        setCollapsedCategories(prev => {
                          const next = { ...prev, [sec.category]: !prev[sec.category] };
                          try { localStorage.setItem('fmsort_collapsed_categories', JSON.stringify(next)); } catch {}
                          return next;
                        });
                      }}
                      onDoubleClick={e => {
                        e.stopPropagation();
                        setRenamingCategory(sec.category);
                        setCategoryRenameDraft(sec.category);
                      }}
                      onDragOver={e => {
                        if (!e.dataTransfer.types.includes('text/fmsort-nodes')) return;
                        e.preventDefault();
                        e.stopPropagation();
                        e.dataTransfer.dropEffect = 'move';
                        setDragOverCategory(sec.category);
                      }}
                      onDragLeave={e => {
                        const related = e.relatedTarget as Node | null;
                        if (related && (e.currentTarget as HTMLElement).contains(related)) return;
                        setDragOverCategory(null);
                      }}
                      onDrop={e => {
                        if (!e.dataTransfer.types.includes('text/fmsort-nodes')) return;
                        e.preventDefault();
                        e.stopPropagation();
                        setDragOverCategory(null);
                        handleDropOnCategory(e, sec.category);
                      }}
                      title={`${sec.category} (${sec.nodes.length}) · Drag folders here · Double-click to rename`}
                    >
                      <div className="drawer-category-title-wrap">
                        <span className={`drawer-category-chevron ${collapsedCategories[sec.category] ? 'collapsed' : ''}`}>
                          ▾
                        </span>
                        {renamingCategory === sec.category ? (
                          <input
                            className="drawer-category-rename-input"
                            autoFocus
                            value={categoryRenameDraft}
                            onClick={e => e.stopPropagation()}
                            onMouseDown={e => e.stopPropagation()}
                            onChange={e => setCategoryRenameDraft(e.target.value)}
                            onFocus={e => e.currentTarget.select()}
                            onKeyDown={e => {
                              e.stopPropagation();
                              if (e.key === 'Enter') handleRenameCategory(sec.category, categoryRenameDraft);
                              else if (e.key === 'Escape') setRenamingCategory(null);
                            }}
                            onBlur={() => handleRenameCategory(sec.category, categoryRenameDraft)}
                            aria-label={`Rename category ${sec.category}`}
                          />
                        ) : (
                          <span className="drawer-category-title">{sec.category}</span>
                        )}
                        <span className="drawer-category-count">{sec.nodes.length}</span>
                      </div>
                      <div className="drawer-category-actions" onClick={e => e.stopPropagation()}>
                        <button
                          type="button"
                          className="drawer-category-add-btn"
                          title={`Rename "${sec.category}"`}
                          aria-label={`Rename category ${sec.category}`}
                          onClick={() => {
                            setRenamingCategory(sec.category);
                            setCategoryRenameDraft(sec.category);
                          }}
                        >
                          <Edit3 size={10} />
                        </button>
                        <button
                          type="button"
                          className="drawer-category-add-btn is-danger"
                          title={`Delete "${sec.category}" (folders are kept)`}
                          aria-label={`Delete category ${sec.category}`}
                          onClick={() => handleDeleteCategory(sec.category)}
                        >
                          <Trash2 size={10} />
                        </button>
                        <button
                          type="button"
                          className="drawer-category-add-btn"
                          title={`Create new crate in "${sec.category}"`}
                          aria-label={`New crate in ${sec.category}`}
                          onClick={() => {
                            setNewContainerInitialCategory(sec.category);
                            setNewContainerOpen(true);
                          }}
                        >
                          <Plus size={11} />
                        </button>
                      </div>
                    </div>

                    {!collapsedCategories[sec.category] && (
                      <div className="drawer-category-children">
                        {sec.nodes.length === 0 ? (
                          <div className="drawer-category-empty-hint">
                            No folders yet. Drag folders here.
                          </div>
                        ) : (
                          sec.nodes.map(n => renderTreeNode(n, 0))
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );

  return (
    <>
      <div className="app-shell">
        {/* Real Docked Library Sidebar (Left Dock) */}
        {treeDropdownOpen && libDockSide === 'left' && (
          <aside
            className={`docked-library-sidebar dock-left studio-glass-panel ${isInteracting ? 'is-interacting' : ''}`}
            ref={dropdownContainerRef}
            style={{ width: `${menuWidth}px` }}
          >
            {renderLibraryDrawerPanel(true)}
            <div
              className={`sidebar-dock-resize-handle handle-right ${isResizingDrawerRef.current ? 'is-resizing' : ''}`}
              onMouseDown={e => handleSidebarResizeStart(e, 'left')}
              title="Drag horizontally to resize sidebar"
            />
          </aside>
        )}

        {/* Main Viewport: Scrollable Content + Docked Integrated Footer */}
        <div className="main-viewport">
          {/* Top-Right Sticky Stack: Filter & Add Music Actions + Media Drawer Below */}
          {(() => {
            const addMusicWidth = addMusicRef.current?.getBoundingClientRect().width || 122;
            const targetFilterWidth = isMcActive && mcWidth > 0 ? Math.max(180, Math.round(mcWidth - addMusicWidth - 8)) : null;
            return (
              <div
                className={`top-right-sticky-stack ${isScrolled ? 'is-sticky-scrolled' : ''} ${isMcActive ? 'has-mc-active' : ''}`}
                style={{
                  '--mc-drawer-width': mcWidth ? `${mcWidth}px` : '560px',
                  '--mc-filter-width': targetFilterWidth ? `${targetFilterWidth}px` : '430px',
                } as React.CSSProperties}
              >
                {/* 1. Filter & Add Music Action Row (Anchored Top-Right) */}
                <div className="top-right-actions-row">
                  {/* Filter Box */}
                  <div
                    className="header-filter-box"
                    style={targetFilterWidth ? { width: `${targetFilterWidth}px` } : undefined}
                  >
                    <Search size={13} className="header-filter-icon" />
                    <input
                      ref={filterInputRef}
                      type="search"
                      className="header-filter-input"
                      placeholder="Filter page... (⌘F)"
                      value={filterText}
                      onChange={e => setFilterText(e.target.value)}
                    />
                    {filterText && (
                      <button
                        type="button"
                        className="header-filter-clear-btn"
                        onClick={() => setFilterText('')}
                        title="Clear filter"
                      >
                        ✕
                      </button>
                    )}
                  </div>

                  {/* Add Music Button with [A] keybind (only for editable library crates) */}
                  {!activeNode?.id.startsWith('discover:') && activeNode?.id !== SYSTEM_RECENTLY_PLAYED_ID && (
                    <div className="header-add-music-container" ref={addMusicRef}>
                      <button
                        type="button"
                        className={`header-add-music-btn ${addMusicMenuOpen ? 'active' : ''}`}
                        onClick={() => setAddMusicMenuOpen(!addMusicMenuOpen)}
                        title="Add Music (A)"
                      >
                        <Plus size={13} strokeWidth={2.4} />
                        <span>Add Music</span>
                        <kbd className="header-kbd">A</kbd>
                        <ChevronDown size={11} className={`header-add-music-arrow ${addMusicMenuOpen ? 'open' : ''}`} />
                      </button>

                      {addMusicMenuOpen && (
                        <div className="add-music-dropdown header-popover" style={{ right: 0, left: 'auto', top: 'calc(100% + 6px)', bottom: 'auto', minWidth: 260 }}>
                          <button
                            type="button"
                            className="add-music-option"
                            onClick={() => {
                              setAddMusicMenuOpen(false);
                              const targetId = selectedNode
                                ? selectedNode.id
                                : firstSelectedTrack
                                  ? (firstSelectedTrack.parent_id || 'uncategorized')
                                  : (activeNode?.id || 'uncategorized');
                              setSearchInitialQuery('');
                              setSearchInitialTargetNodeId(targetId);
                              setImportModalOpen(true);
                            }}
                          >
                            <div style={{ padding: 6, borderRadius: 6, background: '#1e3a5f', color: '#60a5fa', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Sparkles size={16} />
                            </div>
                            <div style={{ flex: 1 }}>
                              <div className="add-music-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <span>Search &amp; Import Releases</span>
                                <kbd className="header-kbd">A</kbd>
                              </div>
                              <div className="add-music-desc">Search artists &amp; albums from Discogs 17.5M+ and Deezer</div>
                            </div>
                          </button>

                          <button
                            type="button"
                            className="add-music-option"
                            onClick={() => {
                              setAddMusicMenuOpen(false);
                              setNewTrackOpen(true);
                            }}
                          >
                            <div style={{ padding: 6, borderRadius: 6, background: '#143825', color: '#34d399', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                              <Plus size={16} />
                            </div>
                            <div>
                              <div className="add-music-title" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                <span>Add Track Manually</span>
                                <kbd className="header-kbd">T</kbd>
                              </div>
                              <div className="add-music-desc">Enter custom track metadata, duration &amp; catalog tags</div>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Settings Button in Header (matching header buttons design) */}
                  <button
                    type="button"
                    className="header-settings-btn"
                    onClick={() => setSettingsOpen(true)}
                    title="Settings & Preferences (⌘,)"
                    aria-label="Settings"
                  >
                    <Settings size={14} strokeWidth={2.2} />
                  </button>
                </div>

                {/* 2. Media Control Drawer Slot (Resting below buttons, expands downwards smoothly) */}
                {!appSettings.disableMusicPreviews && !appSettings.hideAlwaysOnUI && (
                  <FloatingMediaDrawer
                    deezerSession={deezerSession}
                    onJumpToAlbum={handleJumpToAlbum}
                    onNavigateToArtist={handleNavigateToArtist}
                    onActiveChange={(active, width) => {
                      setIsMcActive(active);
                      if (width > 0) setMcWidth(width);
                    }}
                  />
                )}
              </div>
            );
          })()}

          <main
            className={`main-content-scroll ${dropTargetNodeId === 'empty-space' ? 'is-empty-drop-target' : ''}`}
            onScroll={e => setIsScrolled(e.currentTarget.scrollTop > 15)}
            onDragOver={handleEmptySpaceDragOver}
            onDragLeave={handleEmptySpaceDragLeave}
            onDrop={handleEmptySpaceDrop}
          >
        {activeNode ? (
          /* =========================================================================
             Container Detail View (Drilled Down View)
             ========================================================================= */
          <div
            className="container-detail-view"
            onContextMenu={handleTableContextMenu}
            onDragOver={handleEmptySpaceDragOver}
            onDragLeave={handleEmptySpaceDragLeave}
            onDrop={handleEmptySpaceDrop}
            onClick={() => {
              setSelectedNodeId(null);
              setSelectedTrackIds(new Set());
            }}
          >
            {/* Active Container Hero Banner with Discogs / Ambient Background Artwork */}
            {(() => {
              const isActiveAlbum = activeNode.type === 'Album';
              const activeArtist = activeNode.tracks?.[0]?.a || (activePath.length > 1 && activePath[activePath.length - 2]?.type === 'Artist' ? activePath[activePath.length - 2].name : '');
              const isActiveAlbumCompleted = isActiveAlbum ? isAlbumCompleted(activeArtist, activeNode.name, completedAlbumKeys) : false;
              const completionActiveForActive = isNodeCompletionEnabled(activeNode.id);
              const isActiveAlbumIncomplete = completionActiveForActive && isActiveAlbum && !isActiveAlbumCompleted;

              return (activeNode.type === 'Album' || activeNode.type === 'Artist' || activeNode.type === 'Playlist' || activeNode.type === 'Folder') && (
                <div className={`active-hero-banner ${isActiveAlbumIncomplete ? 'album-page-incomplete' : ''}`}>
                  {heroBackdrop && activeNode.type !== 'Folder' && !isActiveAlbumIncomplete ? (
                    <div className="hero-backdrop" aria-hidden="true">
                      <div
                        className="hero-backdrop-glow"
                        style={{ backgroundImage: `url(${heroBackdrop})` }}
                      />
                      <div
                        className="hero-backdrop-artwork"
                        style={{ backgroundImage: `url(${heroBackdrop})` }}
                      />
                      <div className="hero-backdrop-scrim" />
                    </div>
                  ) : (
                    <div className="hero-backdrop" aria-hidden="true">
                      <div
                        className="hero-backdrop-glow"
                        style={{
                          background: isActiveAlbumIncomplete
                            ? 'radial-gradient(ellipse 90% 90% at 20% 30%, rgba(255, 255, 255, 0.03) 0%, transparent 70%)'
                            : `radial-gradient(ellipse 90% 90% at 20% 30%, ${getFunkyPalette(activeNode.name)[1]}2e 0%, transparent 70%), radial-gradient(ellipse 70% 70% at 80% 60%, ${getFunkyPalette(activeNode.name)[2]}24 0%, transparent 65%)`,
                          filter: 'blur(36px)',
                        }}
                      />
                      <div className="hero-backdrop-scrim" />
                    </div>
                  )}

                  {/* 1. TOP NAV BAR: Navigation button (../) and breadcrumb section ABOVE the header icon/type title */}
                  <div className="hero-top-nav-bar">
                    <div className="hero-nav-left">
                      {/* Breadcrumb path */}
                      <nav className="unified-crumbs" aria-label="Breadcrumb">
                        {activeNode.id.startsWith('discover:') ? (
                          <span
                            className="crumb-link root-crumb"
                            onClick={() => setCommandPaletteOpen(true)}
                            title="Open Discover Search (⌘K)"
                            style={{ color: '#818cf8', display: 'inline-flex', alignItems: 'center' }}
                          >
                            <Compass size={13} style={{ marginRight: 4 }} />
                            <span>Discover</span>
                          </span>
                        ) : (
                          <span
                            className="crumb-link root-crumb"
                            onClick={() => setTreeDropdownOpen(!treeDropdownOpen)}
                            title="Toggle Library Navigation Drawer"
                          >
                            <Library size={13} style={{ marginRight: 4 }} />
                            <span>Library</span>
                          </span>
                        )}

                        {activePath.map((item, idx) => {
                          const isLast = idx === activePath.length - 1;
                          return (
                            <React.Fragment key={item.id}>
                              <span className="crumb-sep">/</span>
                              {isLast ? (
                                <b className="crumb-current">{item.name}</b>
                              ) : (
                                <span
                                  className="crumb-link"
                                  onClick={e => {
                                    if (e.metaKey || e.ctrlKey) {
                                      e.preventDefault();
                                      openInNewWorkspace(item);
                                      return;
                                    }
                                    selectNode(item);
                                  }}
                                  onAuxClick={e => {
                                    if (e.button === 1) {
                                      e.preventDefault();
                                      openInNewWorkspace(item);
                                    }
                                  }}
                                >
                                  {item.name}
                                </span>
                              )}
                            </React.Fragment>
                          );
                        })}
                      </nav>
                    </div>

                    {/* Spacer for sticky top-right action stack so breadcrumbs do not collide */}
                    <div
                      className={`hero-top-actions-spacer ${isMcActive ? 'is-expanded' : ''}`}
                      style={isMcActive && mcWidth ? { minWidth: `min(${mcWidth}px, 48%)` } : undefined}
                    />
                  </div>

                  {/* 2. MAIN HERO CONTENT: Left side is Title & Meta; Right side is Actions across from title */}
                  <div className="active-hero-content">
                    <div className="hero-main-left">
                      <CoverArt
                        id={activeNode.id}
                        src={activeNode.type === 'Folder' || activeNode.type === 'Playlist' ? (activeNode.cover_url || null) : (activeNode.cover_url || activeNode.tracks?.[0]?.cover_url || (activeNode.type === 'Artist' ? artistProfile?.picture : null) || heroBackdrop)}
                        alt={activeNode.name}
                        size={92}
                        type={activeNode.type === 'Artist' ? 'artist' : activeNode.type === 'Playlist' ? 'playlist' : activeNode.type === 'Folder' ? 'folder' : 'album'}
                        seed={activeNode.name}
                        rounded={activeNode.type === 'Artist' ? 'full' : 8}
                      />
                      <div className="active-hero-meta">
                        <div className="active-hero-badge-row">
                          <span className="active-hero-badge">{activeNode.type.toUpperCase()}</span>
                          {activeNode.id.startsWith('discover:') && activeNode.type !== 'Artist' && (
                            <span
                              className="active-hero-badge"
                              style={{
                                background: 'rgba(99, 102, 241, 0.2)',
                                color: '#a5b4fc',
                                border: '1px solid rgba(99, 102, 241, 0.35)',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                              }}
                            >
                              <Compass size={11} />
                              <span>DISCOVER</span>
                            </span>
                          )}
                          {activeNode.id.startsWith('discover:') && (
                            <button
                              type="button"
                              className="save-discover-btn"
                              onClick={handleSaveDiscoverToLibrary}
                              disabled={savingDiscover}
                              style={{
                                background: '#4f46e5',
                                color: '#fff',
                                border: 'none',
                                borderRadius: 5,
                                padding: '2px 9px',
                                fontSize: 11,
                                fontWeight: 600,
                                cursor: savingDiscover ? 'wait' : 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: 4,
                                marginLeft: 4,
                              }}
                              title="Import and save this release to your local library"
                            >
                              <Plus size={11} strokeWidth={2.5} />
                              <span>{savingDiscover ? 'Saving...' : 'Save to Library'}</span>
                            </button>
                          )}
                          {completionActiveForActive && isActiveAlbum && isActiveAlbumCompleted && (
                            <button
                              type="button"
                              className="active-hero-status-btn completed"
                              onClick={() => handleToggleAlbumCompleted(activeArtist, activeNode.name, false)}
                              title="Mark album as incomplete"
                            >
                              <Check size={11} strokeWidth={3} />
                              <span>COMPLETED</span>
                            </button>
                          )}
                          {activeNode.type === 'Album' && activeNode.tracks?.[0]?.f && (
                            <span className="active-hero-tag">{activeNode.tracks[0].f}</span>
                          )}
                        </div>
                        <h2 className="active-hero-title">{activeNode.name}</h2>
                        <div className="active-hero-sub">
                          {activeNode.type === 'Album' && activeNode.tracks?.[0]?.a && (
                            <span style={{ color: '#fafafa', fontWeight: 500 }}>{activeNode.tracks[0].a} · </span>
                          )}
                          {activeNode.type === 'Album' && activeNode.tracks?.[0]?.y ? (
                            <span>{activeNode.tracks[0].y} · </span>
                          ) : null}
                          {activeNode.type === 'Artist' ? (
                            activeFlatTracks.length > 0 ? (
                              <>
                                <span>{activeFlatTracks.length} {activeFlatTracks.length === 1 ? 'track' : 'tracks'}</span>
                                <span> · {fmtTotalRuntime(activeFlatTracks)}</span>
                              </>
                            ) : activeNode.children && activeNode.children.length > 0 ? (
                              <span>{activeNode.children.length} {activeNode.children.length === 1 ? 'release' : 'releases'}</span>
                            ) : null
                          ) : (
                            <>
                              <span>{activeFlatTracks.length} {activeFlatTracks.length === 1 ? 'track' : 'tracks'}</span>
                              {activeFlatTracks.length > 0 && <span> · {fmtTotalRuntime(activeFlatTracks)}</span>}
                            </>
                          )}
                          {activeNode.type !== 'Artist' && activeFlatTracks.some(t => !t.isrc || t.isrc === '—') && (
                            <>
                              <span> · </span>
                              <button
                                type="button"
                                onClick={handleEnrichActiveTracksIsrc}
                                disabled={enrichingIsrc}
                                title="Search digital music catalog to find verified ISRC codes for these tracks"
                                style={{
                                  background: 'rgba(255, 255, 255, 0.08)',
                                  border: '1px solid rgba(255, 255, 255, 0.15)',
                                  borderRadius: 4,
                                  padding: '1px 8px',
                                  color: '#e4e4e7',
                                  fontSize: 11,
                                  cursor: enrichingIsrc ? 'wait' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                <Sparkles size={11} />
                                <span>{enrichingIsrc ? 'Resolving ISRCs...' : 'Resolve ISRCs'}</span>
                              </button>
                            </>
                          )}
                          {/* Sync Tracklist & Deduplicate for Library Albums */}
                          {activeNode.type === 'Album' && !activeNode.id.startsWith('discover:') && (
                            <>
                              <span> · </span>
                              <button
                                type="button"
                                onClick={() => handleSyncAlbumTracklist()}
                                disabled={syncingTracklist}
                                title="Fetch official complete tracklist from Deezer, sync track numbers 1..N, fill missing tracks, and verify metadata"
                                style={{
                                  background: 'rgba(255, 255, 255, 0.08)',
                                  border: '1px solid rgba(255, 255, 255, 0.15)',
                                  borderRadius: 4,
                                  padding: '1px 8px',
                                  color: '#e4e4e7',
                                  fontSize: 11,
                                  cursor: syncingTracklist ? 'wait' : 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 4,
                                }}
                              >
                                {syncingTracklist ? <Loader2 size={11} className="animate-spin" /> : <RotateCcw size={11} />}
                                <span>{syncingTracklist ? 'Syncing...' : 'Sync Tracklist'}</span>
                              </button>

                              {activeAlbumHasDuplicates && (
                                <>
                                  <span> · </span>
                                  <button
                                    type="button"
                                    onClick={() => handleDeduplicateAlbum()}
                                    disabled={deduplicatingAlbumState}
                                    title="Remove duplicate tracks and clean up track sequence"
                                    style={{
                                      background: 'rgba(245, 158, 11, 0.15)',
                                      border: '1px solid rgba(245, 158, 11, 0.3)',
                                      borderRadius: 4,
                                      padding: '1px 8px',
                                      color: '#fbbf24',
                                      fontSize: 11,
                                      cursor: deduplicatingAlbumState ? 'wait' : 'pointer',
                                      display: 'inline-flex',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                  >
                                    {deduplicatingAlbumState ? <Loader2 size={11} className="animate-spin" /> : <Layers size={11} />}
                                    <span>{deduplicatingAlbumState ? 'Deduplicating...' : 'Deduplicate'}</span>
                                  </button>
                                </>
                              )}
                            </>
                          )}
                          {activeNode.type === 'Artist' && (
                            <>
                              <span> · </span>
                              <button
                                type="button"
                                className={`artist-info-toggle-pill ${artistInfoExpanded ? 'active' : ''}`}
                                onClick={handleToggleArtistInfo}
                                title="Show artist bio, Deezer stats, and social links"
                              >
                                <Info size={11} />
                                <span>Artist Info</span>
                                {artistInfoExpanded ? <ChevronUp size={11} /> : <ChevronDown size={11} />}
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Optional Artist Profile Header when expanded */}
                  {activeNode.type === 'Artist' && artistInfoExpanded && (
                    <ArtistProfileHeader
                      profile={artistProfile}
                      loading={loadingProfile}
                      artistName={activeNode.name}
                    />
                  )}
                </div>
              ); })()}

            {/* Table */}
            <div
              className={`tw ${dropTargetNodeId === 'empty-space' ? 'is-empty-drop-target' : ''}`}
              onDragOver={handleEmptySpaceDragOver}
              onDragLeave={handleEmptySpaceDragLeave}
              onDrop={handleEmptySpaceDrop}
            >
                <table>
                  <colgroup>
                    {COLUMNS.filter(c => visibleColumns[c.key]).map(col => {
                      let colWidth: string | undefined;
                      if (col.key === 'track_no') colWidth = '38px';
                      else if (col.key === 'title') colWidth = '32%';
                      else if (col.key === 'artist') colWidth = '22%';
                      else if (col.key === 'album') colWidth = '22%';
                      else if (col.key === 'year') colWidth = '52px';
                      else if (col.key === 'format') colWidth = '62px';
                      else if (col.key === 'cat') colWidth = '86px';
                      else if (col.key === 'bc') colWidth = '86px';
                      else if (col.key === 'mbid') colWidth = '76px';
                      else if (col.key === 'isrc') colWidth = '92px';
                      else if (col.key === 'len') colWidth = '54px';
                      else if (col.key === 'bpm') colWidth = '48px';
                      else if (col.key === 'key') colWidth = '46px';
                      return <col key={col.key} style={colWidth ? { width: colWidth } : undefined} />;
                    })}
                    <col style={{ width: '36px' }} />
                  </colgroup>
                  <thead>
                    <tr>
                      {COLUMNS.filter(c => visibleColumns[c.key]).map(col => {
                        const isSorted = sortConfig && sortConfig.key === col.key;
                        return (
                          <th
                            key={col.key}
                            onClick={() => handleSort(col.key)}
                            style={col.key === 'track_no' ? { textAlign: 'right', paddingRight: 10, width: 38 } : undefined}
                          >
                            {col.label}
                            {isSorted && (sortConfig.direction === 'asc' ? ' ↑' : ' ↓')}
                          </th>
                        );
                      })}
                      <th
                        style={{ width: 36, textAlign: 'center', position: 'relative', cursor: 'default' }}
                        ref={columnMenuRef}
                      >
                        <button
                          type="button"
                          className="btn-icon"
                          style={{ width: 22, height: 22, border: 'none', color: columnMenuOpen ? 'var(--fg)' : 'var(--mu)', margin: '0 auto' }}
                          title="Customize Columns"
                          onClick={(e) => {
                            e.stopPropagation();
                            setColumnMenuOpen(!columnMenuOpen);
                          }}
                        >
                          <SlidersHorizontal size={12} />
                        </button>

                        {columnMenuOpen && (
                          <div className="menu on" style={{ right: 0, top: '100%', minWidth: 160 }}>
                            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--mu)', padding: '2px 4px 6px', borderBottom: '1px solid var(--bd)', marginBottom: 4 }}>
                              Toggle Columns
                            </div>
                            {COLUMNS.filter(c => c.key !== 'title').map(col => (
                              <label key={col.key}>
                                <input
                                  type="checkbox"
                                  checked={visibleColumns[col.key]}
                                  onChange={e =>
                                    setVisibleColumns(prev => ({
                                      ...prev,
                                      [col.key]: e.target.checked,
                                    }))
                                  }
                                />
                                <span>{col.label} {col.isOptional ? '(optional)' : ''}</span>
                              </label>
                            ))}
                          </div>
                        )}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => {
                      const rows = renderSections(activeNode, 0);
                      if (rows.length === 0) {
                        if (filterText.trim()) {
                          const query = filterText.trim().toLowerCase();
                          const matchesInLibrary = allLibraryTracks.filter(t => trackMatches(t, query)).length;
                          return (
                            <tr>
                              <td
                                colSpan={COLUMNS.filter(c => visibleColumns[c.key]).length + 1}
                                style={{ padding: '60px 20px', color: 'var(--mu)', textAlign: 'center' }}
                              >
                                <div style={{ maxWidth: 420, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                  <Search size={32} style={{ color: '#71717a', marginBottom: 12 }} />
                                  <div style={{ fontWeight: 600, fontSize: 14, color: '#f4f4f5', marginBottom: 4 }}>
                                    No results for &ldquo;{filterText}&rdquo; in {activeNode.name}
                                  </div>
                                  <p style={{ fontSize: 12, margin: '0 0 16px', lineHeight: 1.4, color: '#a1a1aa' }}>
                                    {matchesInLibrary > 0
                                      ? `Found ${matchesInLibrary} matching track(s) in other crates in your library.`
                                      : 'No tracks or folders match your query.'}
                                  </p>
                                  <div style={{ display: 'flex', gap: 8 }}>
                                    <button
                                      type="button"
                                      className="p"
                                      onClick={() => setFilterText('')}
                                    >
                                      <span>Clear Filter</span>
                                    </button>
                                    {matchesInLibrary > 0 && tree.length > 0 && activeNode.id !== tree[0].id && (
                                      <button
                                        type="button"
                                        className="btn-ghost"
                                        onClick={() => selectNode(tree[0])}
                                      >
                                        <span>Search in Library Root</span>
                                      </button>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        if (activeNode.id === SYSTEM_RECENTLY_PLAYED_ID) {
                          return (
                            <tr>
                              <td
                                colSpan={COLUMNS.filter(c => visibleColumns[c.key]).length + 1}
                                style={{ padding: '60px 20px', color: 'var(--mu)', textAlign: 'center' }}
                              >
                                <div style={{ maxWidth: 420, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                  <Radio size={36} style={{ color: '#38bdf8', marginBottom: 12 }} />
                                  <div style={{ fontWeight: 600, fontSize: 15, color: '#f4f4f5', marginBottom: 6 }}>
                                    No Recently Played Tracks
                                  </div>
                                  <p style={{ fontSize: 13, margin: '0 0 16px', lineHeight: 1.4, color: '#a1a1aa' }}>
                                    Sync your Deezer listening history to populate this smart crate with all your recently played tracks.
                                  </p>
                                  <button
                                    type="button"
                                    className="p"
                                    onClick={handleSyncDeezerRecentlyPlayed}
                                    disabled={isSyncingHistory}
                                    style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                                  >
                                    {isSyncingHistory ? <Loader2 size={13} className="spin" /> : <RotateCcw size={13} />}
                                    <span>{isSyncingHistory ? 'Syncing History...' : 'Sync Deezer History Now'}</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        if (activeNode.type === 'Folder') {
                          return (
                            <tr>
                              <td
                                colSpan={COLUMNS.filter(c => visibleColumns[c.key]).length + 1}
                                style={{ padding: '60px 20px', color: 'var(--mu)', textAlign: 'center' }}
                              >
                                <div style={{ maxWidth: 400, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                  <Folder size={36} style={{ color: '#52525b', marginBottom: 12 }} />
                                  <div style={{ fontWeight: 600, fontSize: 14, color: '#f4f4f5', marginBottom: 4 }}>
                                    {activeNode.name} is empty
                                  </div>
                                  <p style={{ fontSize: 12, margin: '0 0 16px', lineHeight: 1.4 }}>
                                    Drag and drop crates or tracks here, or create a new sub-crate.
                                  </p>
                                  <button
                                    type="button"
                                    className="p"
                                    onClick={() => setNewContainerOpen(true)}
                                  >
                                    <FolderPlus size={13} />
                                    <span>New Sub-Crate</span>
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        if (activeNode.type === 'Artist') {
                          return (
                            <tr>
                              <td
                                colSpan={COLUMNS.filter(c => visibleColumns[c.key]).length + 1}
                                style={{ padding: '60px 20px', color: 'var(--mu)', textAlign: 'center' }}
                              >
                                <div style={{ maxWidth: 400, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                  <Disc size={36} style={{ color: '#52525b', marginBottom: 12 }} />
                                  <div style={{ fontWeight: 600, fontSize: 14, color: '#f4f4f5', marginBottom: 16 }}>
                                    {activeNode.name} has no content yet
                                  </div>
                                  <div style={{ display: 'flex', gap: 8 }}>
                                    {activeNode.id.startsWith('discover:') ? (
                                      <button
                                        type="button"
                                        className="p"
                                        onClick={handleSaveDiscoverToLibrary}
                                        disabled={savingDiscover}
                                      >
                                        <Plus size={13} />
                                        <span>Save Artist to Library</span>
                                      </button>
                                    ) : (
                                      <>
                                        <button
                                          type="button"
                                          className="p"
                                          onClick={() => setImportModalOpen(true)}
                                        >
                                          <Search size={13} />
                                          <span>Search Catalog</span>
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setNewTrackOpen(true)}
                                        >
                                          <Plus size={13} />
                                          <span>Add Track</span>
                                        </button>
                                      </>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          );
                        }

                        return (
                          <tr>
                            <td
                              colSpan={COLUMNS.filter(c => visibleColumns[c.key]).length + 1}
                              style={{ padding: '60px 20px', color: 'var(--mu)', textAlign: 'center' }}
                            >
                              <div style={{ maxWidth: 400, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
                                <Disc size={36} style={{ color: '#52525b', marginBottom: 12 }} />
                                <div style={{ fontWeight: 600, fontSize: 14, color: '#f4f4f5', marginBottom: 4 }}>
                                  [{activeNode.type}] {activeNode.name} is empty
                                </div>
                                <p style={{ fontSize: 12, margin: '0 0 16px', lineHeight: 1.4 }}>
                                  Populate this container by searching Discogs &amp; Deezer or adding manual tracks.
                                </p>
                                <div style={{ display: 'flex', gap: 8 }}>
                                  <button className="p" onClick={() => setImportModalOpen(true)}>
                                    <Sparkles size={13} />
                                    <span>Import Releases</span>
                                  </button>
                                  <button onClick={() => setNewTrackOpen(true)}>
                                    <Plus size={13} />
                                    <span>Add Track</span>
                                  </button>
                                </div>
                              </div>
                            </td>
                          </tr>
                        );
                      }
                      return rows;
                    })()}
                  </tbody>
                </table>
              </div>
          </div>
        ) : (
          <div className="empty-library-hero" style={{ margin: 'auto', padding: '60px 20px', textAlign: 'center' }}>
            <Disc size={36} style={{ color: '#60a5fa', marginBottom: 16 }} />
            <h2 style={{ fontSize: 18, color: '#fafafa', marginBottom: 6 }}>No crates in library</h2>
            <p style={{ color: 'var(--mu)', fontSize: 13, marginBottom: 16 }}>Import music to get started.</p>
            <button
              type="button"
              className="header-add-music-btn"
              style={{ margin: '0 auto', display: 'inline-flex' }}
              onClick={() => {
                setSearchInitialQuery('');
                setSearchInitialTargetNodeId('uncategorized');
                setImportModalOpen(true);
              }}
            >
              <Plus size={13} strokeWidth={2.4} />
              <span>Add Music</span>
              <kbd className="header-kbd">A</kbd>
            </button>
          </div>
        )}
          </main>
        </div>

        {/* Real Docked Library Sidebar (Right Dock) */}
        {treeDropdownOpen && libDockSide === 'right' && (
          <aside
            className={`docked-library-sidebar dock-right studio-glass-panel ${isInteracting ? 'is-interacting' : ''}`}
            ref={dropdownContainerRef}
            style={{ width: `${menuWidth}px` }}
          >
            {renderLibraryDrawerPanel(true)}
            <div
              className={`sidebar-dock-resize-handle handle-left ${isResizingDrawerRef.current ? 'is-resizing' : ''}`}
              onMouseDown={e => handleSidebarResizeStart(e, 'right')}
              title="Drag horizontally to resize sidebar"
            />
          </aside>
        )}

        {/* Music Search Slide-in Sidebar (Right Side) */}
        {importModalOpen && (
          <ErrorBoundary
            componentName="Music Search Sidebar"
            onReset={() => setImportModalOpen(false)}
          >
            <HybridSearchModal
              isOpen={importModalOpen}
              onClose={() => {
                setImportModalOpen(false);
                setSearchInitialQuery('');
                setSearchInitialTargetNodeId('');
                try {
                  const url = new URL(window.location.href);
                  if (url.searchParams.has('sear')) {
                    url.searchParams.delete('sear');
                    window.history.replaceState(window.history.state, '', url.pathname + (url.search || '') + url.hash);
                  }
                } catch {}
              }}
              currentNode={selectedNode || activeNode}
              allTreeNodes={tree}
              initialQuery={searchInitialQuery}
              initialTargetNodeId={searchInitialTargetNodeId}
              onImportSuccess={newDestId => {
                loadTree(activeNodeId || newDestId);
              }}
              lockFloatingElements={appSettings.lockFloatingElements}
              disableMusicPreviews={appSettings.disableMusicPreviews}
            />
          </ErrorBoundary>
        )}
      </div>

      {/* Metadata Edit Drawer */}
      <TrackEditDrawer
        track={activeTrack}
        isOpen={activeTrack !== null}
        readOnly={
          activeTrack?.node_id === SYSTEM_RECENTLY_PLAYED_ID ||
          activeNode?.id === SYSTEM_RECENTLY_PLAYED_ID ||
          Boolean(activeTrack?.node_id?.startsWith('discover:')) ||
          (activeTrack?.id !== undefined && activeTrack.id < 0)
        }
        onClose={() => setActiveTrack(null)}
        onTrackUpdated={() => loadTree(activeNodeId)}
        onTrackDeleted={() => {
          setActiveTrack(null);
          loadTree(activeNodeId);
        }}
        isDlinked={isDlinked}
        isPlaying={playerState.isPlaying && playerState.currentTrack?.id === activeTrack?.id}
        onPlay={t => playerService.playTrack(t, undefined, deezerSession?.arl)}
        onShareTrack={handleOpenShareTrack}
      />

      {/* Streaming Platform Share Modal */}
      <ShareModal
        isOpen={shareModalOpen}
        target={shareTarget}
        onClose={() => setShareModalOpen(false)}
      />

      {/* Command Palette */}
      <CommandPaletteModal
        isOpen={commandPaletteOpen}
        onClose={() => setCommandPaletteOpen(false)}
        allTreeNodes={tree}
        onSelectNode={selectNode}
        onSelectDiscoverItem={handleSelectDiscoverItem}
        deezerSession={deezerSession}
        onLinkArl={handleLinkArl}
        onUnlinkDeezer={handleUnlinkDeezer}
      />


      <NewContainerModal
        isOpen={newContainerOpen}
        onClose={() => {
          setNewContainerOpen(false);
          setNewContainerInitialCategory(undefined);
        }}
        currentNode={activeNode}
        allTreeNodes={tree}
        availableCategories={allAvailableCategories}
        initialCategory={newContainerInitialCategory}
        onCreated={newNodeId => {
          loadTree(newNodeId);
          setNewContainerInitialCategory(undefined);
        }}
      />

      {/* New Track Modal */}
      <NewTrackModal
        isOpen={newTrackOpen}
        onClose={() => {
          setNewTrackOpen(false);
          setNewTrackTargetNode(null);
        }}
        currentNode={newTrackTargetNode || activeNode}
        onCreated={() => {
          const destName = (newTrackTargetNode || activeNode)?.name;
          setNewTrackTargetNode(null);
          loadTree(activeNodeId);
          if (destName) showToast(`Added track to "${destName}"`);
        }}
      />

      {/* Batch Move Tracks Modal */}
      <MoveTracksModal
        isOpen={moveTracksOpen}
        onClose={() => setMoveTracksOpen(false)}
        selectedTrackIds={Array.from(selectedTrackIds)}
        allTreeNodes={tree}
        onMoved={() => {
          setSelectedTrackIds(new Set());
          loadTree(activeNodeId);
        }}
      />

      {/* Edit Container Modal */}
      <NodeEditModal
        node={nodeToEdit || activeNode || null}
        isOpen={nodeEditOpen}
        onClose={() => {
          setNodeEditOpen(false);
          setNodeToEdit(null);
        }}
        allTreeNodes={tree}
        availableCategories={allAvailableCategories}
        onUpdated={newId => {
          setNodeToEdit(null);
          loadTree(newId);
        }}
      />

      {/* Backup / Restore Modal */}
      <BackupModal
        isOpen={backupOpen}
        onClose={() => setBackupOpen(false)}
        onLibraryRestored={() => loadTree()}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        onOpenExport={() => setBackupOpen(true)}
        isAppInstalled={isAppInstalled}
        onInstallApp={handleInstallApp}
        settings={appSettings}
        onUpdateSetting={handleUpdateAppSetting}
        deezerSession={deezerSession}
        onLinkArl={handleLinkArl}
        onUnlinkDeezer={handleUnlinkDeezer}
        onTriggerSyncRecentlyPlayed={handleSyncDeezerRecentlyPlayed}
      />

      {/* Custom Right-Click Context Menu */}
      <ContextMenu
        state={contextMenu}
        onClose={() => setContextMenu(prev => ({ ...prev, isOpen: false }))}
        isDlinked={isDlinked}
        onPlayDeezerTrack={track => playerService.playTrack(track, undefined, deezerSession?.arl)}
        statusEnabled={statusEnabled}
        isAlbumCompleted={(artist, album) => isAlbumCompleted(artist, album, completedAlbumKeys)}
        onToggleAlbumCompleted={handleToggleAlbumCompleted}
        onBatchToggleAlbumsCompleted={handleBatchToggleAlbumsCompleted}
        isFolderCompletionEnabled={isNodeCompletionEnabled}
        onToggleFolderCompletion={handleToggleFolderCompletion}
        onInspectTrack={track => setActiveTrack(track)}
        onResolveIsrc={handleResolveIsrcAction}
        onBatchResolveIsrc={handleBatchResolveIsrcAction}
        onMoveTracks={ids => {
          if (ids.length > 0) setSelectedTrackIds(new Set(ids));
          setMoveTracksOpen(true);
        }}
        onDeleteTrack={handleDeleteTrackAction}
        onBatchDeleteTracks={handleBatchDeleteTracksAction}
        onSelectNode={node => selectNode(node)}
        onOpenInNewWorkspace={openInNewWorkspace}
        onSaveDiscoverToLibrary={handleSaveDiscoverToLibrary}
        onImportArtistDiscography={handleImportArtistDiscographyAction}
        onAddMusicToNode={node => {
          setSelectedNodeId(node.id);
          setSearchInitialQuery('');
          setSearchInitialTargetNodeId(node.id);
          setImportModalOpen(true);
        }}
        onAddTrackToNode={node => {
          setNewTrackTargetNode(node);
          setNewTrackOpen(true);
        }}
        onNewContainerInside={node => {
          setActiveNodeId(node.id);
          setNewContainerOpen(true);
        }}
        onEditNode={node => {
          setNodeToEdit(node);
          setNodeEditOpen(true);
        }}
        onDeleteNode={handleDeleteNodeAction}
        onBatchDeleteNodes={handleBatchDeleteNodesAction}
        onSetNodeCategory={handleSetNodeCategory}
        onBatchSetNodeCategory={handleBatchSetNodeCategory}
        availableCategories={allAvailableCategories}
        onRefreshArtwork={handleRefreshArtworkAction}
        onBatchRefreshArtwork={handleBatchRefreshArtworkAction}
        onResolveNodeIsrcs={handleResolveNodeIsrcsAction}
        onBatchResolveNodeIsrcs={handleBatchResolveNodeIsrcsAction}
        onSyncAlbumTracklist={handleSyncAlbumTracklist}
        onDeduplicateAlbum={handleDeduplicateAlbum}
        onOpenImport={() => {
          const target = selectedNode ? selectedNode.id : 'uncategorized';
          setSearchInitialQuery('');
          setSearchInitialTargetNodeId(target);
          setImportModalOpen(true);
        }}
        onOpenNewTrack={() => setNewTrackOpen(true)}
        onOpenNewContainer={() => setNewContainerOpen(true)}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onRefreshLibrary={() => {
          loadTree(activeNodeId || undefined);
          showToast('Library refreshed');
        }}
        onOpenBackup={() => setBackupOpen(true)}
        onShowToast={showToast}
        clipboard={clipboard}
        onCopyItems={copySelectedItems}
        onPasteItems={pasteClipboard}
        onSyncDeezerRecentlyPlayed={handleSyncDeezerRecentlyPlayed}
        onShareItem={handleOpenShare}
        activeNodeId={activeNodeId}
        activeNode={activeNode}
      />

      {/* 1. Detached-but-Connected Floating Library Window (When libDockSide === 'floating') */}
      {treeDropdownOpen && libDockSide === 'floating' && (
        <div
          ref={dropdownContainerRef}
          className={`detached-library-window ${isInteracting ? 'is-interacting' : ''} ${isMenuPinned ? 'is-pinned' : ''}`}
          role="region"
          aria-label="Library Navigation Window"
          style={{
            width: `${menuWidth}px`,
            height: `${menuHeight}px`,
            ...(menuPosition
              ? {
                  position: 'fixed',
                  left: `${menuPosition.x}px`,
                  top: `${menuPosition.y}px`,
                  bottom: 'auto',
                  right: 'auto',
                  zIndex: 1100,
                }
              : (() => {
                  const hasSelection = selectedTrackIds.size > 0 || selectedNodeIds.size > 0;
                  const selectionAboveOffset = hasSelection && !controlDrawerOpenBelow ? 44 : 0;
                  const selectionBelowOffset = hasSelection && controlDrawerOpenBelow ? 44 : 0;

                  if (!wsDrawerPosition) {
                    return {
                      position: 'fixed',
                      left: '16px',
                      bottom: `${58 + selectionAboveOffset}px`,
                      top: 'auto',
                      right: 'auto',
                      zIndex: 1100,
                    };
                  }
                  const winW = typeof window !== 'undefined' ? window.innerWidth : 1280;
                  const winH = typeof window !== 'undefined' ? window.innerHeight : 800;
                  const clampedX = Math.max(10, Math.min(winW - menuWidth - 10, wsDrawerPosition.x));
                  const dockH = workspacesDockRef.current?.getBoundingClientRect().height || 38;
                  if (wsDrawerPosition.y - menuHeight - 8 - selectionAboveOffset >= 10) {
                    return {
                      position: 'fixed',
                      left: `${clampedX}px`,
                      bottom: `calc(${winH - wsDrawerPosition.y}px + ${8 + selectionAboveOffset}px)`,
                      top: 'auto',
                      right: 'auto',
                      zIndex: 1100,
                    };
                  } else {
                    const clampedY = Math.min(winH - menuHeight - 10, wsDrawerPosition.y + dockH + 8 + selectionBelowOffset);
                    return {
                      position: 'fixed',
                      left: `${clampedX}px`,
                      top: `${clampedY}px`,
                      bottom: 'auto',
                      right: 'auto',
                      zIndex: 1100,
                    };
                  }
                })()),
          }}
        >
          {renderLibraryDrawerPanel(false)}

          {/* Corner Vertical Resize Handles */}
          <div
            className="drawer-corner-resize drawer-corner-tl"
            onMouseDown={e => handleLibResizeStart(e, 'top-left')}
            title="Drag vertically to resize"
          />
          <div
            className="drawer-corner-resize drawer-corner-tr"
            onMouseDown={e => handleLibResizeStart(e, 'top-right')}
            title="Drag vertically to resize"
          />
          <div
            className="drawer-corner-resize drawer-corner-bl"
            onMouseDown={e => handleLibResizeStart(e, 'bottom-left')}
            title="Drag vertically to resize"
          />
          <div
            className="drawer-corner-resize drawer-corner-br"
            onMouseDown={e => handleLibResizeStart(e, 'bottom-right')}
            title="Drag vertically to resize"
          />
        </div>
      )}

      {/* Snap Ghost Indicators */}
      {snapGhostSide === 'left' && <div className="lib-dock-snap-indicator snap-left" />}
      {snapGhostSide === 'right' && <div className="lib-dock-snap-indicator snap-right" />}

      {/* 2. Independent Movable Workspace Drawer Dock */}
      <div
        className={`floating-workspaces-container bottom-left ${wsDrawerPosition ? 'is-moved' : ''}`}
        ref={workspacesDockRef}
        role="region"
        aria-label="Workspaces Drawer"
        style={{
          ...(wsDrawerPosition
            ? {
                position: 'fixed',
                left: `${wsDrawerPosition.x}px`,
                top: `${wsDrawerPosition.y}px`,
                bottom: 'auto',
                right: 'auto',
                zIndex: 1050,
              }
            : libDockSide === 'left' && treeDropdownOpen
            ? {
                left: `${menuWidth + 16}px`,
              }
            : {}),
        }}
      >
        <div
          className={`floating-workspaces-dock-wrapper ${isInteractingWs ? 'is-interacting' : ''}`}
          style={{
            maxWidth: wsMaxWidth,
          }}
          onMouseDown={e => {
            const target = e.target as HTMLElement;
            if (
              target.closest('button') ||
              target.closest('.workspace-chip') ||
              target.closest('.workspace-picker-popover') ||
              target.closest('.selection-popup-bar')
            ) {
              return;
            }
            handleWsDragStart(e);
          }}
          onClick={handleWsDockClick}
          onDragOver={handleWorkspaceTrayDragOver}
          onDragLeave={handleWorkspaceTrayDragLeave}
          onDrop={handleWorkspaceTrayDrop}
          title="Drag to move workspace dock · Click 5 times to snap back"
        >
          {/* Attached & Connected Control Drawer (Selection Actions) */}
          {(selectedTrackIds.size > 0 || selectedNodeIds.size > 0) && (
            <div
              className={`selection-popup-bar ${controlDrawerOpenBelow ? 'open-below' : 'open-above'} ${controlDrawerAlignRight ? 'align-right' : ''}`}
              role="region"
              aria-label="Selection actions"
              onMouseDown={e => e.stopPropagation()}
            >
              {/* Action Buttons */}
              <div className="selection-popup-actions">
                {/* Track-specific actions */}
                {selectedTrackIds.size > 0 && (
                  <>
                    {activeNode?.id !== SYSTEM_RECENTLY_PLAYED_ID && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => setMoveTracksOpen(true)}
                        title="Move selected tracks (M)"
                      >
                        <FolderInput size={13} />
                        <span>Move</span>
                        <kbd className="selection-kbd">M</kbd>
                      </button>
                    )}

                    <button
                      type="button"
                      className="selection-action-btn"
                      onClick={() => copySelectedItems('copy')}
                      title="Copy tracks to clipboard (⌘C)"
                    >
                      <Copy size={13} />
                      <span>Copy</span>
                      <kbd className="selection-kbd">⌘C</kbd>
                    </button>

                    {selectedTrackIds.size === 1 && firstSelectedTrack && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => handleOpenShareTrack(firstSelectedTrack)}
                        title="Share track"
                      >
                        <Share2 size={13} />
                        <span>Share</span>
                      </button>
                    )}

                    {activeNode?.id !== SYSTEM_RECENTLY_PLAYED_ID && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => {
                          if (selectedTrackIds.size === 1 && firstSelectedTrack) {
                            handleResolveIsrcAction(firstSelectedTrack);
                          } else {
                            handleBatchResolveIsrcAction();
                          }
                        }}
                        title="Resolve ISRCs with Deezer/MusicBrainz (R)"
                      >
                        <Sparkles size={13} />
                        <span>ISRCs</span>
                        <kbd className="selection-kbd">R</kbd>
                      </button>
                    )}

                    {activeNode?.id !== SYSTEM_RECENTLY_PLAYED_ID && (
                      <button
                        type="button"
                        className="selection-action-btn is-danger"
                        onClick={() => {
                          if (selectedTrackIds.size === 1 && firstSelectedTrack) {
                            handleDeleteTrackAction(firstSelectedTrack);
                          } else {
                            handleBatchDeleteTracksAction();
                          }
                        }}
                        title="Delete selected tracks (Backspace / ⌦)"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                        <kbd className="selection-kbd">⌫</kbd>
                      </button>
                    )}
                  </>
                )}

                {/* Container-specific actions */}
                {selectedNodeIds.size > 0 && (
                  <>
                    {selectedNode && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => selectNode(selectedNode)}
                        title="Open container (Enter)"
                      >
                        <Folder size={13} />
                        <span>Open</span>
                        <kbd className="selection-kbd">↵</kbd>
                      </button>
                    )}

                    {selectedNode && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => openInNewWorkspace(selectedNode)}
                        title="Open in new workspace tab (⌘↵)"
                      >
                        <Layers size={13} />
                        <span>New Tab</span>
                      </button>
                    )}

                    {selectedNode && selectedNode.type === 'Album' && isNodeCompletionEnabled(selectedNode.id) && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => {
                          const artist = selectedNode.tracks?.[0]?.a || (activeNode?.type === 'Artist' ? activeNode.name : '');
                          const completed = isAlbumCompleted(artist, selectedNode.name, completedAlbumKeys);
                          handleToggleAlbumCompleted(artist, selectedNode.name, !completed);
                        }}
                        title="Toggle album completed status (C)"
                      >
                        <CheckCircle2 size={13} />
                        <span>Status</span>
                        <kbd className="selection-kbd">C</kbd>
                      </button>
                    )}

                    {selectedNode && selectedNode.id !== SYSTEM_RECENTLY_PLAYED_ID && (
                      <button
                        type="button"
                        className="selection-action-btn"
                        onClick={() => {
                          setNodeToEdit(selectedNode);
                          setNodeEditOpen(true);
                        }}
                        title="Rename / Edit container (E)"
                      >
                        <Edit3 size={13} />
                        <span>Rename</span>
                        <kbd className="selection-kbd">E</kbd>
                      </button>
                    )}

                    <button
                      type="button"
                      className="selection-action-btn"
                      onClick={() => copySelectedItems('copy')}
                      title="Copy container (⌘C)"
                    >
                      <Copy size={13} />
                      <span>Copy</span>
                      <kbd className="selection-kbd">⌘C</kbd>
                    </button>

                    {(!selectedNode || selectedNode.id !== SYSTEM_RECENTLY_PLAYED_ID) && !selectedNodeIds.has(SYSTEM_RECENTLY_PLAYED_ID) && (
                      <button
                        type="button"
                        className="selection-action-btn is-danger"
                        onClick={() => {
                          const nodesToDelete = allContainers.filter(n => selectedNodeIds.has(n.id) && n.id !== SYSTEM_RECENTLY_PLAYED_ID);
                          if (nodesToDelete.length === 1 && nodesToDelete[0]) {
                            handleDeleteNodeAction(nodesToDelete[0]);
                          } else if (nodesToDelete.length > 1) {
                            handleBatchDeleteNodesAction(nodesToDelete);
                          }
                        }}
                        title="Delete container(s) (Backspace / ⌦)"
                      >
                        <Trash2 size={13} />
                        <span>Delete</span>
                        <kbd className="selection-kbd">⌫</kbd>
                      </button>
                    )}
                  </>
                )}
              </div>

              <div className="selection-popup-divider" />

              {/* 4. Dismiss / Clear Selection */}
              <button
                type="button"
                className="selection-dismiss-btn"
                onClick={() => {
                  setSelectedTrackIds(new Set());
                  setSelectedNodeIds(new Set());
                  setSelectMultipleMode(false);
                }}
                title="Deselect all (Esc)"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Iconic ../ Button that opens the detached library UI */}
          <button
            type="button"
            className={`drawer-crumb-btn ${treeDropdownOpen ? 'active' : ''}`}
            onClick={() => setTreeDropdownOpen(prev => !prev)}
            title="Browse Library Crates (.. / /)"
            aria-label="Browse Library Crates"
          >
            ../
          </button>

          {!appSettings.disableWorkspaces && (
            <>
              <div className="drawer-dock-divider" />

          {/* Workspace Chips List */}
          <div
            className={`footer-workspaces-dock ${isDockTrayDropTarget ? 'is-new-ws-drop-target' : ''}`}
            onDragOver={handleWorkspaceTrayDragOver}
            onDragLeave={handleWorkspaceTrayDragLeave}
            onDrop={handleWorkspaceTrayDrop}
          >
            {workspaces.map((ws, wsIdx) => {
              const wsNode = findNodeById(tree, ws.nodeId) || tree[0];
              const isActive = ws.id === activeWorkspaceId;
              const isTarget = isWorkspaceDropTarget === ws.id;

              return (
                <div
                  key={ws.id}
                  className={`workspace-chip ${isActive ? 'active' : ''} ${isTarget ? 'is-drop-target' : ''}`}
                  tabIndex={0}
                  role="button"
                  aria-label={`Workspace: ${wsNode?.name || 'Workspace'}`}
                  onClick={() => switchWorkspace(ws.id)}
                  onAuxClick={e => {
                    if (e.button === 1 && workspaces.length > 1) {
                      e.preventDefault();
                      closeWorkspace(ws.id);
                    }
                  }}
                  onKeyDown={e => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      switchWorkspace(ws.id);
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      const nextIdx = (wsIdx + 1) % workspaces.length;
                      const chips = workspacesDockRef.current?.querySelectorAll<HTMLElement>('.workspace-chip');
                      chips?.[nextIdx]?.focus();
                    } else if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      const prevIdx = (wsIdx - 1 + workspaces.length) % workspaces.length;
                      const chips = workspacesDockRef.current?.querySelectorAll<HTMLElement>('.workspace-chip');
                      chips?.[prevIdx]?.focus();
                    } else if ((e.key === 'Delete' || e.key === 'Backspace' || e.key === 'w' || e.key === 'W') && workspaces.length > 1) {
                      e.preventDefault();
                      closeWorkspace(ws.id);
                    }
                  }}
                  onDragEnter={e => handleWorkspaceChipDragEnter(e, ws.id)}
                  onDragOver={e => handleWorkspaceChipDragOver(e, ws.id)}
                  onDragLeave={handleWorkspaceChipDragLeave}
                  onDrop={e => handleWorkspaceChipDrop(e, ws.id)}
                >
                  <div className="workspace-chip-icon">
                    <CoverArt
                      id={wsNode?.id}
                      src={wsNode?.cover_url || null}
                      alt={wsNode?.name || ''}
                      size={14}
                      type="folder"
                      seed={wsNode?.name || ''}
                      rounded={2}
                    />
                  </div>
                  <span className="workspace-chip-title">{wsNode?.name || 'Workspace'}</span>
                  {wsIdx < 9 && <kbd className="header-kbd" style={{ fontSize: '9px', padding: '1px 3px' }}>⌘{wsIdx + 1}</kbd>}
                  {workspaces.length > 1 && (
                    <button
                      type="button"
                      className="workspace-chip-close"
                      onClick={e => {
                        e.stopPropagation();
                        closeWorkspace(ws.id, e);
                      }}
                      title="Close workspace"
                    >
                      ✕
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Add Workspace (+) Button & Popover */}
          <div
            className={`workspace-add-container ${isDockTrayDropTarget ? 'is-new-ws-drop-target' : ''}`}
            ref={workspaceAddContainerRef}
            onDragOver={handleWorkspaceTrayDragOver}
            onDragLeave={handleWorkspaceTrayDragLeave}
            onDrop={handleWorkspaceTrayDrop}
          >
            <button
              type="button"
              className={`workspace-add-btn ${workspacePickerOpen ? 'active' : ''}`}
              onClick={() => setWorkspacePickerOpen(prev => !prev)}
              title="Open in New Workspace (⌘T) · Drop items here to open in new tab"
            >
              <Plus size={13} strokeWidth={2.4} />
            </button>

            {workspacePickerOpen && (
              <div
                className={`workspace-picker-popover studio-glass-picker ${pickerPosition.openBelow ? 'open-below' : 'open-above'}`}
                ref={workspacePickerRef}
                role="dialog"
                aria-label="Library & Workspace Selection"
                style={{
                  position: 'absolute',
                  ...(pickerPosition.openBelow
                    ? { top: 'calc(100% + 8px)', bottom: 'auto' }
                    : { bottom: 'calc(100% + 8px)', top: 'auto' }),
                  ...(pickerPosition.alignLeft
                    ? { left: 0, right: 'auto' }
                    : { right: 0, left: 'auto' }),
                  width: '340px',
                  maxHeight: 'min(440px, calc(100vh - 120px))',
                  zIndex: 1200,
                  pointerEvents: 'auto',
                }}
              >
                {/* Search Filter Bar (Matches Library Drawer CMD+K Box) */}
                <div className="workspace-picker-search-bar">
                  <div className="workspace-picker-search-box">
                    <Search size={12} className="drawer-cmdk-icon" />
                    <input
                      type="search"
                      className="workspace-picker-search-input"
                      placeholder="Search library crates &amp; folders..."
                      value={workspacePickerSearch}
                      onChange={e => setWorkspacePickerSearch(e.target.value)}
                      autoFocus
                    />
                    {workspacePickerSearch ? (
                      <button
                        type="button"
                        className="workspace-picker-clear-search"
                        onClick={() => setWorkspacePickerSearch('')}
                        title="Clear filter"
                      >
                        <X size={11} />
                      </button>
                    ) : (
                      <kbd className="drawer-cmdk-kbd">ESC</kbd>
                    )}
                  </div>
                </div>

                {/* 3. Unified Directory Tree List (Inspired by Library Drawer) */}
                <div className="workspace-picker-tree-list custom-fmsort-scrollbar">
                  {loading ? (
                    <div style={{ color: 'var(--mu)', padding: '20px 12px', fontSize: 12, textAlign: 'center' }}>
                      Loading library...
                    </div>
                  ) : filteredPickerNodes.length === 0 ? (
                    <div style={{ color: 'var(--mu)', padding: '24px 12px', fontSize: 12, textAlign: 'center' }}>
                      No matching crates or folders found
                    </div>
                  ) : isSectionByCategory && !workspacePickerSearch.trim() ? (
                    <>
                      {systemNavNodes.length > 0 && (
                        <div className="drawer-system-section">
                          {systemNavNodes.map(n => renderPickerTreeNode(n, 0))}
                        </div>
                      )}
                      {pinnedNavNodes.length > 0 && (
                        <div className="drawer-pinned-section">
                          {pinnedNavNodes.map(n => renderPickerTreeNode(n, 0))}
                        </div>
                      )}
                      {(systemNavNodes.length > 0 || pinnedNavNodes.length > 0) && (uncategorizedNavNodes.length > 0 || categorySections.length > 0) && (
                        <div className="drawer-section-divider" />
                      )}
                      {uncategorizedNavNodes.map(n => renderPickerTreeNode(n, 0))}
                      {/* Category sections */}
                      {categorySections.map(sec => (
                        <div key={`ws-cat-${sec.category}`} className="drawer-category-section">
                          <div
                            className="drawer-category-header"
                            onClick={() => {
                              setCollapsedCategories(prev => {
                                const next = { ...prev, [sec.category]: !prev[sec.category] };
                                try { localStorage.setItem('fmsort_collapsed_categories', JSON.stringify(next)); } catch {}
                                return next;
                              });
                            }}
                          >
                            <div className="drawer-category-title-wrap">
                              <span className={`drawer-category-chevron ${collapsedCategories[sec.category] ? 'collapsed' : ''}`}>
                                ▾
                              </span>
                              <span className="drawer-category-title">{sec.category}</span>
                              <span className="drawer-category-count">{sec.nodes.length}</span>
                            </div>
                          </div>
                          {!collapsedCategories[sec.category] && (
                            <div className="drawer-category-children">
                              {sec.nodes.length === 0 ? (
                                <div className="drawer-category-empty-hint">No crates in this category</div>
                              ) : (
                                sec.nodes.map(n => renderPickerTreeNode(n, 0))
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </>
                  ) : (
                    filteredPickerNodes.map(n => renderPickerTreeNode(n, 0))
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  </div>
</>
  );
};
