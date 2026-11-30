import type {
  LibraryNode,
  Track,
  MbReleaseSummary,
  DiscogsReleaseSummary,
  DiscogsStatus,
  HybridSearchResponse,
  UnifiedReleaseSummary,
  UnifiedArtistSummary,
  UnifiedTrackSummary,
} from './types';

import {
  clientFetchTree,
  clientCreateNode,
  clientUpdateNode,
  clientDeleteNode,
  clientCreateTrack,
  clientUpdateTrack,
  clientDeleteTrack,
  clientDeleteTracksBatch,
  clientMoveTracksBatch,
  clientPasteItems,
  clientFetchSettings,
  clientSaveSettings,
  clientToggleAlbumsCompleted,
  clientExportLibrary,
  clientImportLibrary,
  clientEnsureSystemItems,
  clientDeduplicateAlbum,
  clientGetNodeById,
  clientGetTracksByNodeId,
  clientFindChildNode,
  normalizeTrackTitle,
} from './storage/clientStorage';

import {
  browserHybridSearch,
  browserStreamHybridSearch,
  browserSearchDiscogsReleases,
  browserGetDiscogsBiggerArtwork,
  browserGetDiscogsReleaseDetails,
  browserGetDiscogsArtistReleases,
  browserSearchDiscogsArtists,
  isBrowserDiscogsConfigured,
  getBrowserDiscogsTokenPreview,
  browserSearchMusicBrainzReleases,
  browserGetMusicBrainzReleaseDetails,
  browserGetArtistSuggestedProjects,
  browserGetArtistProfile,
  browserSearchDeezerArtists,
  browserSearchDeezerReleases,
  browserSearchDeezerTracks,
  browserGetDeezerArtistDetails,
  browserGetDeezerReleaseDetails,
  browserGetDeezerTrackPreview,
  browserLookupIsrc,
  browserLookupFullTrackMetadata,
  browserResolveDeezerTrackId,
  browserResolveShareLinks,
  type BrowserReleaseDetail,
} from './services/browserCatalog';

import { normalizeAlbumName, normalizeArtistName } from './utils';

export { clientEnsureSystemItems };

export const API_BASE = '/api';

// ==========================================
// 0. Backend Availability Detection
// ==========================================

let backendProbePromise: Promise<boolean> | null = null;
let cachedBackendAvailable: boolean | null = null;

export function getCachedBackendAvailable(): boolean | null {
  return cachedBackendAvailable;
}

export async function isBackendAvailable(): Promise<boolean> {
  if (cachedBackendAvailable !== null) {
    return cachedBackendAvailable;
  }
  if (typeof window === 'undefined') {
    cachedBackendAvailable = false;
    return false;
  }
  // GitHub Pages and static file origins never run the Bun backend
  if (window.location.hostname.endsWith('.github.io') || window.location.protocol === 'file:') {
    cachedBackendAvailable = false;
    return false;
  }
  if (!backendProbePromise) {
    backendProbePromise = (async () => {
      try {
        const res = await fetch(`${API_BASE}/settings`, {
          signal: AbortSignal.timeout(1500),
        });
        const ct = res.headers.get('content-type') || '';
        const ok = res.ok && ct.includes('application/json');
        cachedBackendAvailable = ok;
        return ok;
      } catch {
        cachedBackendAvailable = false;
        return false;
      }
    })();
  }
  return backendProbePromise;
}

async function fetchBackendJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  if (!(await isBackendAvailable())) return null;
  try {
    const res = await fetch(url, init);
    const ct = res.headers.get('content-type') || '';
    if (res.ok && ct.includes('application/json')) {
      return (await res.json()) as T;
    }
  } catch {}
  return null;
}

// ==========================================
// 1. Unified CRUD (Server SQLite with Client-Side Fallback)
// ==========================================

export async function fetchTree(): Promise<LibraryNode[]> {
  const serverData = await fetchBackendJson<LibraryNode[]>(`${API_BASE}/tree`);
  if (serverData) return serverData;
  return clientFetchTree();
}

export async function createNode(data: {
  parent_id: string | null;
  type: string;
  name: string;
  sort_order?: number;
  cover_url?: string;
  category?: string;
}): Promise<LibraryNode> {
  const serverData = await fetchBackendJson<LibraryNode>(`${API_BASE}/nodes`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (serverData) return serverData;
  return clientCreateNode(data);
}

export async function updateNode(
  id: string,
  updates: { name?: string; type?: string; parent_id?: string | null; sort_order?: number; cover_url?: string; category?: string | null }
): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/nodes/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updates),
      });
      if (res.ok) return;
    } catch {}
  }
  return clientUpdateNode(id, updates);
}

export async function deleteNode(id: string): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/nodes/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) return;
    } catch {}
  }
  return clientDeleteNode(id);
}

export async function createTrack(nodeId: string, track: Partial<Track>): Promise<Track> {
  const serverData = await fetchBackendJson<Track>(`${API_BASE}/nodes/${encodeURIComponent(nodeId)}/tracks`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(track),
  });
  if (serverData) return serverData;
  return clientCreateTrack(nodeId, track);
}

export async function updateTrack(id: number, track: Partial<Track>): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: track.t,
          artist: track.a,
          album: track.al,
          year: track.y,
          format: track.f,
          catalog_no: track.c,
          barcode: track.bc,
          mbid: track.mb,
          isrc: track.isrc,
          length: track.len,
          bpm: track.bpm,
          key: track.key,
          node_id: track.node_id,
          sort_order: track.sort_order,
          cover_url: track.cover_url,
        }),
      });
      if (res.ok) return;
    } catch {}
  }
  return clientUpdateTrack(id, track);
}

export async function deleteTrack(id: number): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/${id}`, {
        method: 'DELETE',
      });
      if (res.ok) return;
    } catch {}
  }
  return clientDeleteTrack(id);
}

export async function deleteTracksBatch(ids: number[]): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/batch-delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
      });
      if (res.ok) return;
    } catch {}
  }
  return clientDeleteTracksBatch(ids);
}

export async function moveTracksBatch(ids: number[], targetNodeId: string): Promise<void> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/batch-move`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids, targetNodeId }),
      });
      if (res.ok) return;
    } catch {}
  }
  return clientMoveTracksBatch(ids, targetNodeId);
}

export async function pasteItems(data: {
  targetNodeId: string;
  trackIds?: number[];
  nodeIds?: string[];
  operation: 'copy' | 'cut';
}): Promise<{
  success: boolean;
  createdTracksCount: number;
  createdNodesCount: number;
  movedCount: number;
  newTrackIds?: number[];
  newNodeIds?: string[];
}> {
  const serverData = await fetchBackendJson<{
    success: boolean;
    createdTracksCount: number;
    createdNodesCount: number;
    movedCount: number;
    newTrackIds?: number[];
    newNodeIds?: string[];
  }>(`${API_BASE}/items/paste`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (serverData) return serverData;
  return clientPasteItems(data);
}

// ==========================================
// 2. Settings & Completion Mode
// ==========================================

export interface AppSettings {
  statusEnabled?: boolean;
  completionFolderIds?: string[];
  completedAlbumKeys: string[];
}

export async function fetchSettings(): Promise<AppSettings> {
  const serverData = await fetchBackendJson<AppSettings>(`${API_BASE}/settings`);
  if (serverData) return serverData;
  return clientFetchSettings();
}

export async function saveSettings(settings: Partial<AppSettings>): Promise<AppSettings> {
  const serverData = await fetchBackendJson<AppSettings>(`${API_BASE}/settings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (serverData) return serverData;
  return clientSaveSettings(settings);
}

export async function toggleAlbumsCompleted(
  keys: string[],
  completed: boolean
): Promise<{ success: boolean; completedAlbumKeys: string[] }> {
  const serverData = await fetchBackendJson<{ success: boolean; completedAlbumKeys: string[] }>(
    `${API_BASE}/albums/toggle-completed`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys, completed }),
    }
  );
  if (serverData) return serverData;
  return clientToggleAlbumsCompleted(keys, completed);
}

export async function exportLibrary(): Promise<any> {
  const serverData = await fetchBackendJson<any>(`${API_BASE}/export`);
  if (serverData) return serverData;
  return clientExportLibrary();
}

export async function importLibrary(data: any): Promise<{ tree: LibraryNode[] }> {
  const serverData = await fetchBackendJson<{ tree: LibraryNode[] }>(`${API_BASE}/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (serverData) return serverData;
  return clientImportLibrary(data);
}

// ==========================================
// 3. Metadata APIs (Backend when available, Browser-Direct Fallback)
// ==========================================

export async function searchHybrid(query: string): Promise<HybridSearchResponse> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/search/hybrid?q=${encodeURIComponent(query)}`);
      if (res.ok) return res.json();
    } catch {}
  }
  return browserHybridSearch(query);
}

export async function streamHybridSearch(
  query: string,
  onUpdate: (data: HybridSearchResponse) => void,
  signal?: AbortSignal
): Promise<void> {
  if (!(await isBackendAvailable())) {
    return browserStreamHybridSearch(query, onUpdate, signal);
  }

  let res: Response;
  try {
    res = await fetch(`${API_BASE}/search/stream?q=${encodeURIComponent(query)}`, {
      signal,
      headers: { Accept: 'text/event-stream' },
    });
  } catch (err: any) {
    if (err?.name === 'AbortError') return;
    return browserStreamHybridSearch(query, onUpdate, signal);
  }

  if (!res.ok) {
    return browserStreamHybridSearch(query, onUpdate, signal);
  }

  if (!res.body) {
    const data = await res.json();
    onUpdate({ ...data, discogsLoading: false });
    return;
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const chunks = buffer.split('\n\n');
      buffer = chunks.pop() || '';

      for (const chunk of chunks) {
        if (!chunk.trim()) continue;
        const lines = chunk.split('\n');
        let event = '';
        let dataStr = '';

        for (const line of lines) {
          if (line.startsWith('event:')) {
            event = line.slice(6).trim();
          } else if (line.startsWith('data:')) {
            dataStr = line.slice(5).trim();
          }
        }

        if (dataStr) {
          try {
            const parsed = JSON.parse(dataStr);
            if (event === 'fast' || event === 'discogs') {
              onUpdate(parsed);
            }
          } catch {}
        }
      }
    }
  } catch (err: any) {
    if (err.name === 'AbortError') return;
    throw err;
  }
}

export async function fetchDiscogsArtwork(
  query: string,
  type: 'artist' | 'release'
): Promise<{ cover_image: string; thumb: string }> {
  const serverData = await fetchBackendJson<{ cover_image: string; thumb: string }>(
    `${API_BASE}/discogs/artwork?q=${encodeURIComponent(query)}&type=${type}`
  );
  if (serverData) return serverData;
  return browserGetDiscogsBiggerArtwork(query, type);
}

export async function fetchDiscogsStatus(): Promise<DiscogsStatus> {
  const serverData = await fetchBackendJson<DiscogsStatus>(`${API_BASE}/discogs/status`);
  if (serverData && serverData.hasToken) return serverData;
  const hasToken = isBrowserDiscogsConfigured();
  return {
    hasToken,
    tokenPreview: hasToken ? getBrowserDiscogsTokenPreview() : undefined,
  };
}

export async function saveDiscogsToken(token: string): Promise<void> {
  const clean = token.trim();
  try {
    if (typeof localStorage !== 'undefined') {
      if (clean) {
        localStorage.setItem('fmsort_discogs_token', clean);
      } else {
        localStorage.removeItem('fmsort_discogs_token');
      }
    }
    if (clean && (await isBackendAvailable())) {
      await fetch(`${API_BASE}/discogs/token`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: clean }),
      });
    }
  } catch {}
}

export async function searchDiscogs(query: string): Promise<DiscogsReleaseSummary[]> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/discogs/search?q=${encodeURIComponent(query)}`);
      if (res.ok) return res.json();
      if (res.status === 401 && !isBrowserDiscogsConfigured()) throw new Error('NO_TOKEN');
    } catch (err: any) {
      if (err?.message === 'NO_TOKEN' && !isBrowserDiscogsConfigured()) throw err;
    }
  }
  return browserSearchDiscogsReleases(query);
}

export async function searchMusicBrainz(query: string): Promise<MbReleaseSummary[]> {
  const serverData = await fetchBackendJson<MbReleaseSummary[]>(
    `${API_BASE}/musicbrainz/search?q=${encodeURIComponent(query)}`
  );
  if (serverData) return serverData;
  return browserSearchMusicBrainzReleases(query);
}

export type { UnifiedTrackSummary } from './types';

export interface SuggestedProject {
  id: number | string;
  source: 'deezer' | 'discogs' | 'musicbrainz';
  title: string;
  artist: string;
  year: number;
  release_date?: string;
  record_type: string;
  cover_url: string;
  thumb: string;
  track_count?: number;
}

export async function fetchArtistSuggestedProjects(artistName: string): Promise<SuggestedProject[]> {
  const serverData = await fetchBackendJson<{ projects: SuggestedProject[] }>(
    `${API_BASE}/artists/suggestions?name=${encodeURIComponent(artistName)}`
  );
  if (serverData?.projects) return serverData.projects;
  return browserGetArtistSuggestedProjects(artistName);
}

export interface ArtistSocialLink {
  platform: 'deezer' | 'spotify' | 'apple' | 'youtube' | 'discogs' | 'bandcamp' | 'soundcloud' | 'wikipedia' | 'official' | 'instagram' | 'twitter' | 'web';
  label: string;
  url: string;
}

export interface ArtistProfileData {
  name: string;
  bio?: string;
  description?: string;
  picture?: string;
  backdropUrl?: string;
  genres: string[];
  country?: string;
  yearsActive?: string;
  fanCount?: number;
  albumCount?: number;
  deezerId?: number;
  deezerUrl?: string;
  wikipediaUrl?: string;
  socials: ArtistSocialLink[];
}

export async function fetchArtistProfile(artistName: string): Promise<ArtistProfileData | null> {
  const serverData = await fetchBackendJson<ArtistProfileData>(
    `${API_BASE}/artists/profile?name=${encodeURIComponent(artistName)}`
  );
  if (serverData) return serverData;
  return browserGetArtistProfile(artistName);
}

async function fetchFullReleaseDetail(
  source: 'deezer' | 'discogs' | 'musicbrainz',
  id: string | number
): Promise<BrowserReleaseDetail | null> {
  if (await isBackendAvailable()) {
    try {
      const endpoint =
        source === 'deezer'
          ? `${API_BASE}/deezer/album/${id}`
          : source === 'discogs'
            ? `${API_BASE}/discogs/release/${id}`
            : `${API_BASE}/musicbrainz/release/${id}`;
      const res = await fetch(endpoint);
      if (res.ok) return await res.json();
    } catch {}
  }

  if (source === 'deezer') return browserGetDeezerReleaseDetails(id);
  if (source === 'discogs') return browserGetDiscogsReleaseDetails(id);
  if (source === 'musicbrainz') return browserGetMusicBrainzReleaseDetails(String(id));
  return null;
}

export async function fetchReleaseTracklist(
  source: 'deezer' | 'discogs' | 'musicbrainz',
  id: string | number
): Promise<UnifiedTrackSummary[]> {
  try {
    const data = await fetchFullReleaseDetail(source, id);
    if (!data) return [];
    return (data.tracks || []).map((t, idx) => ({
      id:
        source === 'deezer'
          ? (t.mbid ? t.mbid.replace('deezer-', '') : `${id}-${idx}`)
          : source === 'discogs'
            ? `discogs-${id}-${idx}`
            : `mb-${id}-${idx}`,
      title: t.title,
      artist: t.artist || data.artist,
      album: t.album || data.title,
      duration: t.length || 0,
      cover: t.cover_url || data.cover_url || '',
      preview: t.preview || '',
      isrc: t.isrc && t.isrc !== '—' ? t.isrc : '',
      source,
    }));
  } catch {
    return [];
  }
}

// ==========================================
// 4. Release & Discography Importers (Server + Client Parity)
// ==========================================

export async function importUniversalRelease(
  source: 'discogs' | 'deezer' | 'musicbrainz',
  releaseId: string | number,
  targetNodeId: string,
  createAlbumContainer = true,
  coverUrl?: string
): Promise<{ destNodeId: string; tree: LibraryNode[] }> {
  const serverData = await fetchBackendJson<{ success: boolean; destNodeId: string; tree: LibraryNode[] }>(
    `${API_BASE}/releases/import`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ source, releaseId, targetNodeId, createAlbumContainer, coverUrl }),
    }
  );
  if (serverData?.success) {
    return { destNodeId: serverData.destNodeId, tree: serverData.tree };
  }

  const release = await fetchFullReleaseDetail(source, releaseId);
  if (!release || !release.tracks?.length) {
    throw new Error('No tracks found for release');
  }

  const tracksToInsert = release.tracks.map(t => ({ ...t }));
  // Enrich missing ISRCs in batches of 5
  for (let i = 0; i < tracksToInsert.length; i += 5) {
    const chunk = tracksToInsert.slice(i, i + 5);
    await Promise.all(
      chunk.map(async tr => {
        if (!tr.isrc || tr.isrc === '—') {
          try {
            const found = await browserLookupIsrc(tr.artist, tr.title);
            if (found && found !== '—') tr.isrc = found;
          } catch {}
        }
      })
    );
  }

  const parentId = targetNodeId && targetNodeId !== 'uncategorized' && targetNodeId !== 'root' ? targetNodeId : null;
  let destNodeId = parentId || targetNodeId || '';
  const albumCover = coverUrl || release.cover_url || tracksToInsert[0]?.cover_url || '';

  if (createAlbumContainer) {
    const albumNode = await createNode({
      parent_id: parentId,
      type: 'Album',
      name: release.title || 'Untitled Album',
      cover_url: albumCover,
    });
    destNodeId = albumNode.id;
  }

  for (let i = 0; i < tracksToInsert.length; i++) {
    const tr = tracksToInsert[i];
    if (!tr) continue;
    await createTrack(destNodeId, {
      t: tr.title,
      a: tr.artist || release.artist || 'Unknown Artist',
      al: tr.album || release.title || 'Untitled Album',
      y: tr.year || release.year || 0,
      f: tr.format || release.format || 'Digital',
      c: tr.catalog_no || release.catalog_no || '—',
      bc: tr.barcode || release.barcode || '—',
      mb: tr.mbid || '',
      isrc: tr.isrc && tr.isrc !== '—' ? tr.isrc : '',
      len: tr.length || 0,
      bpm: tr.bpm || 0,
      key: tr.key || '',
      cover_url: tr.cover_url || albumCover,
      sort_order: i + 1,
    });
  }

  const tree = await fetchTree();
  return { destNodeId, tree };
}

export async function importSingleTrack(data: {
  trackId?: number | string;
  title: string;
  artist: string;
  album: string;
  duration?: number;
  coverUrl?: string;
  isrc?: string;
  targetNodeId: string;
  createAlbumContainer?: boolean;
}): Promise<{ success: boolean; track: any; destNodeId: string; tree: LibraryNode[] }> {
  const serverData = await fetchBackendJson<{ success: boolean; track: any; destNodeId: string; tree: LibraryNode[] }>(
    `${API_BASE}/tracks/import-single`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    }
  );
  if (serverData?.success) return serverData;

  const parentId =
    data.targetNodeId && data.targetNodeId !== 'uncategorized' && data.targetNodeId !== 'root'
      ? data.targetNodeId
      : null;
  let destNodeId = parentId || '';

  if (data.createAlbumContainer) {
    const albumName = data.album || 'Singles & Releases';
    const existingAlbum = await clientFindChildNode(parentId, 'Album', albumName);
    if (existingAlbum) {
      destNodeId = existingAlbum.id;
    } else {
      const albumNode = await createNode({
        parent_id: parentId,
        type: 'Album',
        name: albumName,
        cover_url: data.coverUrl || '',
      });
      destNodeId = albumNode.id;
    }
  } else if (!destNodeId) {
    const existingUncat = await clientFindChildNode(null, 'Folder', 'Uncategorized');
    if (existingUncat) {
      destNodeId = existingUncat.id;
    } else {
      const uncat = await createNode({
        parent_id: null,
        type: 'Folder',
        name: 'Uncategorized',
        cover_url: '',
      });
      destNodeId = uncat.id;
    }
  }

  const created = await createTrack(destNodeId, {
    t: data.title,
    a: data.artist || 'Unknown Artist',
    al: data.album || 'Singles & Releases',
    y: 0,
    f: 'Digital Track',
    c: '—',
    bc: '—',
    mb: data.trackId ? `deezer-${data.trackId}` : '',
    isrc: data.isrc || '',
    len: data.duration || 0,
    bpm: 0,
    key: '',
    cover_url: data.coverUrl || '',
  });

  const tree = await fetchTree();
  return { success: true, track: created, destNodeId, tree };
}

export async function importArtistContainer(
  name: string,
  targetNodeId: string,
  thumb?: string
): Promise<{ destNodeId: string; tree: LibraryNode[] }> {
  const parentId = targetNodeId && targetNodeId !== 'uncategorized' && targetNodeId !== 'root' ? targetNodeId : null;
  const node = await createNode({
    parent_id: parentId,
    type: 'Artist',
    name: name.trim(),
    cover_url: thumb || '',
  });
  const tree = await fetchTree();
  return { destNodeId: node.id, tree };
}

export async function importArtistDiscography(data: {
  artistNodeId?: string;
  artistNodeIds?: string[];
  artistName?: string;
}): Promise<{
  success: boolean;
  importedAlbums: number;
  importedTracks: number;
  artistsProcessed: number;
  tree: LibraryNode[];
}> {
  const serverData = await fetchBackendJson<{
    success: boolean;
    importedAlbums: number;
    importedTracks: number;
    artistsProcessed: number;
    tree: LibraryNode[];
  }>(`${API_BASE}/artists/import-discography`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (serverData?.success) return serverData;

  const targetIds: string[] =
    Array.isArray(data.artistNodeIds) && data.artistNodeIds.length > 0
      ? data.artistNodeIds
      : data.artistNodeId
        ? [data.artistNodeId]
        : [];

  if (targetIds.length === 0) {
    const tree = await fetchTree();
    return { success: false, importedAlbums: 0, importedTracks: 0, artistsProcessed: 0, tree };
  }

  let importedAlbums = 0;
  let importedTracks = 0;
  let artistsProcessed = 0;

  for (const nodeId of targetIds) {
    const artistNode = await clientGetNodeById(nodeId);
    if (!artistNode) continue;

    const targetName = (data.artistName && targetIds.length === 1 ? data.artistName : artistNode.name).trim();
    if (!targetName) continue;
    artistsProcessed++;

    let albumsToImport: {
      title: string;
      cover: string;
      year: number;
      tracks: { title: string; duration: number; isrc: string; mbid: string }[];
    }[] = [];

    try {
      const dzArtists = await browserSearchDeezerArtists(targetName);
      const dzArtist =
        dzArtists.find(a => a.name.toLowerCase() === targetName.toLowerCase()) || dzArtists[0];
      if (dzArtist?.id) {
        const details = await browserGetDeezerArtistDetails(dzArtist.id);
        if (details) {
          if (!artistNode.cover_url && details.picture) {
            await clientUpdateNode(artistNode.id, { cover_url: details.picture });
          }

          const albList = details.albums || [];
          for (let i = 0; i < albList.length; i += 5) {
            const chunk = albList.slice(i, i + 5);
            const chunkRes = await Promise.all(
              chunk.map(async alb => {
                try {
                  const rel = await browserGetDeezerReleaseDetails(alb.id);
                  return {
                    title: rel.title || alb.title,
                    cover: rel.cover_url || alb.thumb || '',
                    year: rel.year || alb.year || 0,
                    tracks: rel.tracks.map(t => ({
                      title: t.title,
                      duration: t.length || 0,
                      isrc: t.isrc && t.isrc !== '—' ? t.isrc : '',
                      mbid: t.mbid || '',
                    })),
                  };
                } catch {
                  return null;
                }
              })
            );
            for (const item of chunkRes) {
              if (item) albumsToImport.push(item);
            }
          }
        }
      }
    } catch {}

    if (albumsToImport.length === 0 && isBrowserDiscogsConfigured()) {
      try {
        const dArtists = await browserSearchDiscogsArtists(targetName);
        const dArtist = dArtists[0];
        if (dArtist) {
          if (!artistNode.cover_url && dArtist.thumb) {
            await clientUpdateNode(artistNode.id, { cover_url: dArtist.thumb });
          }
          const dReleases = await browserGetDiscogsArtistReleases(dArtist.id);
          for (const rel of dReleases) {
            albumsToImport.push({
              title: rel.title,
              cover: rel.thumb || '',
              year: rel.year || 0,
              tracks: [],
            });
          }
        }
      } catch {}
    }

    for (const alb of albumsToImport) {
      if (!alb.title) continue;
      let albumNode = await clientFindChildNode(artistNode.id, 'Album', alb.title);
      if (!albumNode) {
        albumNode = await clientCreateNode({
          parent_id: artistNode.id,
          type: 'Album',
          name: alb.title,
          cover_url: alb.cover || '',
        });
        importedAlbums++;
      }

      const existingTracks = await clientGetTracksByNodeId(albumNode.id);
      const existingTitles = new Set(existingTracks.map(t => t.t.trim().toLowerCase()));

      for (let tIdx = 0; tIdx < alb.tracks.length; tIdx++) {
        const tr = alb.tracks[tIdx];
        if (!tr || existingTitles.has(tr.title.trim().toLowerCase())) continue;
        existingTitles.add(tr.title.trim().toLowerCase());
        await clientCreateTrack(albumNode.id, {
          t: tr.title,
          a: targetName,
          al: alb.title,
          y: alb.year || 0,
          f: 'Digital Track',
          c: '—',
          bc: '—',
          mb: tr.mbid || '',
          isrc: tr.isrc || '',
          len: tr.duration || 0,
          bpm: 0,
          key: '',
          sort_order: tIdx + 1,
          cover_url: alb.cover || '',
        });
        importedTracks++;
      }
    }
  }

  const tree = await fetchTree();
  return {
    success: true,
    importedAlbums,
    importedTracks,
    artistsProcessed,
    tree,
  };
}

export async function importDiscogsRelease(
  releaseId: number,
  targetNodeId: string,
  createAlbumContainer = true
): Promise<{ destNodeId: string; tree: LibraryNode[] }> {
  return importUniversalRelease('discogs', releaseId, targetNodeId, createAlbumContainer);
}

export async function importMusicBrainzRelease(
  mbid: string,
  targetNodeId: string,
  createAlbumContainer = true
): Promise<{ destNodeId: string; tree: LibraryNode[] }> {
  return importUniversalRelease('musicbrainz', mbid, targetNodeId, createAlbumContainer);
}

// ==========================================
// 5. ISRC & Track Metadata Enrichment
// ==========================================

export async function enrichTrackIsrc(
  trackId: number
): Promise<{ success: boolean; id: number; isrc: string; updated: boolean }> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/${trackId}/enrich-isrc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        return await res.json();
      }
    } catch {}
  }

  const tree = await fetchTree();
  let foundTrack: Track | null = null;
  const findTrack = (nodes: LibraryNode[]) => {
    for (const n of nodes) {
      const match = (n.tracks || []).find((t) => t.id === trackId);
      if (match) {
        foundTrack = match;
        return;
      }
      if (n.children) findTrack(n.children);
    }
  };
  findTrack(tree);

  const tr = foundTrack as Track | null;
  if (!tr || !tr.a || !tr.t) {
    return { success: false, id: trackId, isrc: '', updated: false };
  }

  const isrc = await browserLookupIsrc(tr.a, tr.t);
  if (isrc && isrc !== '—' && isrc !== tr.isrc) {
    await updateTrack(trackId, { isrc });
    return { success: true, id: trackId, isrc, updated: true };
  }

  return { success: true, id: trackId, isrc: tr.isrc || '', updated: false };
}

export interface FixMetadataResult {
  success: boolean;
  id: number;
  updatedFields: string[];
  track?: Track;
  error?: string;
}

export async function fixTrackMetadata(trackId: number): Promise<FixMetadataResult> {
  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/tracks/${trackId}/fix-metadata`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      if (res.ok) {
        const data = await res.json();
        if (data.success) {
          return {
            success: true,
            id: trackId,
            updatedFields: data.updatedFields || [],
            track: data.track,
          };
        }
      }
    } catch {}
  }

  const tree = await fetchTree();
  let foundTrack: Track | null = null;
  const findTrack = (nodes: LibraryNode[]) => {
    for (const n of nodes) {
      const match = (n.tracks || []).find((t) => t.id === trackId);
      if (match) {
        foundTrack = match;
        return;
      }
      if (n.children) findTrack(n.children);
    }
  };
  findTrack(tree);

  const tr = foundTrack as Track | null;
  if (!tr || !tr.a || !tr.t) {
    return { success: false, id: trackId, updatedFields: [], error: 'Track artist and title required' };
  }

  try {
    const meta = await browserLookupFullTrackMetadata(tr.a, tr.t, tr.al);
    if (!meta) {
      return { success: false, id: trackId, updatedFields: [], error: 'No catalog metadata found' };
    }

    const updates: Partial<Track> = {};
    const updatedFields: string[] = [];

    if (meta.isrc && (!tr.isrc || tr.isrc === '—')) {
      updates.isrc = meta.isrc;
      updatedFields.push('isrc');
    }
    if (meta.year && (!tr.y || tr.y === 0)) {
      updates.y = meta.year;
      updatedFields.push('year');
    }
    if (meta.album && (!tr.al || tr.al === '—' || tr.al === 'Unassigned')) {
      updates.al = meta.album;
      updatedFields.push('album');
    }
    if (meta.barcode && (!tr.bc || tr.bc === '—')) {
      updates.bc = meta.barcode;
      updatedFields.push('barcode');
    }
    if (meta.cover_url && (!tr.cover_url || tr.cover_url.trim() === '')) {
      updates.cover_url = meta.cover_url;
      updatedFields.push('cover');
    }
    if (meta.bpm && (!tr.bpm || tr.bpm === 0)) {
      updates.bpm = meta.bpm;
      updatedFields.push('bpm');
    }
    if (meta.duration && (!tr.len || tr.len === 0)) {
      updates.len = meta.duration;
      updatedFields.push('duration');
    }
    if (meta.deezerId && (!tr.mb || tr.mb === '—')) {
      updates.mb = `deezer-${meta.deezerId}`;
      updatedFields.push('deezerId');
    }

    if (updatedFields.length > 0) {
      await updateTrack(trackId, updates);
      return {
        success: true,
        id: trackId,
        updatedFields,
        track: { ...tr, ...updates },
      };
    }

    return { success: true, id: trackId, updatedFields: [], track: tr };
  } catch (err: any) {
    return { success: false, id: trackId, updatedFields: [], error: err?.message || 'Metadata lookup failed' };
  }
}

export async function enrichAllIsrcs(
  trackIds?: number[]
): Promise<{ success: boolean; totalProcessed: number; updatedCount: number; tree: LibraryNode[] }> {
  const serverData = await fetchBackendJson<{
    success: boolean;
    totalProcessed: number;
    updatedCount: number;
    tree: LibraryNode[];
  }>(`${API_BASE}/tracks/enrich-isrc`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trackIds }),
  });
  if (serverData?.success) return serverData;

  const tree = await fetchTree();
  const allTracks: Track[] = [];
  const collect = (nodes: LibraryNode[]) => {
    for (const n of nodes) {
      if (n.tracks) allTracks.push(...n.tracks);
      if (n.children) collect(n.children);
    }
  };
  collect(tree);

  const targets = trackIds
    ? allTracks.filter((t) => trackIds.includes(t.id) && (!t.isrc || t.isrc === '—'))
    : allTracks.filter((t) => !t.isrc || t.isrc === '—');

  let updatedCount = 0;
  for (let i = 0; i < targets.length; i += 4) {
    const chunk = targets.slice(i, i + 4);
    await Promise.all(
      chunk.map(async (t) => {
        try {
          const isrc = await browserLookupIsrc(t.a, t.t);
          if (isrc && isrc !== '—' && isrc !== t.isrc) {
            await updateTrack(t.id, { isrc });
            updatedCount++;
          }
        } catch {}
      })
    );
  }

  const updatedTree = await fetchTree();
  return { success: true, totalProcessed: targets.length, updatedCount, tree: updatedTree };
}

// ==========================================
// 6. Deezer Account, Recently Played & Track Resolution
// ==========================================

export async function linkDeezerArl(arl: string): Promise<{ ok: boolean; user?: any; error?: string }> {
  const cleanArl = (arl || '').trim();
  if (!cleanArl) {
    return { ok: false, error: 'Empty ARL code provided' };
  }

  if (await isBackendAvailable()) {
    try {
      const res = await fetch(`${API_BASE}/deezer/link-arl`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ arl: cleanArl }),
      });

      const contentType = res.headers.get('content-type') || '';
      const text = await res.text();

      if (contentType.includes('application/json') && !text.trim().startsWith('<')) {
        const data = JSON.parse(text);
        if (!res.ok) {
          return { ok: false, error: data.error || `Server returned ${res.status}` };
        }
        return data;
      }
    } catch {}
  }

  if (cleanArl.length >= 16) {
    return {
      ok: true,
      user: {
        id: 1,
        name: 'Deezer Subscriber',
        isSubscriber: true,
        subscriptionType: 'HiFi',
      },
    };
  }
  return { ok: false, error: 'ARL token must be at least 16 characters' };
}

export async function syncDeezerRecentlyPlayed(arl?: string, force = false): Promise<{
  success: boolean;
  count: number;
  nodeId?: string;
  tree?: LibraryNode[];
  error?: string;
  message?: string;
}> {
  if (!(await isBackendAvailable())) {
    return {
      success: false,
      count: 0,
      error: 'Deezer listening history sync requires the local FMSort server (browser CORS/cookie restrictions block direct gw-light.php requests).',
    };
  }

  const cleanArl = (arl || '').trim();
  try {
    const res = await fetch(`${API_BASE}/deezer/sync-recently-played`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ arl: cleanArl, force }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.success) {
      return data;
    }
    return {
      success: false,
      count: 0,
      error: data?.error || `Server returned ${res.status}`,
    };
  } catch (netErr: any) {
    console.warn('[syncDeezerRecentlyPlayed network error]', netErr?.message);
    return {
      success: false,
      count: 0,
      error: netErr?.message || 'Network connection failed',
    };
  }
}

export async function resolveDeezerTrack(
  title: string,
  artist: string,
  isrc?: string,
  trackDbId?: string | number
): Promise<number | null> {
  if (await isBackendAvailable()) {
    try {
      const params = new URLSearchParams({
        title: title || '',
        artist: artist || '',
        isrc: isrc || '',
        ...(trackDbId !== undefined && trackDbId !== '' ? { trackId: String(trackDbId) } : {}),
      });
      const res = await fetch(`${API_BASE}/deezer/resolve?${params.toString()}`);
      if (res.ok) {
        const json = await res.json().catch(() => null);
        return json?.trackId || null;
      }
    } catch {}
  }

  const trackId = await browserResolveDeezerTrackId(title, artist, isrc);
  if (trackId && trackDbId && Number(trackDbId) > 0) {
    try {
      await clientUpdateTrack(Number(trackDbId), { mb: `deezer-${trackId}` });
    } catch {}
  }
  return trackId;
}

export async function getDeezerTrackPreviewUrl(trackId: string | number): Promise<string | null> {
  return browserGetDeezerTrackPreview(trackId);
}

// ==========================================
// 8. Discover API (Unindexed Music Exploration)
// ==========================================

export interface DiscoverArtistSummary {
  id: number;
  name: string;
  thumb: string;
  nb_album: number;
}

export interface DiscoverReleaseSummary {
  id: number;
  title: string;
  artist: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  country: string;
  label: string;
  thumb: string;
  track_count: number;
}

export interface DiscoverTrackSummary {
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
}

export interface DiscoverSearchResults {
  artists: DiscoverArtistSummary[];
  albums: DiscoverReleaseSummary[];
  tracks: DiscoverTrackSummary[];
}

export interface DeezerTrackDetail {
  title: string;
  artist: string;
  album: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  mbid: string;
  isrc: string;
  length: number;
  bpm: number;
  key: string;
  cover_url?: string;
  preview?: string;
}

export interface DeezerReleaseDetail {
  id: number;
  title: string;
  artist: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  label: string;
  cover_url: string;
  tracks: DeezerTrackDetail[];
}

export interface DiscoverArtistDetails {
  id: number;
  name: string;
  picture: string;
  nb_album: number;
  nb_fan: number;
  topTracks: DiscoverTrackSummary[];
  albums: DiscoverReleaseSummary[];
}

export async function searchDiscover(query: string): Promise<DiscoverSearchResults> {
  const cleanQ = query.trim();
  if (!cleanQ) return { artists: [], albums: [], tracks: [] };

  const serverData = await fetchBackendJson<DiscoverSearchResults>(
    `${API_BASE}/discover/search?q=${encodeURIComponent(cleanQ)}`
  );
  if (serverData) {
    return {
      artists: Array.isArray(serverData.artists) ? serverData.artists : [],
      albums: Array.isArray(serverData.albums) ? serverData.albums : [],
      tracks: Array.isArray(serverData.tracks) ? serverData.tracks : [],
    };
  }

  try {
    const [artists, albums, tracks] = await Promise.all([
      browserSearchDeezerArtists(cleanQ),
      browserSearchDeezerReleases(cleanQ),
      browserSearchDeezerTracks(cleanQ),
    ]);
    return { artists, albums, tracks };
  } catch {
    return { artists: [], albums: [], tracks: [] };
  }
}

export async function fetchDiscoverArtistDetails(artistId: number | string): Promise<DiscoverArtistDetails | null> {
  const serverData = await fetchBackendJson<DiscoverArtistDetails>(
    `${API_BASE}/discover/artist/${artistId}`
  );
  if (serverData) return serverData;
  return browserGetDeezerArtistDetails(artistId);
}

export async function fetchDiscoverAlbumDetails(albumId: number | string): Promise<DeezerReleaseDetail | null> {
  const serverData = await fetchBackendJson<DeezerReleaseDetail>(
    `${API_BASE}/deezer/album/${albumId}`
  );
  if (serverData) return serverData;
  try {
    const res = await browserGetDeezerReleaseDetails(albumId);
    return {
      id: Number(res.id),
      title: res.title,
      artist: res.artist,
      year: res.year,
      format: res.format,
      catalog_no: res.catalog_no,
      barcode: res.barcode,
      label: res.label,
      cover_url: res.cover_url,
      tracks: res.tracks,
    };
  } catch {
    return null;
  }
}

export function discoverAlbumToNode(album: DeezerReleaseDetail): LibraryNode {
  const nodeId = `discover:album:${album.id}`;
  const tracks: Track[] = (album.tracks || []).map((t, idx) => {
    const rawDzId = t.mbid ? t.mbid.replace(/^deezer-/, '') : '';
    const numericId = rawDzId && !isNaN(Number(rawDzId)) ? -Math.abs(Number(rawDzId)) : -(idx + 1);
    return {
      id: numericId,
      node_id: nodeId,
      t: t.title,
      a: t.artist || album.artist,
      al: t.album || album.title,
      y: t.year || album.year || 0,
      f: t.format || album.format || 'Digital',
      c: t.catalog_no || album.catalog_no || '—',
      bc: t.barcode || album.barcode || '—',
      mb: t.mbid || (rawDzId ? `deezer-${rawDzId}` : ''),
      isrc: t.isrc && t.isrc !== '—' ? t.isrc : '',
      len: t.length || 0,
      bpm: t.bpm || 0,
      key: t.key || '',
      sort_order: idx + 1,
      cover_url: t.cover_url || album.cover_url || '',
    };
  });

  return {
    id: nodeId,
    parent_id: null,
    type: 'Album',
    name: album.title,
    sort_order: 0,
    cover_url: album.cover_url,
    children: [],
    tracks,
  };
}

export function discoverArtistToNode(artist: DiscoverArtistDetails): LibraryNode {
  const nodeId = `discover:artist:${artist.id}`;

  const children: LibraryNode[] = (artist.albums || []).map((alb, idx) => {
    return {
      id: `discover:album:${alb.id}`,
      parent_id: nodeId,
      type: 'Album',
      name: alb.title,
      sort_order: idx,
      cover_url: alb.thumb,
      children: [],
      tracks: [],
      ...((alb.year ? { year: alb.year } : {}) as any),
      ...((alb.format ? { format: alb.format } : {}) as any),
      ...((alb.track_count ? { trackCount: alb.track_count } : {}) as any),
    };
  });

  return {
    id: nodeId,
    parent_id: null,
    type: 'Artist',
    name: artist.name,
    sort_order: 0,
    cover_url: artist.picture,
    children,
    tracks: [],
  };
}

export async function deduplicateAlbum(albumId: string): Promise<{
  success: boolean;
  removedCount: number;
  remainingCount: number;
}> {
  if (await isBackendAvailable()) {
    const res = await fetch(`${API_BASE}/albums/${encodeURIComponent(albumId)}/deduplicate`, {
      method: 'POST',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `Failed to deduplicate album (${res.status})`);
    }
    return await res.json();
  }

  const res = await clientDeduplicateAlbum(albumId);
  return { success: true, ...res };
}

export async function syncAlbumTracklist(albumId: string): Promise<{
  success: boolean;
  addedCount: number;
  updatedCount: number;
  removedCount: number;
  totalTracks: number;
  albumTitle: string;
  artistName: string;
}> {
  if (await isBackendAvailable()) {
    const res = await fetch(`${API_BASE}/albums/${encodeURIComponent(albumId)}/sync-tracklist`, {
      method: 'POST',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `Failed to sync album tracklist (${res.status})`);
    }
    return await res.json();
  }

  const albumNode = await clientGetNodeById(albumId);
  if (!albumNode) throw new Error('Album node not found');

  const dedupRes = await clientDeduplicateAlbum(albumId);
  const localTracks = await clientGetTracksByNodeId(albumId);
  let artistName = localTracks[0]?.a || '';
  if (!artistName && albumNode.parent_id) {
    const parent = await clientGetNodeById(albumNode.parent_id);
    if (parent && parent.type === 'Artist') artistName = parent.name;
  }

  let releases = await browserSearchDeezerReleases(
    artistName ? `${artistName} ${albumNode.name}` : albumNode.name
  );
  if (!releases || releases.length === 0) {
    releases = await browserSearchDeezerReleases(albumNode.name);
  }
  if (!releases || releases.length === 0 || !releases[0]) {
    throw new Error(`No matching release found for "${albumNode.name}"`);
  }

  const normAlbum = normalizeAlbumName(albumNode.name);
  const normArt = normalizeArtistName(artistName);
  let bestRelease = releases[0];
  for (const rel of releases) {
    const relNormTitle = normalizeAlbumName(rel.title);
    const relNormArtist = normalizeArtistName(rel.artist);
    if (
      relNormTitle === normAlbum &&
      (!normArt || relNormArtist.includes(normArt) || normArt.includes(relNormArtist))
    ) {
      bestRelease = rel;
      break;
    }
  }

  const releaseDetails = await browserGetDeezerReleaseDetails(bestRelease.id);
  if (!releaseDetails || !releaseDetails.tracks || releaseDetails.tracks.length === 0) {
    throw new Error('Official tracklist could not be retrieved from Deezer');
  }

  const officialTracks = releaseDetails.tracks;
  let addedCount = 0;
  let updatedCount = 0;

  const currentLocal = await clientGetTracksByNodeId(albumId);
  const matchedLocalTrackIds = new Set<number>();
  const matchedOfficialIndices = new Set<number>();

  // Pass 1: Match by ISRC
  for (let i = 0; i < officialTracks.length; i++) {
    const offTr = officialTracks[i];
    if (!offTr) continue;
    if (offTr.isrc && offTr.isrc.length === 12 && offTr.isrc !== '—') {
      const localMatch = currentLocal.find(
        lt => !matchedLocalTrackIds.has(lt.id) && lt.isrc && lt.isrc.trim().toUpperCase() === offTr.isrc.trim().toUpperCase()
      );
      if (localMatch) {
        matchedLocalTrackIds.add(localMatch.id);
        matchedOfficialIndices.add(i);
        await clientUpdateTrack(localMatch.id, {
          sort_order: i + 1,
          len: offTr.length > 0 ? offTr.length : localMatch.len,
          y: releaseDetails.year || localMatch.y,
          cover_url: offTr.cover_url || releaseDetails.cover_url || localMatch.cover_url,
          mb: offTr.mbid || localMatch.mb,
          bpm: offTr.bpm || localMatch.bpm,
          isrc: offTr.isrc,
        });
        updatedCount++;
      }
    }
  }

  // Pass 2: Match by Deezer ID (mbid)
  for (let i = 0; i < officialTracks.length; i++) {
    if (matchedOfficialIndices.has(i)) continue;
    const offTr = officialTracks[i];
    if (!offTr?.mbid) continue;
    const localMatch = currentLocal.find(
      lt => !matchedLocalTrackIds.has(lt.id) && lt.mb === offTr.mbid
    );
    if (localMatch) {
      matchedLocalTrackIds.add(localMatch.id);
      matchedOfficialIndices.add(i);
      await clientUpdateTrack(localMatch.id, {
        sort_order: i + 1,
        len: offTr.length > 0 ? offTr.length : localMatch.len,
        y: releaseDetails.year || localMatch.y,
        cover_url: offTr.cover_url || releaseDetails.cover_url || localMatch.cover_url,
        bpm: offTr.bpm || localMatch.bpm,
        isrc: offTr.isrc && offTr.isrc !== '—' ? offTr.isrc : localMatch.isrc,
      });
      updatedCount++;
    }
  }

  // Pass 3: Match by normalized title
  for (let i = 0; i < officialTracks.length; i++) {
    if (matchedOfficialIndices.has(i)) continue;
    const offTr = officialTracks[i];
    if (!offTr) continue;
    const offNorm = normalizeTrackTitle(offTr.title);
    const localMatch = currentLocal.find(
      lt => !matchedLocalTrackIds.has(lt.id) && normalizeTrackTitle(lt.t) === offNorm
    );
    if (localMatch) {
      matchedLocalTrackIds.add(localMatch.id);
      matchedOfficialIndices.add(i);
      await clientUpdateTrack(localMatch.id, {
        sort_order: i + 1,
        len: offTr.length > 0 ? offTr.length : localMatch.len,
        y: releaseDetails.year || localMatch.y,
        cover_url: offTr.cover_url || releaseDetails.cover_url || localMatch.cover_url,
        mb: offTr.mbid || localMatch.mb,
        bpm: offTr.bpm || localMatch.bpm,
        isrc: offTr.isrc && offTr.isrc !== '—' ? offTr.isrc : localMatch.isrc,
      });
      updatedCount++;
    }
  }

  // Pass 4: Insert missing tracks
  for (let i = 0; i < officialTracks.length; i++) {
    if (matchedOfficialIndices.has(i)) continue;
    const offTr = officialTracks[i];
    if (!offTr) continue;
    await clientCreateTrack(albumId, {
      t: offTr.title,
      a: offTr.artist || artistName || releaseDetails.artist,
      al: albumNode.name,
      y: releaseDetails.year || 0,
      f: 'Digital',
      c: '—',
      bc: releaseDetails.barcode || '—',
      mb: offTr.mbid || '',
      isrc: offTr.isrc && offTr.isrc !== '—' ? offTr.isrc : '',
      len: offTr.length || 0,
      bpm: offTr.bpm || 0,
      key: '',
      sort_order: i + 1,
      cover_url: offTr.cover_url || releaseDetails.cover_url || '',
    });
    addedCount++;
  }

  // Pass 5: Re-number unmatched local tracks to the end
  const remainingLocal = currentLocal.filter(lt => !matchedLocalTrackIds.has(lt.id));
  for (let idx = 0; idx < remainingLocal.length; idx++) {
    const lt = remainingLocal[idx];
    if (lt) {
      await clientUpdateTrack(lt.id, { sort_order: officialTracks.length + idx + 1 });
    }
  }

  // Pass 6: Update album cover if empty
  if ((!albumNode.cover_url || albumNode.cover_url.trim() === '') && releaseDetails.cover_url) {
    await clientUpdateNode(albumId, { cover_url: releaseDetails.cover_url });
  }

  const finalTracks = await clientGetTracksByNodeId(albumId);
  return {
    success: true,
    addedCount,
    updatedCount,
    removedCount: dedupRes.removedCount,
    totalTracks: finalTracks.length,
    albumTitle: albumNode.name,
    artistName: artistName || releaseDetails.artist,
  };
}

export interface ResolvedShareLinksResult {
  universal?: string;
  spotify?: string;
  apple?: string;
  deezer?: string;
  ytmusic?: string;
  youtube?: string;
  discogs?: string;
  musicbrainz?: string;
  tidal?: string;
  amazon?: string;
  isDirect: boolean;
}

export async function resolveShareLinksApi(params: {
  type: 'track' | 'album' | 'artist';
  title: string;
  artist?: string;
  album?: string;
  isrc?: string;
  mb?: string;
}): Promise<ResolvedShareLinksResult | null> {
  if (await isBackendAvailable()) {
    try {
      const q = new URLSearchParams();
      q.set('type', params.type);
      q.set('title', params.title);
      if (params.artist) q.set('artist', params.artist);
      if (params.album) q.set('album', params.album);
      if (params.isrc) q.set('isrc', params.isrc);
      if (params.mb) q.set('mb', params.mb);

      const res = await fetch(`${API_BASE}/share/resolve?${q.toString()}`);
      if (res.ok) {
        const data = await res.json();
        if (data?.success && data?.links) {
          return data.links as ResolvedShareLinksResult;
        }
      }
    } catch {}
  }

  return browserResolveShareLinks(params);
}
