export interface Track {
  id: number;
  node_id: string;
  t: string; // title
  a: string; // artist
  al: string; // album
  y: number; // year
  f: string; // format
  c: string; // catalog no
  bc: string; // barcode
  mb: string; // MBID
  isrc: string; // ISRC
  len: number; // length in seconds
  bpm: number; // BPM
  key: string; // musical key
  sort_order: number;
  cover_url?: string;
}

export interface LibraryNode {
  id: string;
  parent_id: string | null;
  type: string; // 'Folder' | 'Label' | 'Artist' | 'Album' | 'Playlist' | 'Genre' | 'Section' | 'Era' | custom
  name: string;
  sort_order: number;
  cover_url?: string;
  category?: string;
  children: LibraryNode[];
  tracks: Track[];
}

export type ColumnKey =
  | 'track_no'
  | 'title'
  | 'artist'
  | 'album'
  | 'year'
  | 'format'
  | 'cat'
  | 'bc'
  | 'mbid'
  | 'isrc'
  | 'len'
  | 'bpm'
  | 'key';

export interface ColumnDef {
  key: ColumnKey;
  label: string;
  isMono?: boolean;
  isOptional?: boolean;
}

export interface MbReleaseSummary {
  id: string;
  title: string;
  artist: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  country: string;
  track_count: number;
  label: string;
}

export interface DiscogsReleaseSummary {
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
}

export interface DiscogsStatus {
  hasToken: boolean;
  tokenPreview?: string;
}

export type SearchProvider = 'hybrid' | 'discogs' | 'deezer' | 'musicbrainz';

export interface UnifiedArtistSummary {
  source: 'discogs' | 'deezer' | 'musicbrainz';
  id: string | number;
  name: string;
  thumb: string;
  nb_album?: number;
}

export interface UnifiedReleaseSummary {
  source: 'discogs' | 'deezer' | 'musicbrainz';
  id: string | number;
  title: string;
  artist: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  country: string;
  label: string;
  thumb: string;
  track_count?: number;
}

export interface ReleaseVersion {
  source: 'discogs' | 'deezer' | 'musicbrainz';
  id: string | number;
  title: string;
  artist: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  country: string;
  label: string;
  thumb: string;
  track_count?: number;
  badgeLabel: string;
}

export interface GroupedAlbum {
  id: string;
  title: string;
  artist: string;
  thumb: string;
  originalYear: number;
  primaryFormat: string;
  sources: ('discogs' | 'deezer' | 'musicbrainz')[];
  versions: ReleaseVersion[];
}

export interface UnifiedTrackSummary {
  id: number | string;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover: string;
  preview: string;
  isrc?: string;
  source?: 'deezer' | 'discogs' | 'musicbrainz';
}

export interface HybridSearchResponse {
  artists: UnifiedArtistSummary[];
  albums?: GroupedAlbum[];
  tracks?: UnifiedTrackSummary[];
  releases: UnifiedReleaseSummary[];
  discogsConfigured: boolean;
  discogsLoading?: boolean;
  phase?: 'fast' | 'discogs' | 'done';
  counts?: {
    artists: number;
    albums?: number;
    tracks?: number;
    totalVersions?: number;
    deezerCount?: number;
    discogsCount?: number;
    discogsReleases?: number;
    deezerReleases?: number;
  };
}

export interface ClipboardState {
  operation: 'copy' | 'cut';
  type: 'tracks' | 'nodes';
  trackIds?: number[];
  nodeIds?: string[];
  count: number;
  label: string;
}

export interface DeezerUser {
  id: number;
  name: string;
  email?: string;
  isSubscriber: boolean;
  subscriptionType: string;
  picture?: string;
}

export interface DeezerSession {
  isLinked: boolean;
  arl?: string;
  user?: DeezerUser;
  linkedAt?: string;
}

/**
 * Legacy id of the old "System" root folder. It no longer exists: system items are
 * rendered in a fixed strip above the category list (Discord-style). Kept only so
 * stale references (old DBs, backups) can be filtered out / cleaned up.
 */
export const SYSTEM_FOLDER_ID = 'system';
export const SYSTEM_FOLDER_NAME = 'System';

export const SYSTEM_RECENTLY_PLAYED_ID = 'system_deezer_recently_played';
export const SYSTEM_RECENTLY_PLAYED_NAME = 'Recently Played';

/**
 * Ordered list of system items shown in the fixed strip at the top of the Library
 * Drawer, above categories. Add new system items (smart crates, etc.) here.
 */
export const SYSTEM_ITEM_IDS: readonly string[] = [SYSTEM_RECENTLY_PLAYED_ID];

export function isSystemNode(id?: string | null): boolean {
  return !!id && (id === SYSTEM_FOLDER_ID || SYSTEM_ITEM_IDS.includes(id));
}
