import {
  db,
  initDb,
  getFullTree,
  createNode,
  updateNode,
  deleteNode,
  createTrack,
  updateTrack,
  deleteTrack,
  deleteTracksBatch,
  moveTracksBatch,
  pasteItems,
  exportLibrary,
  importLibrary,
  getSetting,
  setSetting,
  getAllTracks,
  getTrackById,
} from './db';
import {
  executeFastSearch,
  executeEnrichedSearch,
  executeHybridSearch,
} from './search';
import {
  searchMusicBrainzReleases,
  getMusicBrainzReleaseDetails,
} from './musicbrainz';
import {
  isDiscogsConfigured,
  searchDiscogsReleases,
  searchDiscogsArtists,
  getDiscogsReleaseDetails,
  getDiscogsBiggerArtwork,
  getDiscogsArtistReleases,
} from './discogs';
import {
  searchDeezerReleases,
  searchDeezerArtists,
  searchDeezerTracks,
  getDeezerReleaseDetails,
  getDeezerArtistDetails,
  lookupIsrc,
  lookupFullTrackMetadata,
  getArtistSuggestedProjects,
  validateDeezerArl,
  resolveDeezerTrackId,
  getDecryptedTrackStream,
  SYSTEM_RECENTLY_PLAYED_ID,
  SYSTEM_RECENTLY_PLAYED_NAME,
  fetchDeezerRecentlyPlayed,
  type DeezerRecentlyPlayedTrack,
} from './deezer';
import { getArtistProfile } from './artistProfile';
import { deduplicateAlbumNode, syncAlbumTracklist } from './albumSync';
import { planRecentlyPlayedMerge } from './recentlyPlayed';
import { resolveShareLinks } from './shareResolve';

export const SYSTEM_FOLDER_ID = 'system';
export const SYSTEM_FOLDER_NAME = 'System';

initDb();

const RECENTLY_PLAYED_DEFAULT_COVER = 'https://e-cdns-images.dzcdn.net/images/common/favicon/favicon-32x32.png';

/**
 * System items (Recently Played, …) are root nodes rendered in a fixed strip at the top of the
 * Library Drawer. Make sure they exist and stay at the root. (The old 'System' folder is gone —
 * see migration 005.)
 */
function ensureSystemItems() {
  const rp = db.query('SELECT id, parent_id, category FROM nodes WHERE id = ?').get(SYSTEM_RECENTLY_PLAYED_ID) as any;
  if (!rp) {
    createNode({
      id: SYSTEM_RECENTLY_PLAYED_ID,
      parent_id: null,
      type: 'Folder',
      name: SYSTEM_RECENTLY_PLAYED_NAME,
      sort_order: -999,
      cover_url: RECENTLY_PLAYED_DEFAULT_COVER,
    });
  } else if (rp.parent_id !== null || rp.category) {
    updateNode(SYSTEM_RECENTLY_PLAYED_ID, { parent_id: null, category: null });
  }
}

ensureSystemItems();

const PORT = process.env.PORT ? parseInt(process.env.PORT, 10) : 3001;

function json(data: any, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    },
  });
}

function errorJson(message: string, status = 400) {
  return json({ error: message }, status);
}

const server = Bun.serve({
  port: PORT,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;

    if (method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization',
        },
      });
    }

    // API Routes
    try {
      // 1. Full Library Tree
      if (path === '/api/tree' && method === 'GET') {
        ensureSystemItems();
        const tree = getFullTree();
        return json(tree);
      }

      // 2. Create Node
      if (path === '/api/nodes' && method === 'POST') {
        const body = await req.json();
        if (!body.name || !body.type) {
          return errorJson('Missing name or type');
        }
        const node = createNode({
          parent_id: body.parent_id || null,
          type: body.type,
          name: body.name,
          sort_order: body.sort_order,
          cover_url: body.cover_url || '',
          category: body.category || undefined,
        });
        return json(node, 201);
      }

      // 3. Update Node: PATCH /api/nodes/:id
      const nodeMatch = path.match(/^\/api\/nodes\/([^/]+)$/);
      if (nodeMatch && method === 'PATCH') {
        const id = decodeURIComponent(nodeMatch[1]);
        const body = await req.json();
        // The system folders must remain in root library
        if (id === SYSTEM_FOLDER_ID) {
          if (body.parent_id !== undefined && body.parent_id !== null) {
            return errorJson('System folder must remain in root library', 400);
          }
          if (body.name !== undefined && body.name !== SYSTEM_FOLDER_NAME) {
            return errorJson('Cannot rename inremovable System folder', 400);
          }
        }
        if (id === SYSTEM_RECENTLY_PLAYED_ID && body.parent_id !== undefined && body.parent_id !== null) {
          return errorJson('Recently Played folder must remain in root library', 400);
        }
        if (id === SYSTEM_RECENTLY_PLAYED_ID && body.category) {
          return errorJson('System items cannot be assigned a category', 400);
        }
        updateNode(id, body);
        return json({ success: true });
      }

      // 4. Delete Node: DELETE /api/nodes/:id
      if (nodeMatch && method === 'DELETE') {
        const id = decodeURIComponent(nodeMatch[1]);
        if (id === SYSTEM_FOLDER_ID) {
          return errorJson('Cannot delete inremovable System folder', 403);
        }
        if (id === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot delete inremovable Recently Played system folder', 403);
        }
        deleteNode(id);
        return json({ success: true });
      }

      // 5. Add Track to Node: POST /api/nodes/:id/tracks
      const nodeTracksMatch = path.match(/^\/api\/nodes\/([^/]+)\/tracks$/);
      if (nodeTracksMatch && method === 'POST') {
        const nodeId = decodeURIComponent(nodeTracksMatch[1]);
        if (nodeId === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot manually add tracks to Recently Played', 403);
        }
        const body = await req.json();
        const track = createTrack({
          node_id: nodeId,
          t: body.t || body.title || 'Untitled',
          a: body.a || body.artist || 'Unknown Artist',
          al: body.al || body.album || '',
          y: body.y || body.year || 0,
          f: body.f || body.format || '',
          c: body.c || body.catalog_no || '—',
          bc: body.bc || body.barcode || '—',
          mb: body.mb || body.mbid || '—',
          isrc: body.isrc || '—',
          len: body.len || body.length || 0,
          bpm: body.bpm || 0,
          key: body.key || '',
          sort_order: body.sort_order || 0,
          cover_url: body.cover_url || '',
        });
        return json(track, 201);
      }

      // 6. Update Track: PATCH /api/tracks/:id
      const trackMatch = path.match(/^\/api\/tracks\/(\d+)$/);
      if (trackMatch && method === 'PATCH') {
        const id = parseInt(trackMatch[1], 10);
        const tr = getTrackById(id);
        if (tr?.node_id === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Tracks in Recently Played cannot be modified', 403);
        }
        const body = await req.json();
        updateTrack(id, body);
        return json({ success: true });
      }

      // 7. Delete Track: DELETE /api/tracks/:id
      if (trackMatch && method === 'DELETE') {
        const id = parseInt(trackMatch[1], 10);
        const tr = getTrackById(id);
        if (tr?.node_id === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Tracks in Recently Played cannot be deleted', 403);
        }
        deleteTrack(id);
        return json({ success: true });
      }

      // 8. Batch Delete Tracks: POST /api/tracks/batch-delete
      if (path === '/api/tracks/batch-delete' && method === 'POST') {
        const body = await req.json();
        if (!Array.isArray(body.ids)) {
          return errorJson('ids must be an array');
        }
        const safeIds = body.ids.filter((id: number) => {
          const tr = getTrackById(id);
          return tr && tr.node_id !== SYSTEM_RECENTLY_PLAYED_ID;
        });
        deleteTracksBatch(safeIds);
        return json({ success: true });
      }

      // 9. Batch Move Tracks: POST /api/tracks/batch-move
      if (path === '/api/tracks/batch-move' && method === 'POST') {
        const body = await req.json();
        if (!Array.isArray(body.ids) || !body.targetNodeId) {
          return errorJson('Missing ids or targetNodeId');
        }
        if (body.targetNodeId === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot move tracks into Recently Played', 403);
        }
        const safeIds = body.ids.filter((id: number) => {
          const tr = getTrackById(id);
          return tr && tr.node_id !== SYSTEM_RECENTLY_PLAYED_ID;
        });
        moveTracksBatch(safeIds, body.targetNodeId);
        return json({ success: true });
      }

      // 9a. Copy & Paste Items: POST /api/items/paste
      if (path === '/api/items/paste' && method === 'POST') {
        const body = await req.json();
        const { targetNodeId, trackIds, nodeIds, operation = 'copy' } = body;
        if (!targetNodeId) {
          return errorJson('Missing targetNodeId');
        }
        if (targetNodeId === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot paste items into Recently Played', 403);
        }
        const result = pasteItems({
          targetNodeId,
          trackIds: Array.isArray(trackIds) ? trackIds : [],
          nodeIds: Array.isArray(nodeIds) ? nodeIds : [],
          operation: operation === 'cut' ? 'cut' : 'copy',
        });
        return json({ success: true, ...result });
      }

      // 9b. Enrich Single Track ISRC: POST /api/tracks/:id/enrich-isrc
      const enrichSingleMatch = path.match(/^\/api\/tracks\/(\d+)\/enrich-isrc$/);
      if (enrichSingleMatch && method === 'POST') {
        const id = parseInt(enrichSingleMatch[1], 10);
        const tr = getTrackById(id);
        if (!tr) return errorJson('Track not found', 404);
        if (tr.node_id === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot modify tracks in Recently Played', 403);
        }

        const isrc = await lookupIsrc(tr.artist, tr.title);
        if (isrc && isrc !== '—') {
          updateTrack(id, { isrc });
          return json({ success: true, id, isrc, updated: true });
        }
        return json({ success: true, id, isrc: tr.isrc || '—', updated: false });
      }

      // 9b-2. Fix All Metadata for Track: POST /api/tracks/:id/fix-metadata
      const fixMetaMatch = path.match(/^\/api\/tracks\/(\d+)\/fix-metadata$/);
      if (fixMetaMatch && method === 'POST') {
        const id = parseInt(fixMetaMatch[1], 10);
        const tr = getTrackById(id);
        if (!tr) return errorJson('Track not found', 404);
        if (tr.node_id === SYSTEM_RECENTLY_PLAYED_ID) {
          return errorJson('Cannot modify tracks in Recently Played', 403);
        }

        const meta = await lookupFullTrackMetadata(tr.artist, tr.title, tr.album);
        if (!meta) {
          return json({ success: false, error: 'No catalog metadata found', id });
        }

        const updates: any = {};
        if (meta.year && (!tr.year || tr.year === 0)) updates.year = meta.year;
        if (meta.album && (!tr.album || tr.album === '—' || tr.album === 'Unassigned')) updates.album = meta.album;
        if (meta.isrc && (!tr.isrc || tr.isrc === '—')) updates.isrc = meta.isrc;
        if (meta.bpm && (!tr.bpm || tr.bpm === 0)) updates.bpm = meta.bpm;
        if (meta.duration && (!tr.length || tr.length === 0)) updates.length = meta.duration;
        if (meta.barcode && (!tr.barcode || tr.barcode === '—')) updates.barcode = meta.barcode;
        if (meta.cover_url && (!tr.cover_url || tr.cover_url.trim() === '')) updates.cover_url = meta.cover_url;
        if (meta.format && (!tr.format || tr.format === '—')) updates.format = meta.format;
        if (meta.deezerId && (!tr.mbid || tr.mbid === '—')) updates.mbid = `deezer-${meta.deezerId}`;

        if (Object.keys(updates).length > 0) {
          updateTrack(id, updates);
        }

        const updatedTrack = getTrackById(id);
        return json({
          success: true,
          id,
          updatedFields: Object.keys(updates),
          track: updatedTrack,
        });
      }

      // 9c. Batch Enrich Missing ISRCs: POST /api/tracks/enrich-isrc
      if (path === '/api/tracks/enrich-isrc' && method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const trackIds: number[] | undefined = body.trackIds;

        const allTracks = getAllTracks();
        const targets = trackIds && Array.isArray(trackIds)
          ? allTracks.filter(t => trackIds.includes(t.id) && (!t.isrc || t.isrc === '—'))
          : allTracks.filter(t => !t.isrc || t.isrc === '—');

        let updatedCount = 0;
        const results: { id: number; title: string; isrc: string }[] = [];

        // Concurrency-limited enrichment in chunks of 5
        const CHUNK_SIZE = 5;
        for (let i = 0; i < targets.length; i += CHUNK_SIZE) {
          const chunk = targets.slice(i, i + CHUNK_SIZE);
          await Promise.all(
            chunk.map(async tr => {
              try {
                const isrc = await lookupIsrc(tr.artist, tr.title);
                if (isrc && isrc !== '—') {
                  updateTrack(tr.id, { isrc });
                  updatedCount++;
                  results.push({ id: tr.id, title: tr.title, isrc });
                }
              } catch {}
            })
          );
        }

        return json({
          success: true,
          totalProcessed: targets.length,
          updatedCount,
          results,
          tree: getFullTree(),
        });
      }

      // 10a. Progressive Streaming Music Search (SSE): GET /api/search/stream?q=...
      if (path === '/api/search/stream' && method === 'GET') {
        const query = (url.searchParams.get('q') || '').trim();
        const discogsEnabled = isDiscogsConfigured();

        if (!query) {
          return new Response('event: done\ndata: {}\n\n', {
            headers: {
              'Content-Type': 'text/event-stream; charset=utf-8',
              'Cache-Control': 'no-cache, no-transform',
              'Connection': 'keep-alive',
            },
          });
        }

        const encoder = new TextEncoder();
        const stream = new ReadableStream({
          async start(controller) {
            let isAborted = false;
            req.signal.addEventListener('abort', () => {
              isAborted = true;
            });

            const sendEvent = (event: string, data: any) => {
              if (isAborted) return;
              try {
                controller.enqueue(encoder.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`));
              } catch {}
            };

            // Tier 1: Fast Phase (Deezer releases, artists, & tracks in ~50ms, grouped into canonical albums)
            let fastRes: any = null;
            try {
              fastRes = await executeFastSearch(query);
              sendEvent('fast', {
                artists: fastRes.artists,
                albums: fastRes.albums,
                tracks: fastRes.tracks || [],
                counts: {
                  artists: fastRes.artists.length,
                  albums: fastRes.albums.length,
                  tracks: fastRes.tracks?.length || 0,
                  totalVersions: fastRes.albums.reduce((acc: number, a: any) => acc + a.versions.length, 0),
                  deezerCount: fastRes.deezerCount,
                  discogsCount: 0,
                },
                discogsLoading: discogsEnabled,
                discogsConfigured: discogsEnabled,
                phase: 'fast',
              });
            } catch (err: any) {
              console.warn('[Stream Search Fast Error]', err.message);
            }

            if (isAborted || !discogsEnabled) {
              sendEvent('done', { done: true });
              try { controller.close(); } catch {}
              return;
            }

            // Tier 2: Discogs & MusicBrainz Phase (merges pressings and variants into canonical album versions)
            try {
              const fullRes = await executeEnrichedSearch(
                query,
                fastRes?.rawDeezerList || [],
                fastRes?.artists || [],
                fastRes?.tracks || []
              );

              if (isAborted) return;

              sendEvent('discogs', {
                artists: fullRes.artists,
                albums: fullRes.albums,
                tracks: fullRes.tracks || [],
                counts: fullRes.counts,
                discogsLoading: false,
                discogsConfigured: true,
                phase: 'discogs',
              });
            } catch (err: any) {
              console.warn('[Stream Search Discogs Error]', err.message);
            }

            sendEvent('done', { done: true });
            try { controller.close(); } catch {}
          },
        });

        return new Response(stream, {
          headers: {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
          },
        });
      }

      // 10. Hybrid Music Search: GET /api/search/hybrid?q=...
      if (path === '/api/search/hybrid' && method === 'GET') {
        const query = (url.searchParams.get('q') || '').trim();
        const discogsEnabled = isDiscogsConfigured();

        if (!query) {
          return json({ artists: [], albums: [], releases: [], discogsConfigured: discogsEnabled });
        }

        const result = await executeHybridSearch(query);
        return json({
          artists: result.artists,
          albums: result.albums,
          tracks: result.tracks || [],
          releases: result.albums.map(a => a.versions[0]).filter(Boolean),
          counts: result.counts,
          discogsConfigured: result.discogsConfigured,
        });
      }

      // 11. Add Artist Container: POST /api/artists/import
      if (path === '/api/artists/import' && method === 'POST') {
        const body = await req.json();
        const { name, targetNodeId, thumb, cover_url } = body;
        if (!name) {
          return errorJson('Missing artist name');
        }

        const parentId = (targetNodeId && targetNodeId !== 'uncategorized' && targetNodeId !== 'root')
          ? targetNodeId
          : null;

        const newArtistNode = createNode({
          parent_id: parentId,
          type: 'Artist',
          name: name.trim(),
          cover_url: thumb || cover_url || '',
        });

        const updatedTree = getFullTree();
        return json({ success: true, destNodeId: newArtistNode.id, tree: updatedTree });
      }

      // 11c. Import Full Artist Discography: POST /api/artists/import-discography
      if (path === '/api/artists/import-discography' && method === 'POST') {
        const body = await req.json();
        const { artistNodeId, artistNodeIds, artistName } = body;

        let targetIds: string[] = [];
        if (Array.isArray(artistNodeIds) && artistNodeIds.length > 0) {
          targetIds = artistNodeIds;
        } else if (artistNodeId) {
          targetIds = [artistNodeId];
        }

        if (targetIds.length === 0) {
          return errorJson('Missing artist node id');
        }

        let totalAlbumsImported = 0;
        let totalTracksImported = 0;
        let artistsProcessed = 0;

        for (const nodeId of targetIds) {
          const artistNode = db.query('SELECT * FROM nodes WHERE id = ?').get(nodeId) as any;
          if (!artistNode) continue;

          const targetName = (artistName && targetIds.length === 1 ? artistName : artistNode.name).trim();
          if (!targetName) continue;

          artistsProcessed++;

          // 1. Fetch artist albums from Deezer
          let albumsToImport: {
            title: string;
            cover: string;
            year: number;
            tracks: { title: string; duration: number; isrc: string; preview: string }[];
          }[] = [];

          try {
            const dzArtRes = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(targetName)}&limit=1`, {
              headers: { 'User-Agent': 'FMSort/1.0.0' }
            });
            if (dzArtRes.ok) {
              const dzArtJson = await dzArtRes.json();
              const dzArtist = dzArtJson?.data?.[0];
              if (dzArtist && dzArtist.id) {
                // Update artist node cover if missing
                if (!artistNode.cover_url && (dzArtist.picture_xl || dzArtist.picture_medium || dzArtist.picture)) {
                  updateNode(artistNode.id, { cover_url: dzArtist.picture_xl || dzArtist.picture_medium || dzArtist.picture });
                }

                // Fetch artist albums (limit up to 100)
                const dzAlbumsRes = await fetch(`https://api.deezer.com/artist/${dzArtist.id}/albums?limit=100`, {
                  headers: { 'User-Agent': 'FMSort/1.0.0' }
                });
                if (dzAlbumsRes.ok) {
                  const dzAlbumsJson = await dzAlbumsRes.json();
                  const dzAlbums = Array.isArray(dzAlbumsJson?.data) ? dzAlbumsJson.data : [];

                  // Concurrently fetch tracklists in chunks of 5
                  const chunkSize = 5;
                  for (let i = 0; i < dzAlbums.length; i += chunkSize) {
                    const chunk = dzAlbums.slice(i, i + chunkSize);
                    const chunkResults = await Promise.all(
                      chunk.map(async (alb: any) => {
                        try {
                          const tRes = await fetch(`https://api.deezer.com/album/${alb.id}/tracks`, {
                            headers: { 'User-Agent': 'FMSort/1.0.0' }
                          });
                          if (!tRes.ok) return null;
                          const tJson = await tRes.json();
                          const tracks = Array.isArray(tJson?.data) ? tJson.data : [];
                          const year = alb.release_date ? parseInt(alb.release_date.slice(0, 4), 10) || 0 : 0;
                          return {
                            title: alb.title,
                            cover: alb.cover_big || alb.cover_medium || alb.cover || '',
                            year,
                            tracks: tracks.map((tr: any) => ({
                              title: tr.title,
                              duration: tr.duration || 0,
                              isrc: tr.isrc || '',
                              preview: tr.preview || '',
                            })),
                          };
                        } catch {
                          return null;
                        }
                      })
                    );
                    for (const r of chunkResults) {
                      if (r) albumsToImport.push(r);
                    }
                  }
                }
              }
            }
          } catch (err: any) {
            console.warn('[Import Discography] Deezer fetch error:', err?.message);
          }

          // 2. Discogs fallback if Deezer had 0 albums and Discogs is configured
          if (albumsToImport.length === 0 && isDiscogsConfigured()) {
            try {
              const dArtists = await searchDiscogsArtists(targetName);
              if (dArtists.length > 0) {
                const dArtist = dArtists[0];
                if (!artistNode.cover_url && dArtist.thumb) {
                  updateNode(artistNode.id, { cover_url: dArtist.thumb });
                }
                const dReleases = await getDiscogsArtistReleases(dArtist.id);
                for (const rel of dReleases) {
                  albumsToImport.push({
                    title: rel.title,
                    cover: rel.thumb || rel.cover_image || '',
                    year: rel.year || 0,
                    tracks: [],
                  });
                }
              }
            } catch (err: any) {
              console.warn('[Import Discography] Discogs fallback error:', err?.message);
            }
          }

          // 3. Database operations: create Album nodes under artistNode.id and populate tracks
          db.transaction(() => {
            for (const alb of albumsToImport) {
              if (!alb.title) continue;

              // Check if Album node already exists with same title under this artist
              let albumNode = db.query(
                'SELECT * FROM nodes WHERE parent_id = ? AND type = "Album" AND LOWER(name) = LOWER(?)'
              ).get(artistNode.id, alb.title) as any;

              if (!albumNode) {
                albumNode = createNode({
                  parent_id: artistNode.id,
                  type: 'Album',
                  name: alb.title,
                  cover_url: alb.cover || '',
                });
                totalAlbumsImported++;
              }

              for (let tIdx = 0; tIdx < alb.tracks.length; tIdx++) {
                const tr = alb.tracks[tIdx];
                const existingTrack = db.query(
                  'SELECT id FROM tracks WHERE node_id = ? AND LOWER(title) = LOWER(?)'
                ).get(albumNode.id, tr.title);

                if (!existingTrack) {
                  createTrack({
                    node_id: albumNode.id,
                    t: tr.title,
                    a: targetName,
                    al: alb.title,
                    y: alb.year || 0,
                    f: 'Digital Track',
                    c: '—',
                    cat: '—',
                    bc: '—',
                    mbid: '',
                    isrc: tr.isrc || '',
                    len: tr.duration || 0,
                    bpm: 0,
                    key: '',
                    sort_order: tIdx + 1,
                    cover_url: alb.cover || '',
                  });
                  totalTracksImported++;
                }
              }
            }
          })();
        }

        const updatedTree = getFullTree();
        return json({
          success: true,
          importedAlbums: totalAlbumsImported,
          importedTracks: totalTracksImported,
          artistsProcessed,
          tree: updatedTree,
        });
      }

      // 11b. Import single track: POST /api/tracks/import-single
      if (path === '/api/tracks/import-single' && method === 'POST') {
        const body = await req.json();
        const {
          trackId,
          title,
          artist,
          album,
          duration = 0,
          coverUrl = '',
          isrc = '',
          targetNodeId,
          createAlbumContainer = true,
        } = body;

        if (!title) {
          return errorJson('Missing track title');
        }

        const parentId = (targetNodeId && targetNodeId !== 'uncategorized' && targetNodeId !== 'root')
          ? targetNodeId
          : null;

        let destNodeId = parentId;

        if (createAlbumContainer) {
          const albumName = album || 'Singles & Releases';
          const existingAlbum = parentId
            ? (db.query('SELECT id FROM nodes WHERE parent_id = ? AND type = "Album" AND LOWER(name) = LOWER(?)').get(parentId, albumName) as any)
            : (db.query('SELECT id FROM nodes WHERE parent_id IS NULL AND type = "Album" AND LOWER(name) = LOWER(?)').get(albumName) as any);

          if (existingAlbum) {
            destNodeId = existingAlbum.id;
          } else {
            const newAlbum = createNode({
              parent_id: parentId,
              type: 'Album',
              name: albumName,
              cover_url: coverUrl || '',
            });
            destNodeId = newAlbum.id;
          }
        } else if (!destNodeId) {
          let uncat = db.query('SELECT id FROM nodes WHERE parent_id IS NULL AND LOWER(name) = "uncategorized"').get() as any;
          if (!uncat) {
            uncat = createNode({ parent_id: null, type: 'Folder', name: 'Uncategorized', cover_url: '' });
          }
          destNodeId = uncat.id;
        }

        const newTrack = createTrack({
          node_id: destNodeId,
          t: title,
          a: artist || 'Unknown Artist',
          al: album || 'Singles & Releases',
          y: 0,
          f: 'Digital Track',
          c: '—',
          bc: '—',
          mb: trackId ? `deezer-${trackId}` : '',
          isrc: isrc || '—',
          len: duration || 0,
          bpm: 0,
          key: '',
          cover_url: coverUrl || '',
        });

        return json({
          success: true,
          track: newTrack,
          destNodeId,
          tree: getFullTree(),
        });
      }

      // 10b. Discover Search: GET /api/discover/search?q=...
      if (path === '/api/discover/search' && method === 'GET') {
        const query = (url.searchParams.get('q') || '').trim();
        if (!query) {
          return json({ artists: [], albums: [], tracks: [] });
        }
        try {
          const [artists, albums, tracks] = await Promise.all([
            searchDeezerArtists(query).catch(err => {
              console.warn('[Discover searchDeezerArtists error]', err);
              return [];
            }),
            searchDeezerReleases(query).catch(err => {
              console.warn('[Discover searchDeezerReleases error]', err);
              return [];
            }),
            searchDeezerTracks(query).catch(err => {
              console.warn('[Discover searchDeezerTracks error]', err);
              return [];
            }),
          ]);
          return json({ artists, albums, tracks });
        } catch (err: any) {
          console.warn('[Discover search error]', err);
          return json({ artists: [], albums: [], tracks: [] });
        }
      }

      // 10c. Discover Artist Details: GET /api/discover/artist/:id
      const discoverArtistMatch = path.match(/^\/api\/discover\/artist\/(\d+)$/);
      if (discoverArtistMatch && method === 'GET') {
        const id = discoverArtistMatch[1];
        try {
          const details = await getDeezerArtistDetails(id);
          return json(details);
        } catch (err: any) {
          return errorJson(err?.message || 'Failed to fetch artist details', 500);
        }
      }

      // 11. Deezer Search: GET /api/deezer/search?q=...
      if (path === '/api/deezer/search' && method === 'GET') {
        const query = url.searchParams.get('q') || '';
        const results = await searchDeezerReleases(query);
        return json(results);
      }

      // 12. Deezer Album Details: GET /api/deezer/album/:id
      const deezerAlbumMatch = path.match(/^\/api\/deezer\/album\/(\d+)$/);
      if (deezerAlbumMatch && method === 'GET') {
        const id = parseInt(deezerAlbumMatch[1], 10);
        const details = await getDeezerReleaseDetails(id);
        return json(details);
      }

      // 12b. Artist Suggested Projects: GET /api/artists/suggestions?name=...
      if (path === '/api/artists/suggestions' && method === 'GET') {
        const name = (url.searchParams.get('name') || '').trim();
        if (!name) return json({ artist: '', projects: [] });
        const projects = await getArtistSuggestedProjects(name);
        return json({ artist: name, projects });
      }

      // 12c. Artist Profile & Information: GET /api/artists/profile?name=...
      if (path === '/api/artists/profile' && method === 'GET') {
        const name = (url.searchParams.get('name') || '').trim();
        if (!name) return json({ name: '', genres: [], socials: [] });
        const profile = await getArtistProfile(name);
        return json(profile);
      }

      // 12d. Deezer Subscriber ARL Link: POST /api/deezer/link-arl
      if (path === '/api/deezer/link-arl' && method === 'POST') {
        const body = await req.json().catch(() => ({}));
        const arl = body?.arl || '';
        const result = await validateDeezerArl(arl);
        return json(result);
      }

      // 12dd. Deezer Sync Recently Played: POST /api/deezer/sync-recently-played
      if (path === '/api/deezer/sync-recently-played' && method === 'POST') {
        const body = await req.json().catch(() => ({}));
        let arl = body?.arl || url.searchParams.get('arl') || req.headers.get('x-deezer-arl') || '';
        if (!arl) {
          const auth = req.headers.get('authorization') || '';
          if (auth.startsWith('Bearer ')) arl = auth.replace('Bearer ', '').trim();
        }

        if (!arl) {
          return errorJson('Missing Deezer subscriber ARL cookie', 400);
        }

        try {
          // 1. Ensure system Recently Played folder exists in root library FIRST
          ensureSystemItems();

          // 2. Fetch Deezer's current history window (newest first)
          let tracks: DeezerRecentlyPlayedTrack[] = [];
          const forceSync = Boolean(body?.force || url.searchParams.get('force') === 'true');
          try {
            tracks = await fetchDeezerRecentlyPlayed(arl, forceSync);
          } catch (fetchErr: any) {
            console.warn('[Sync Recently Played fetch error]', fetchErr?.message);
            return json({
              success: false,
              count: 0,
              error: fetchErr?.message || 'Failed to fetch recently played tracks from Deezer',
            }, 400);
          }

          // 3. Append-only merge: prepend plays that are new since the last sync. Existing rows are
          //    never deleted or replaced, and replays of the same track are kept as separate rows.
          const existingRows = db.query(
            'SELECT id, mbid, played_at, sort_order FROM tracks WHERE node_id = ? ORDER BY sort_order ASC, id ASC'
          ).all(SYSTEM_RECENTLY_PLAYED_ID) as { id: number; mbid: string; played_at: number | null; sort_order: number }[];

          const fetchedPlays = tracks.map(t => ({ ...t, key: `deezer-${t.deezerId}` }));
          const plan = planRecentlyPlayedMerge(
            fetchedPlays,
            existingRows.map(r => ({ key: r.mbid, playedAt: r.played_at })),
          );

          if (plan.toInsert.length > 0 || plan.dropLegacyIndexes.length > 0) {
            db.transaction(() => {
              for (const idx of plan.dropLegacyIndexes) {
                const row = existingRows[idx];
                if (row) db.prepare('DELETE FROM tracks WHERE id = ?').run(row.id);
              }
              const keptRows = existingRows.filter((_, i) => !plan.dropLegacyIndexes.includes(i));
              const minSort = keptRows.length > 0 ? keptRows[0]!.sort_order : 0;
              const insertCount = plan.toInsert.length;
              plan.toInsert.forEach((t, i) => {
                const created = createTrack({
                  node_id: SYSTEM_RECENTLY_PLAYED_ID,
                  t: t.title,
                  a: t.artist,
                  al: t.album,
                  y: t.year || 0,
                  f: 'Digital Track',
                  c: '—',
                  bc: '—',
                  mb: t.key,
                  isrc: t.isrc || '—',
                  len: t.length || 0,
                  bpm: 0,
                  key: '',
                  // Newest play gets the lowest sort_order so the crate reads newest → oldest
                  sort_order: minSort - insertCount + i,
                  cover_url: t.coverUrl || '',
                });
                db.prepare('UPDATE tracks SET played_at = ? WHERE id = ?').run(t.playedAt ?? 0, created.id);
              });
            })();

            if (tracks[0]?.coverUrl) {
              updateNode(SYSTEM_RECENTLY_PLAYED_ID, { cover_url: tracks[0].coverUrl });
            }
          }

          const totalRow = db.query('SELECT COUNT(*) AS n FROM tracks WHERE node_id = ?').get(SYSTEM_RECENTLY_PLAYED_ID) as { n: number };
          const added = plan.toInsert.length - plan.dropLegacyIndexes.length;
          console.log(`[Sync Recently Played] fetched ${tracks.length}, inserted ${plan.toInsert.length}, replaced ${plan.dropLegacyIndexes.length} legacy rows, total ${totalRow.n}`);

          return json({
            success: true,
            count: Math.max(0, added),
            total: totalRow.n,
            message: tracks.length === 0
              ? 'No recently played tracks found on Deezer account'
              : added <= 0
                ? 'Recently played is up to date (no new plays)'
                : undefined,
            nodeId: SYSTEM_RECENTLY_PLAYED_ID,
            tree: getFullTree(),
          });
        } catch (err: any) {
          console.warn('[Sync Recently Played error]', err?.message);
          return errorJson(err?.message || 'Failed to sync Deezer recently played tracks', 500);
        }
      }

      // 12e. Deezer Track Resolve: GET /api/deezer/resolve?title=...&artist=...&isrc=...&trackId=...
      if (path === '/api/deezer/resolve' && method === 'GET') {
        const title = url.searchParams.get('title') || '';
        const artist = url.searchParams.get('artist') || '';
        const isrc = url.searchParams.get('isrc') || '';
        const trackDbId = url.searchParams.get('trackId') || '';
        const trackId = await resolveDeezerTrackId(title, artist, isrc);

        // Persist resolved Deezer track ID to database track record if trackDbId was provided
        if (trackId && trackDbId) {
          try {
            updateTrack(Number(trackDbId), { mbid: `deezer-${trackId}` });
          } catch (dbErr: any) {
            console.warn(`[Resolve DB persist error]`, dbErr?.message);
          }
        }

        return json({ trackId });
      }

      // 12ee. Share Direct Links Resolution: GET /api/share/resolve?type=...&title=...&artist=...&album=...&isrc=...&mb=...
      if (path === '/api/share/resolve' && method === 'GET') {
        const type = (url.searchParams.get('type') || 'track') as 'track' | 'album' | 'artist';
        const title = url.searchParams.get('title') || '';
        const artist = url.searchParams.get('artist') || '';
        const album = url.searchParams.get('album') || '';
        const isrc = url.searchParams.get('isrc') || '';
        const mb = url.searchParams.get('mb') || '';

        if (!title.trim()) {
          return json({ success: false, error: 'Missing title' }, 400);
        }

        const links = await resolveShareLinks({
          type,
          title,
          artist,
          album,
          isrc,
          mb,
        });

        return json({ success: true, links });
      }

      // 12f. Deezer Decrypted Audio Stream: GET /api/deezer/stream/:id (or /api/deezer/stream/resolve)
      const deezerStreamMatch = path.match(/^\/api\/deezer\/stream\/(resolve|\d+|deezer-\d+)$/);
      if (deezerStreamMatch && (method === 'GET' || method === 'HEAD')) {
        let rawId = deezerStreamMatch[1];
        let arl = url.searchParams.get('arl') || req.headers.get('x-deezer-arl') || '';
        if (!arl) {
          const authHeader = req.headers.get('authorization') || '';
          if (authHeader.startsWith('Bearer ')) arl = authHeader.replace('Bearer ', '').trim();
        }

        if (rawId === 'resolve') {
          const title = url.searchParams.get('title') || '';
          const artist = url.searchParams.get('artist') || '';
          const isrc = url.searchParams.get('isrc') || '';
          const resolved = await resolveDeezerTrackId(title, artist, isrc);
          if (!resolved) {
            return errorJson('Could not resolve track on Deezer', 404);
          }
          rawId = String(resolved);
        }

        const range = req.headers.get('range');
        const isNonZeroRange = range && !range.startsWith('bytes=0-');
        console.log(`[Stream Req] rawId=${rawId}, hasArl=${Boolean(arl)}, range=${range || 'none'}`);

        try {
          const trackId = rawId.replace(/^deezer-/, '');
          const t0 = Date.now();
          const audioResult = await getDecryptedTrackStream(trackId, arl, { preferBuffer: Boolean(isNonZeroRange) });
          const total = audioResult.total || (audioResult.buffer ? audioResult.buffer.length : 0);
          const mime = audioResult.mime;
          console.log(`[Stream Ready] ID #${trackId} in ${Date.now() - t0}ms, mode: ${audioResult.stream ? 'LIVE_STREAM' : 'BUFFER'}, size: ${total} bytes, mime: ${mime}`);

          if (method === 'HEAD') {
            return new Response(null, {
              status: 200,
              headers: {
                'Accept-Ranges': 'bytes',
                'Content-Length': String(total),
                'Content-Type': mime,
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
              },
            });
          }

          // Case A: Full in-memory Buffer available (instant seeking support)
          if (audioResult.buffer) {
            const buffer = audioResult.buffer;
            if (range) {
              const parts = range.replace(/bytes=/, '').split('-');
              const start = parseInt(parts[0], 10);
              const end = parts[1] ? parseInt(parts[1], 10) : total - 1;
              if (start >= total || end >= total) {
                return new Response(null, {
                  status: 416,
                  headers: {
                    'Content-Range': `bytes */${total}`,
                    'Access-Control-Allow-Origin': '*',
                    'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                  },
                });
              }
              const chunk = buffer.subarray(start, end + 1);
              return new Response(chunk, {
                status: 206,
                headers: {
                  'Content-Range': `bytes ${start}-${end}/${total}`,
                  'Accept-Ranges': 'bytes',
                  'Content-Length': String(chunk.length),
                  'Content-Type': mime,
                  'Access-Control-Allow-Origin': '*',
                  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                },
              });
            }

            return new Response(buffer, {
              status: 200,
              headers: {
                'Accept-Ranges': 'bytes',
                'Content-Length': String(total),
                'Content-Type': mime,
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
              },
            });
          }

          // Case B: Ultra-fast live stream (sub-second cold start)
          if (audioResult.stream) {
            if (range && range.startsWith('bytes=0-')) {
              return new Response(audioResult.stream, {
                status: 206,
                headers: {
                  'Content-Range': `bytes 0-${total - 1}/${total}`,
                  'Accept-Ranges': 'bytes',
                  'Content-Length': String(total),
                  'Content-Type': mime,
                  'Access-Control-Allow-Origin': '*',
                  'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
                },
              });
            }

            return new Response(audioResult.stream, {
              status: 200,
              headers: {
                'Accept-Ranges': 'bytes',
                'Content-Length': String(total),
                'Content-Type': mime,
                'Access-Control-Allow-Origin': '*',
                'Access-Control-Expose-Headers': 'Content-Range, Content-Length, Accept-Ranges',
              },
            });
          }

          return errorJson('Failed to obtain audio stream', 500);
        } catch (err: any) {
          console.warn('[Deezer audio stream error]', err?.message);
          return errorJson(err?.message || 'Failed to stream audio', 500);
        }
      }

      // 12g. Deezer Track Pre-warm: GET /api/deezer/prewarm/:id
      const deezerPrewarmMatch = path.match(/^\/api\/deezer\/prewarm\/(resolve|\d+|deezer-\d+)$/);
      if (deezerPrewarmMatch && method === 'GET') {
        let rawId = deezerPrewarmMatch[1];
        let arl = url.searchParams.get('arl') || req.headers.get('x-deezer-arl') || '';
        if (!arl) {
          const authHeader = req.headers.get('authorization') || '';
          if (authHeader.startsWith('Bearer ')) arl = authHeader.replace('Bearer ', '').trim();
        }
        const trackId = rawId.replace(/^deezer-/, '');
        // Buffer track in background non-blocking
        getDecryptedTrackStream(trackId, arl, { background: true }).catch(err => {
          console.warn(`[Deezer Pre-warm ID #${trackId} error]`, err?.message);
        });
        return json({ success: true, prewarming: trackId });
      }

      // 13. Unified Universal Import: POST /api/releases/import
      if (path === '/api/releases/import' && method === 'POST') {
        const body = await req.json();
        const { source, releaseId, targetNodeId, createAlbumContainer = true, coverUrl } = body;

        if (!source || !releaseId) {
          return errorJson('Missing source or releaseId');
        }

        const parentId = (targetNodeId && targetNodeId !== 'uncategorized' && targetNodeId !== 'root')
          ? targetNodeId
          : null;

        let releaseTitle = 'Untitled Album';
        let releaseCover = coverUrl || '';
        let tracksToInsert: any[] = [];

        if (source === 'discogs') {
          const rel = await getDiscogsReleaseDetails(releaseId);
          releaseTitle = rel.title;
          if (rel.cover_url) releaseCover = rel.cover_url;
          tracksToInsert = rel.tracks.map((t, idx) => ({
            ...t,
            cover_url: t.cover_url || releaseCover,
            sort_order: idx + 1,
          }));
        } else if (source === 'deezer') {
          const rel = await getDeezerReleaseDetails(releaseId);
          releaseTitle = rel.title;
          if (rel.cover_url) releaseCover = rel.cover_url;
          tracksToInsert = rel.tracks.map((t, idx) => ({
            ...t,
            cover_url: t.cover_url || releaseCover,
            sort_order: idx + 1,
          }));
        } else if (source === 'musicbrainz') {
          const rel = await getMusicBrainzReleaseDetails(releaseId);
          releaseTitle = rel.title;
          if (rel.cover_url) releaseCover = rel.cover_url;
          tracksToInsert = rel.tracks.map((t, idx) => ({
            ...t,
            cover_url: t.cover_url || releaseCover,
            sort_order: idx + 1,
          }));
        } else {
          return errorJson(`Unknown source: ${source}`);
        }

        // Enrich missing ISRCs via Deezer fallback
        await Promise.all(
          tracksToInsert.map(async tr => {
            if (!tr.isrc || tr.isrc === '—') {
              try {
                const found = await lookupIsrc(tr.artist, tr.title);
                if (found && found !== '—') tr.isrc = found;
              } catch {}
            }
          })
        );

        let destNodeId = parentId || targetNodeId || '';
        if (createAlbumContainer) {
          const newAlbumNode = createNode({
            parent_id: parentId,
            type: 'Album',
            name: releaseTitle,
            cover_url: releaseCover,
          });
          destNodeId = newAlbumNode.id;
        }

        for (const tr of tracksToInsert) {
          createTrack({
            node_id: destNodeId,
            t: tr.title,
            a: tr.artist,
            al: tr.album,
            y: tr.year,
            f: tr.format,
            c: tr.catalog_no,
            bc: tr.barcode,
            mb: tr.mbid,
            isrc: tr.isrc,
            len: tr.length,
            bpm: tr.bpm,
            key: tr.key,
            sort_order: tr.sort_order,
            cover_url: tr.cover_url || releaseCover,
          });
        }

        const updatedTree = getFullTree();
        return json({ success: true, destNodeId, tree: updatedTree });
      }

      // 14. Discogs Status: GET /api/discogs/status
      if (path === '/api/discogs/status' && method === 'GET') {
        const configured = isDiscogsConfigured();
        return json({ hasToken: configured });
      }

      // 11. Save Discogs Token: POST /api/discogs/token
      if (path === '/api/discogs/token' && method === 'POST') {
        const body = await req.json();
        const token = (body.token || '').trim();
        if (!token) {
          return errorJson('Token cannot be empty');
        }
        setSetting('discogs_token', token);
        return json({ success: true, hasToken: true });
      }

      // 12. Discogs Search: GET /api/discogs/search?q=...
      if (path === '/api/discogs/search' && method === 'GET') {
        const query = url.searchParams.get('q') || '';
        try {
          const results = await searchDiscogsReleases(query);
          return json(results);
        } catch (err: any) {
          if (err.message && err.message.startsWith('NO_TOKEN:')) {
            return errorJson(err.message, 401);
          }
          throw err;
        }
      }

      // 12b. Discogs Bigger Artwork Lookup: GET /api/discogs/artwork?q=...&type=artist|release
      if (path === '/api/discogs/artwork' && method === 'GET') {
        const query = (url.searchParams.get('q') || '').trim();
        const type = (url.searchParams.get('type') === 'artist' ? 'artist' : 'release') as 'artist' | 'release';
        try {
          const artwork = await getDiscogsBiggerArtwork(query, type);
          return json(artwork || { cover_image: '', thumb: '' });
        } catch (err: any) {
          return json({ cover_image: '', thumb: '' });
        }
      }

      // 13. Discogs Release Details: GET /api/discogs/release/:id
      const discogsReleaseMatch = path.match(/^\/api\/discogs\/release\/([^/]+)$/);
      if (discogsReleaseMatch && method === 'GET') {
        const id = discogsReleaseMatch[1];
        const details = await getDiscogsReleaseDetails(id);
        return json(details);
      }

      // 14. Discogs Import: POST /api/discogs/import
      if (path === '/api/discogs/import' && method === 'POST') {
        const body = await req.json();
        const { releaseId, targetNodeId, createAlbumContainer = true } = body;

        if (!releaseId || !targetNodeId) {
          return errorJson('Missing releaseId or targetNodeId');
        }

        const release = await getDiscogsReleaseDetails(releaseId);

        // Enrich missing ISRCs via Deezer fallback
        await Promise.all(
          release.tracks.map(async tr => {
            if (!tr.isrc || tr.isrc === '—') {
              try {
                const found = await lookupIsrc(tr.artist, tr.title);
                if (found && found !== '—') tr.isrc = found;
              } catch {}
            }
          })
        );

        let destNodeId = targetNodeId;
        if (createAlbumContainer) {
          const newAlbumNode = createNode({
            parent_id: targetNodeId,
            type: 'Album',
            name: release.title,
          });
          destNodeId = newAlbumNode.id;
        }

        for (let i = 0; i < release.tracks.length; i++) {
          const tr = release.tracks[i];
          createTrack({
            node_id: destNodeId,
            t: tr.title,
            a: tr.artist,
            al: tr.album,
            y: tr.year,
            f: tr.format,
            c: tr.catalog_no,
            bc: tr.barcode,
            mb: tr.mbid,
            isrc: tr.isrc,
            len: tr.length,
            bpm: tr.bpm,
            key: tr.key,
            sort_order: i + 1,
          });
        }

        const updatedTree = getFullTree();
        return json({ success: true, destNodeId, tree: updatedTree });
      }

      // 15. MusicBrainz Search: GET /api/musicbrainz/search?q=...
      if (path === '/api/musicbrainz/search' && method === 'GET') {
        const query = url.searchParams.get('q') || '';
        try {
          const results = await searchMusicBrainzReleases(query);
          return json(results);
        } catch (err: any) {
          console.warn('[MusicBrainz search error]', err.message);
          return json([]);
        }
      }

      // 11. MusicBrainz Release Details: GET /api/musicbrainz/release/:mbid
      const mbReleaseMatch = path.match(/^\/api\/musicbrainz\/release\/([^/]+)$/);
      if (mbReleaseMatch && method === 'GET') {
        const mbid = mbReleaseMatch[1];
        const details = await getMusicBrainzReleaseDetails(mbid);
        return json(details);
      }

      // 12. MusicBrainz Import: POST /api/musicbrainz/import
      if (path === '/api/musicbrainz/import' && method === 'POST') {
        const body = await req.json();
        const { mbid, targetNodeId, createAlbumContainer = true } = body;

        if (!mbid || !targetNodeId) {
          return errorJson('Missing mbid or targetNodeId');
        }

        const release = await getMusicBrainzReleaseDetails(mbid);

        // Enrich missing ISRCs via Deezer fallback
        await Promise.all(
          release.tracks.map(async tr => {
            if (!tr.isrc || tr.isrc === '—') {
              try {
                const found = await lookupIsrc(tr.artist, tr.title);
                if (found && found !== '—') tr.isrc = found;
              } catch {}
            }
          })
        );

        let destNodeId = targetNodeId;
        if (createAlbumContainer) {
          const newAlbumNode = createNode({
            parent_id: targetNodeId,
            type: 'Album',
            name: release.title,
          });
          destNodeId = newAlbumNode.id;
        }

        for (let i = 0; i < release.tracks.length; i++) {
          const tr = release.tracks[i];
          createTrack({
            node_id: destNodeId,
            t: tr.title,
            a: tr.artist,
            al: tr.album,
            y: tr.year,
            f: tr.format,
            c: tr.catalog_no,
            bc: tr.barcode,
            mb: tr.mbid,
            isrc: tr.isrc,
            len: tr.length,
            bpm: tr.bpm,
            key: tr.key,
            sort_order: i + 1,
          });
        }

        const updatedTree = getFullTree();
        return json({ success: true, destNodeId, tree: updatedTree });
      }

      // 13. Backup / Export: GET /api/export
      if (path === '/api/export' && method === 'GET') {
        const backup = exportLibrary();
        return json(backup);
      }

      // 14. Restore / Import: POST /api/import
      if (path === '/api/import' && method === 'POST') {
        const body = await req.json();
        if (!body.nodes || !body.tracks) {
          return errorJson('Invalid backup format');
        }
        importLibrary(body);
        return json({ success: true, tree: getFullTree() });
      }

      // 14d. Clean Metadata API: POST /api/library/clean-metadata
      if (path === '/api/library/clean-metadata' && method === 'POST') {
        try {
          const body = await req.json().catch(() => ({}));
          const targetNodeId = body.nodeId;
          if (targetNodeId) {
            db.prepare('UPDATE nodes SET cover_url = "" WHERE id = ?').run(targetNodeId);
            db.prepare('UPDATE tracks SET cover_url = "", mbid = CASE WHEN mbid LIKE "deezer-%" THEN "" ELSE mbid END WHERE node_id = ?').run(targetNodeId);
          } else {
            db.exec('UPDATE nodes SET cover_url = "" WHERE type = "Playlist";');
            db.exec('UPDATE tracks SET cover_url = "" WHERE cover_url LIKE "%dzcdn.net%";');
            db.exec('UPDATE tracks SET mbid = "" WHERE mbid LIKE "deezer-%";');
          }
          return json({ success: true, tree: getFullTree() });
        } catch (err: any) {
          return errorJson(err?.message || 'Failed to clean metadata', 500);
        }
      }

      // 14d. Settings & Status Tracking API
      const cleanLegacyKeys = (keys: string[]): string[] => {
        const primaryAlbums = new Set<string>();
        keys.forEach(k => {
          if (k.includes(':::') && !k.startsWith('album:::') && !k.startsWith('_:::')) {
            const albumName = k.split(':::')[1];
            if (albumName) primaryAlbums.add(albumName);
          }
        });
        const result = new Set<string>();
        keys.forEach(k => {
          if (k.startsWith('album:::') || k.startsWith('_:::')) {
            const albumName = k.replace(/^(album|_):::/, '');
            if (!primaryAlbums.has(albumName)) {
              result.add(`_:::${albumName}`);
            }
          } else {
            result.add(k);
          }
        });
        return Array.from(result);
      };

      if (path === '/api/settings' && method === 'GET') {
        const statusEnabled = getSetting('status_enabled') === 'true';
        const rawKeys = getSetting('completed_album_keys');
        let completedAlbumKeys: string[] = [];
        try {
          if (rawKeys) completedAlbumKeys = cleanLegacyKeys(JSON.parse(rawKeys));
        } catch {}
        const rawFolderIds = getSetting('completion_folder_ids');
        let completionFolderIds: string[] = [];
        try {
          if (rawFolderIds) completionFolderIds = JSON.parse(rawFolderIds);
        } catch {}
        return json({ statusEnabled, completionFolderIds, completedAlbumKeys });
      }

      if (path === '/api/settings' && method === 'POST') {
        const body = await req.json();
        if (typeof body.statusEnabled === 'boolean') {
          setSetting('status_enabled', body.statusEnabled ? 'true' : 'false');
        }
        if (Array.isArray(body.completionFolderIds)) {
          setSetting('completion_folder_ids', JSON.stringify(body.completionFolderIds));
        }
        if (Array.isArray(body.completedAlbumKeys)) {
          const cleaned = cleanLegacyKeys(body.completedAlbumKeys);
          setSetting('completed_album_keys', JSON.stringify(cleaned));
        }
        const statusEnabled = getSetting('status_enabled') === 'true';
        const rawKeys = getSetting('completed_album_keys');
        let completedAlbumKeys: string[] = [];
        try {
          if (rawKeys) completedAlbumKeys = cleanLegacyKeys(JSON.parse(rawKeys));
        } catch {}
        const rawFolderIds = getSetting('completion_folder_ids');
        let completionFolderIds: string[] = [];
        try {
          if (rawFolderIds) completionFolderIds = JSON.parse(rawFolderIds);
        } catch {}
        return json({ success: true, statusEnabled, completionFolderIds, completedAlbumKeys });
      }

      if (path === '/api/albums/toggle-completed' && method === 'POST') {
        const body = await req.json();
        const keysToAddOrRemove: string[] = Array.isArray(body.keys) ? body.keys : [body.key].filter(Boolean);
        const completed: boolean = body.completed !== false; // default true

        const rawKeys = getSetting('completed_album_keys');
        const currentKeys = new Set<string>();
        try {
          if (rawKeys) cleanLegacyKeys(JSON.parse(rawKeys)).forEach((k: string) => currentKeys.add(k));
        } catch {}

        keysToAddOrRemove.forEach(k => {
          if (completed) {
            currentKeys.add(k);
          } else {
            currentKeys.delete(k);
            // Also delete any fallback/legacy variations
            const albumName = k.includes(':::') ? k.split(':::')[1] : k;
            currentKeys.delete(`album:::${albumName}`);
            currentKeys.delete(`_:::${albumName}`);
          }
        });

        const updatedArray = cleanLegacyKeys(Array.from(currentKeys));
        setSetting('completed_album_keys', JSON.stringify(updatedArray));
        return json({ success: true, completedAlbumKeys: updatedArray });
      }

      // 14b. Album Deduplication: POST /api/albums/:id/deduplicate
      const albumDedupMatch = path.match(/^\/api\/albums\/([^\/]+)\/deduplicate$/);
      if (albumDedupMatch && method === 'POST') {
        const id = albumDedupMatch[1];
        try {
          const result = deduplicateAlbumNode(id);
          return json({ success: true, ...result });
        } catch (err: any) {
          console.warn('[deduplicateAlbumNode error]', err);
          return errorJson(err?.message || 'Failed to deduplicate album', 500);
        }
      }

      // 14c. Album Tracklist Sync: POST /api/albums/:id/sync-tracklist
      const albumSyncMatch = path.match(/^\/api\/albums\/([^\/]+)\/sync-tracklist$/);
      if (albumSyncMatch && method === 'POST') {
        const id = albumSyncMatch[1];
        try {
          const result = await syncAlbumTracklist(id);
          return json(result);
        } catch (err: any) {
          console.warn('[syncAlbumTracklist error]', err);
          return errorJson(err?.message || 'Failed to sync album tracklist', 500);
        }
      }

      // If path is under /api/, never return HTML
      if (path.startsWith('/api/')) {
        return errorJson(`API endpoint not found: ${path}`, 404);
      }

      // 15. Static fallback if dist exists
      const distFilePath = 'dist' + (path === '/' ? '/index.html' : path);
      const distFile = Bun.file(distFilePath);
      if (await distFile.exists()) {
        return new Response(distFile);
      }

      // SPA fallback for client-side routing
      const indexHtml = Bun.file('dist/index.html');
      if (await indexHtml.exists()) {
        return new Response(indexHtml);
      }

      return errorJson('Not found', 404);
    } catch (err: any) {
      console.error('API Error:', err);
      return errorJson(err.message || 'Internal Server Error', 500);
    }
  },
});

console.log(`[FMSort Server] Running on http://localhost:${PORT}`);
