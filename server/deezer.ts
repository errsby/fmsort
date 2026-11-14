/**
 * Deezer API Service - Instant, Key-less Music Search & Tracklists
 */
import crypto from 'crypto';

export interface DeezerArtistSummary {
  id: number;
  name: string;
  thumb: string;
  nb_album: number;
}

export async function searchDeezerArtists(query: string): Promise<DeezerArtistSummary[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  const url = `https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanQ)}&limit=6`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    return [];
  }

  const json = await res.json();
  if (!json || !Array.isArray(json.data)) {
    return [];
  }

  const results: DeezerArtistSummary[] = json.data.map((item: any) => ({
    id: item.id,
    name: item.name || 'Unknown Artist',
    thumb: item.picture_small || item.picture_medium || '',
    nb_album: item.nb_album || 0,
  }));

  cache.set(url, { data: results, timestamp: Date.now() });
  return results;
}

export interface DeezerTrackSummary {
  id: number;
  title: string;
  artist: string;
  album: string;
  duration: number;
  cover: string;
  preview: string;
  isrc?: string;
  year?: number;
}

/**
 * Searches Deezer catalog for individual tracks matching query.
 * Supports song titles, artist names, and direct 12-character ISRC codes.
 */
export async function searchDeezerTracks(query: string): Promise<DeezerTrackSummary[]> {
  const q = query.trim();
  if (!q) return [];
  const cacheKey = `tracks:${q.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  // 1. Direct ISRC lookup if query matches 12-character ISRC format
  const cleanIsrc = q.replace(/[- ]/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleanIsrc)) {
    try {
      const isrcUrl = `https://api.deezer.com/track/isrc:${encodeURIComponent(cleanIsrc)}`;
      const isrcRes = await fetch(isrcUrl, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });
      if (isrcRes.ok) {
        const t = await isrcRes.json();
        if (t && t.id && !t.error) {
          const directTrack: DeezerTrackSummary = {
            id: t.id,
            title: t.title || t.title_short || 'Untitled',
            artist: t.artist?.name || 'Unknown Artist',
            album: t.album?.title || 'Singles & Releases',
            duration: t.duration || 0,
            cover: t.album?.cover_medium || t.album?.cover || t.artist?.picture_medium || '',
            preview: t.preview || '',
            isrc: t.isrc || cleanIsrc,
          };
          cache.set(cacheKey, { data: [directTrack], timestamp: Date.now() });
          return [directTrack];
        }
      }
    } catch (err: any) {
      console.warn('[Deezer ISRC search error]', err?.message);
    }
  }

  try {
    const url = `https://api.deezer.com/search/track?q=${encodeURIComponent(q)}&limit=25`;
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
        'Accept': 'application/json',
      },
    });
    if (!res.ok) return [];
    const data = await res.json();
    if (!data.data || !Array.isArray(data.data)) return [];

    const tracks: DeezerTrackSummary[] = data.data.map((t: any) => ({
      id: t.id,
      title: t.title || t.title_short || 'Untitled',
      artist: t.artist?.name || 'Unknown Artist',
      album: t.album?.title || 'Singles & Releases',
      duration: t.duration || 0,
      cover: t.album?.cover_medium || t.album?.cover || t.artist?.picture_medium || '',
      preview: t.preview || '',
      isrc: t.isrc || '',
    }));

    cache.set(cacheKey, { data: tracks, timestamp: Date.now() });
    return tracks;
  } catch (err: any) {
    console.warn('[Deezer track search error]', err.message);
    return [];
  }
}

export interface DeezerReleaseSummary {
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

export interface DeezerTrackDetail {
  title: string;
  artist: string;
  album: string;
  year: number;
  format: string;
  catalog_no: string;
  barcode: string;
  mbid: string; // deezer-{id}
  isrc: string;
  length: number; // in seconds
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

const cache = new Map<string, { data: any; timestamp: number }>();
const CACHE_TTL_MS = 1000 * 60 * 30; // 30 mins

export async function searchDeezerReleases(query: string): Promise<DeezerReleaseSummary[]> {
  const cleanQ = query.trim();
  if (!cleanQ) return [];

  // Check if query is an authentic ISRC code
  const isrcClean = cleanQ.replace(/[- ]/g, '').toUpperCase();
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(isrcClean)) {
    try {
      const isrcUrl = `https://api.deezer.com/track/isrc:${encodeURIComponent(isrcClean)}`;
      const isrcRes = await fetch(isrcUrl, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });
      if (isrcRes.ok) {
        const t = await isrcRes.json();
        if (t && t.album && t.album.id) {
          const albumItem: DeezerReleaseSummary = {
            id: t.album.id,
            title: t.album.title || 'Untitled Album',
            artist: t.artist?.name || 'Unknown Artist',
            year: 0,
            format: 'Digital Release',
            catalog_no: '—',
            barcode: '—',
            country: '',
            label: '',
            thumb: t.album.cover_medium || t.album.cover || '',
            track_count: 0,
          };
          return [albumItem];
        }
      }
    } catch {}
  }

  const url = `https://api.deezer.com/search/album?q=${encodeURIComponent(cleanQ)}&limit=25`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Deezer API error: ${res.status} ${res.statusText}`);
  }

  const json = await res.json();
  if (!json || !Array.isArray(json.data)) {
    return [];
  }

  const results: DeezerReleaseSummary[] = json.data.map((item: any) => {
    return {
      id: item.id,
      title: item.title || 'Untitled',
      artist: item.artist?.name || 'Unknown Artist',
      year: 0, // Deezer search returns year in album detail or we extract if present
      format: 'Digital Release',
      catalog_no: '—',
      barcode: '—',
      country: '',
      label: '',
      thumb: item.cover_small || item.cover_medium || '',
      track_count: item.nb_tracks || 0,
    };
  });

  cache.set(url, { data: results, timestamp: Date.now() });
  return results;
}

export async function getDeezerReleaseDetails(albumId: string | number): Promise<DeezerReleaseDetail> {
  const url = `https://api.deezer.com/album/${albumId}`;
  const cached = cache.get(url);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const res = await fetch(url, {
    headers: {
      'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
      'Accept': 'application/json',
    },
  });

  if (!res.ok) {
    throw new Error(`Deezer album error: ${res.status} ${res.statusText}`);
  }

  const data = await res.json();
  const albumTitle = data.title || 'Untitled';
  const albumArtist = data.artist?.name || 'Unknown Artist';
  let year = 0;
  if (data.release_date) {
    const match = data.release_date.match(/^(\d{4})/);
    if (match) year = parseInt(match[1], 10);
  }

  const barcode = data.upc || '—';
  const label = data.label || '';
  const tracks: DeezerTrackDetail[] = [];
  const tracklist = data.tracks?.data || [];

  const coverUrl = data.cover_medium || data.cover_big || data.cover_small || '';

  // Fetch real verified ISRCs for each track in parallel
  const trackIsrcMap = new Map<number, string>();
  await Promise.all(
    tracklist.map(async (tr: any) => {
      try {
        const trackRes = await fetch(`https://api.deezer.com/track/${tr.id}`, {
          headers: {
            'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
            'Accept': 'application/json',
          },
        });
        if (trackRes.ok) {
          const tData = await trackRes.json();
          if (tData.isrc) trackIsrcMap.set(tr.id, tData.isrc);
        }
      } catch {}
    })
  );

  for (const tr of tracklist) {
    const trackTitle = tr.title || tr.title_short || 'Untitled Track';
    const trackArtist = tr.artist?.name || albumArtist;
    const lengthSeconds = tr.duration || 0;
    const isrc = trackIsrcMap.get(tr.id) || tr.isrc || '—';

    tracks.push({
      title: trackTitle,
      artist: trackArtist,
      album: albumTitle,
      year,
      format: 'Digital',
      catalog_no: '—',
      barcode,
      mbid: `deezer-${tr.id}`,
      isrc,
      length: lengthSeconds,
      bpm: tr.bpm || 0,
      key: '',
      cover_url: coverUrl,
      preview: tr.preview || '',
    });
  }

  const detail: DeezerReleaseDetail = {
    id: data.id,
    title: albumTitle,
    artist: albumArtist,
    year,
    format: 'Digital Album',
    catalog_no: '—',
    barcode,
    label,
    cover_url: coverUrl,
    tracks,
  };

  cache.set(url, { data: detail, timestamp: Date.now() });
  return detail;
}

/**
 * Universal ISRC Lookup fallback for any artist + track title.
 * Queries Deezer's catalog to find the official 12-character ISRC code.
 */
export async function lookupIsrc(artist: string, title: string): Promise<string> {
  const cleanArtist = (artist || '').replace(/\s\(\d+\)$/, '').trim();
  const cleanTitle = (title || '')
    .replace(/\s\([^)]*mix[^)]*\)/i, '')
    .replace(/\s\(feat\..*?\)/i, '')
    .replace(/^\d+[\s.-]+/, '')
    .trim();
  const q = `${cleanArtist} ${cleanTitle}`.trim();
  if (!q) return '—';

  const cacheKey = `isrc:${q.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  try {
    const searchUrl = `https://api.deezer.com/search?q=${encodeURIComponent(q)}&limit=1`;
    const res = await fetch(searchUrl, {
      headers: {
        'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
        'Accept': 'application/json',
      },
    });
    if (!res.ok) return '—';
    const sData = await res.json();
    if (!sData.data || !Array.isArray(sData.data) || sData.data.length === 0) return '—';

    const trackId = sData.data[0].id;
    const trackRes = await fetch(`https://api.deezer.com/track/${trackId}`, {
      headers: {
        'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
        'Accept': 'application/json',
      },
    });
    if (!trackRes.ok) return '—';
    const tData = await trackRes.json();
    const isrc = (tData.isrc || '').trim() || '—';
    if (isrc && isrc !== '—') {
      cache.set(cacheKey, { data: isrc, timestamp: Date.now() });
    }
    return isrc;
  } catch (err: any) {
    console.warn('[Deezer ISRC lookup error]', err.message);
    return '—';
  }
}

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

export async function getArtistSuggestedProjects(artistName: string): Promise<SuggestedProject[]> {
  const cleanQ = (artistName || '').trim();
  if (!cleanQ) return [];

  const cacheKey = `artist_projects_${cleanQ.toLowerCase()}`;
  const cached = cache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < CACHE_TTL_MS) {
    return cached.data;
  }

  const projects: SuggestedProject[] = [];
  const seenTitles = new Set<string>();
  const normKey = (str: string) => str.toLowerCase().replace(/[^a-z0-9]/g, '');

  try {
    let artistId: number | null = null;
    let canonicalArtistName = cleanQ;

    // Search Deezer for artist
    let aRes = await fetch(`https://api.deezer.com/search/artist?q="${encodeURIComponent(cleanQ)}"&limit=5`, {
      headers: {
        'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
        'Accept': 'application/json',
      },
    });

    if (aRes.ok) {
      const aJson: any = await aRes.json();
      if (Array.isArray(aJson.data) && aJson.data.length > 0) {
        const match = aJson.data.find((a: any) => a.name.toLowerCase() === cleanQ.toLowerCase()) || aJson.data[0];
        if (match) {
          artistId = match.id;
          canonicalArtistName = match.name;
        }
      }
    }

    if (!artistId) {
      aRes = await fetch(`https://api.deezer.com/search/artist?q=${encodeURIComponent(cleanQ)}&limit=5`, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });
      if (aRes.ok) {
        const aJson: any = await aRes.json();
        if (Array.isArray(aJson.data) && aJson.data.length > 0) {
          const match = aJson.data.find((a: any) => a.name.toLowerCase() === cleanQ.toLowerCase()) || aJson.data[0];
          if (match) {
            artistId = match.id;
            canonicalArtistName = match.name;
          }
        }
      }
    }

    if (artistId) {
      const albRes = await fetch(`https://api.deezer.com/artist/${artistId}/albums?limit=50`, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });

      if (albRes.ok) {
        const albJson: any = await albRes.json();
        if (Array.isArray(albJson.data)) {
          for (const item of albJson.data) {
            const rawTitle = (item.title || '').trim();
            if (!rawTitle) continue;
            const nKey = normKey(rawTitle);
            if (seenTitles.has(nKey)) continue;
            seenTitles.add(nKey);

            const year = item.release_date ? parseInt(item.release_date.slice(0, 4), 10) || 0 : 0;
            projects.push({
              id: item.id,
              source: 'deezer',
              title: rawTitle,
              artist: canonicalArtistName,
              year,
              release_date: item.release_date || '',
              record_type: (item.record_type || 'album').toLowerCase(),
              cover_url: item.cover_xl || item.cover_big || item.cover_medium || item.cover_small || '',
              thumb: item.cover_medium || item.cover_small || '',
              track_count: item.nb_tracks || 0,
            });
          }
        }
      }
    }

    if (projects.length === 0) {
      const rels = await searchDeezerReleases(cleanQ).catch(() => []);
      for (const r of rels) {
        const nKey = normKey(r.title);
        if (seenTitles.has(nKey)) continue;
        seenTitles.add(nKey);
        projects.push({
          id: r.id,
          source: 'deezer',
          title: r.title,
          artist: r.artist || canonicalArtistName,
          year: r.year || 0,
          record_type: 'album',
          cover_url: r.thumb || '',
          thumb: r.thumb || '',
          track_count: r.track_count || 0,
        });
      }
    }

    const typePriority: Record<string, number> = {
      album: 1,
      ep: 2,
      single: 3,
      compile: 4,
    };

    projects.sort((a, b) => {
      const prioA = typePriority[a.record_type] ?? 5;
      const prioB = typePriority[b.record_type] ?? 5;
      if (prioA !== prioB) return prioA - prioB;
      return (b.year || 0) - (a.year || 0);
    });

    cache.set(cacheKey, { data: projects, timestamp: Date.now() });
    return projects;
  } catch (err: any) {
    console.warn('[getArtistSuggestedProjects error]', err.message);
    return [];
  }
}

// -------------------------------------------------------------
// Deezer Subscriber ARL Validation & Web Audio Stream Decryption
// -------------------------------------------------------------

export interface DeezerArlValidationResult {
  ok: boolean;
  user?: {
    id: number;
    name: string;
    email?: string;
    isSubscriber: boolean;
    subscriptionType: string;
    picture?: string;
  };
  error?: string;
}

/**
 * Validates a Deezer ARL cookie with Deezer's internal gateway (gw-light).
 * Returns user profile info and subscription status if valid.
 */
export async function validateDeezerArl(arl: string): Promise<DeezerArlValidationResult> {
  const cleanArl = (arl || '').trim();
  if (!cleanArl) {
    return { ok: false, error: 'Empty ARL token provided' };
  }

  try {
    const url = 'https://www.deezer.com/ajax/gw-light.php?method=deezer.getUserData&api_version=1.0&api_token=&input=3';
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Content-Type': 'application/json',
        'Cookie': `arl=${cleanArl}`,
      },
      body: JSON.stringify({}),
    });

    if (!res.ok) {
      return { ok: false, error: `Deezer gateway returned status ${res.status}` };
    }

    const data = await res.json();
    const results = data?.results;
    const user = results?.USER;

    if (!user || !user.USER_ID || user.USER_ID === 0) {
      return { ok: false, error: 'Invalid or expired Deezer ARL cookie session' };
    }

    const options = user.OPTIONS || {};
    const isLossless = Boolean(options.web_lossless);
    const isHq = Boolean(options.web_hq);
    const isSubscriber = isLossless || isHq || Boolean(options.license_token);
    const subscriptionType = isLossless ? 'HiFi' : isHq ? 'Premium' : isSubscriber ? 'Subscriber' : 'Free';

    return {
      ok: true,
      user: {
        id: user.USER_ID,
        name: user.BLOG_NAME || user.FIRST_NAME || user.EMAIL || `Deezer User #${user.USER_ID}`,
        email: user.EMAIL,
        isSubscriber,
        subscriptionType,
        picture: user.USER_PICTURE ? `https://e-cdns-images.dzcdn.net/images/user/${user.USER_PICTURE}/250x250-000000-80-0-0.jpg` : undefined,
      },
    };
  } catch (err: any) {
    return { ok: false, error: err?.message || 'Failed to connect to Deezer' };
  }
}

/**
 * Resolves a track's title, artist, and optional ISRC to a Deezer track ID.
 */
export async function resolveDeezerTrackId(title: string, artist: string, isrc?: string): Promise<number | null> {
  const cleanTitle = (title || '').trim();
  const cleanArtist = (artist || '').trim();
  const cleanIsrc = (isrc || '').replace(/[- ]/g, '').toUpperCase();

  // 1. Try direct ISRC lookup
  if (/^[A-Z]{2}[A-Z0-9]{3}\d{7}$/.test(cleanIsrc)) {
    try {
      const isrcUrl = `https://api.deezer.com/track/isrc:${encodeURIComponent(cleanIsrc)}`;
      const res = await fetch(isrcUrl, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });
      if (res.ok) {
        const item = await res.json();
        if (item && item.id && !item.error) {
          return item.id;
        }
      }
    } catch {}
  }

  // 2. Search by artist and title
  if (cleanTitle || cleanArtist) {
    const query = `${cleanArtist} ${cleanTitle}`.trim();
    const tracks = await searchDeezerTracks(query);
    if (tracks && tracks.length > 0 && tracks[0]) {
      return tracks[0].id;
    }
  }

  return null;
}

// In-memory audio cache for decrypted track buffers (enables instant seeking & Range requests)
const audioStreamCache = new Map<string, { buffer: Buffer; mime: string; timestamp: number }>();
const AUDIO_STREAM_TTL_MS = 60 * 60 * 1000; // 1 hour

function getBlowfishKey(trackId: string | number): Buffer {
  const SECRET = 'g4el58wc0zvf9na1';
  const idMd5 = crypto.createHash('md5').update(String(trackId)).digest('hex');
  const keyBuf = Buffer.alloc(16);
  for (let i = 0; i < 16; i++) {
    keyBuf[i] = idMd5.charCodeAt(i) ^ idMd5.charCodeAt(i + 16) ^ SECRET.charCodeAt(i);
  }
  return keyBuf;
}

function decryptDeezerBuffer(encryptedBuf: Buffer, trackId: string | number): Buffer {
  const bfKey = getBlowfishKey(trackId);
  const iv = Buffer.from([0x00, 0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07]);
  const chunkSize = 2048;
  const total = encryptedBuf.length;
  const chunks: Buffer[] = [];
  let chunkIdx = 0;

  for (let offset = 0; offset < total; offset += chunkSize) {
    const end = Math.min(offset + chunkSize, total);
    let chunk = encryptedBuf.subarray(offset, end);

    // Every 3rd chunk (chunkIdx % 3 === 0) of full size 2048 is encrypted with Blowfish-CBC
    if (chunkIdx % 3 === 0 && chunk.length === chunkSize) {
      try {
        const decipher = crypto.createDecipheriv('bf-cbc', bfKey, iv);
        decipher.setAutoPadding(false);
        chunk = Buffer.concat([decipher.update(chunk), decipher.final()]);
      } catch (e) {
        console.warn(`[Deezer Blowfish decrypt warning at chunk ${chunkIdx}]`, e);
      }
    }

    chunks.push(chunk);
    chunkIdx++;
  }
  return Buffer.concat(chunks);
}

export function detectAudioMime(buf: Buffer, fallback = 'audio/mpeg'): string {
  if (!buf || buf.length < 4) return fallback;
  const magic = buf.subarray(0, 4).toString('ascii');
  if (magic === 'fLaC') return 'audio/flac';
  if (magic === 'OggS') return 'audio/ogg';
  if (magic === 'RIFF') return 'audio/wav';
  if (buf.length > 8 && buf.subarray(4, 8).toString('ascii') === 'ftyp') return 'audio/mp4';
  if (magic.startsWith('ID3') || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0)) return 'audio/mpeg';
  return fallback;
}

/**
 * Downloads and decrypts the audio stream for a Deezer track using the subscriber's ARL.
 */
export async function getDecryptedTrackStream(trackId: string | number, arl?: string): Promise<{ buffer: Buffer; mime: string }> {
  const cleanId = String(trackId).replace(/^deezer-/, '');
  const cleanArl = (arl || '').trim();
  const cacheKey = `${cleanId}:${cleanArl ? 'sub' : 'free'}`;

  const cached = audioStreamCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < AUDIO_STREAM_TTL_MS) {
    return { buffer: cached.buffer, mime: cached.mime };
  }

  let mediaUrl = '';
  let isEncrypted = false;
  let mime = 'audio/mpeg';

  if (cleanArl) {
    try {
      console.log(`[Deezer Stream] Attempting full-track decryption for ID #${cleanId} with ARL (${cleanArl.slice(0, 8)}...)`);
      // 1. Get user data for checkForm token and license_token
      const gwUrl = 'https://www.deezer.com/ajax/gw-light.php?method=deezer.getUserData&api_version=1.0&api_token=&input=3';
      const uRes = await fetch(gwUrl, {
        method: 'POST',
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
          'Content-Type': 'application/json',
          'Cookie': `arl=${cleanArl}`,
        },
        body: JSON.stringify({}),
      });

      console.log(`[Deezer Stream] uRes status: ${uRes.status}`);
      if (uRes.ok) {
        // Collect session cookies from uRes headers to prevent Invalid CSRF token on song.getData
        const rawSetCookies = (uRes.headers as any).getSetCookie
          ? (uRes.headers as any).getSetCookie()
          : (uRes.headers.get('set-cookie') ? [uRes.headers.get('set-cookie')!] : []);
        const sessionCookieParts = rawSetCookies
          .map((c: string) => c.split(';')[0].trim())
          .filter(Boolean)
          .join('; ');
        const sessionCookie = `arl=${cleanArl}${sessionCookieParts ? '; ' + sessionCookieParts : ''}`;

        const uData = await uRes.json();
        const apiToken = uData?.results?.checkForm || '';
        const licenseToken = uData?.results?.USER?.OPTIONS?.license_token || '';
        console.log(`[Deezer Stream] apiToken: ${Boolean(apiToken)}, licenseToken: ${Boolean(licenseToken)}, userId: ${uData?.results?.USER?.USER_ID}`);

        // 2. Query track data for track_token with matching session cookies
        const songUrl = `https://www.deezer.com/ajax/gw-light.php?method=song.getData&api_version=1.0&api_token=${encodeURIComponent(apiToken)}&input=3`;
        const sRes = await fetch(songUrl, {
          method: 'POST',
          headers: {
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            'Content-Type': 'application/json',
            'Cookie': sessionCookie,
          },
          body: JSON.stringify({ SNG_ID: cleanId }),
        });

        console.log(`[Deezer Stream] sRes status: ${sRes.status}`);
        if (sRes.ok) {
          const sData = await sRes.json();
          const trackToken = sData?.results?.TRACK_TOKEN;
          const fallbackPreview = sData?.results?.MEDIA?.[0]?.HREF || sData?.results?.PREVIEW;
          console.log(`[Deezer Stream] trackToken: ${Boolean(trackToken)}, fallbackPreview: ${Boolean(fallbackPreview)}, error: ${JSON.stringify(sData?.error || null)}`);

          // 3. Request audio stream CDN URL
          if (licenseToken && trackToken) {
            const mRes = await fetch('https://media.deezer.com/v1/get_url', {
              method: 'POST',
              headers: {
                'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                license_token: licenseToken,
                media: [
                  {
                    type: 'FULL',
                    formats: [
                      { cipher: 'BF_CBC_STRIPE', format: 'MP3_320' },
                      { cipher: 'BF_CBC_STRIPE', format: 'MP3_128' },
                      { cipher: 'BF_CBC_STRIPE', format: 'FLAC' },
                    ],
                  },
                ],
                track_tokens: [trackToken],
              }),
            });

            console.log(`[Deezer Stream] mRes status: ${mRes.status}`);
            if (mRes.ok) {
              const mData = await mRes.json();
              const mediaObj = mData?.data?.[0]?.media?.[0];
              const sources = mediaObj?.sources;
              console.log(`[Deezer Stream] sources count: ${sources?.length || 0}, format: ${mediaObj?.format}`);
              if (sources && sources.length > 0 && sources[0].url) {
                mediaUrl = sources[0].url;
                isEncrypted = mediaObj?.cipher === 'BF_CBC_STRIPE';
                if (mediaObj?.format === 'FLAC') {
                  mime = 'audio/flac';
                }
              }
            } else {
              const errTxt = await mRes.text();
              console.warn(`[Deezer Stream] mRes failed: ${mRes.status} ${errTxt}`);
            }
          }
        }
      }
    } catch (err: any) {
      console.warn('[Deezer subscriber stream lookup error]', err?.message);
    }
  }

  // Attempt to fetch and decrypt the resolved mediaUrl (if full subscriber stream was obtained)
  let finalBuf: Buffer | null = null;
  if (mediaUrl) {
    try {
      console.log(`[Deezer Stream] Fetching audio from CDN: ${mediaUrl.slice(0, 60)}...`);
      const audioRes = await fetch(mediaUrl, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        },
      });

      if (audioRes.ok) {
        const arrayBuf = await audioRes.arrayBuffer();
        console.log(`[Deezer Stream] Downloaded audio bytes: ${arrayBuf.byteLength}, decrypting: ${isEncrypted}`);
        const rawBuf = Buffer.from(arrayBuf);
        finalBuf = isEncrypted ? decryptDeezerBuffer(rawBuf, cleanId) : rawBuf;
        console.log(`[Deezer Stream] Decryption complete. Buffer size: ${finalBuf.length}`);
      } else {
        console.warn(`[Deezer Stream] CDN returned status ${audioRes.status}, falling back to public preview`);
      }
    } catch (cdnErr: any) {
      console.warn('[Deezer Stream] CDN fetch error, falling back to public preview:', cdnErr?.message);
    }
  }

  // Fallback to public Deezer preview if subscriber stream resolution failed or CDN returned error
  if (!finalBuf) {
    try {
      console.log(`[Deezer Stream] Fallback to public api.deezer.com/track/${cleanId}`);
      const pRes = await fetch(`https://api.deezer.com/track/${cleanId}`, {
        headers: {
          'User-Agent': 'FMSort/1.0.0 ( https://github.com/err/fmsort )',
          'Accept': 'application/json',
        },
      });
      if (pRes.ok) {
        const pData = await pRes.json();
        if (pData?.preview) {
          console.log(`[Deezer Stream] Fetching public preview: ${pData.preview.slice(0, 60)}...`);
          const previewRes = await fetch(pData.preview, {
            headers: {
              'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
            },
          });
          if (previewRes.ok) {
            const arrayBuf = await previewRes.arrayBuffer();
            finalBuf = Buffer.from(arrayBuf);
            console.log(`[Deezer Stream] Public preview loaded, size: ${finalBuf.length}`);
          }
        }
      }
    } catch (err: any) {
      console.warn('[Deezer preview fetch error]', err?.message);
    }
  }

  if (!finalBuf || finalBuf.length === 0) {
    throw new Error(`Unable to resolve Deezer audio stream for track ID #${cleanId}`);
  }

  const detectedMime = detectAudioMime(finalBuf, mime);
  console.log(`[Deezer Stream] Final buffer size: ${finalBuf.length}, MIME: ${detectedMime}`);
  const result = { buffer: finalBuf, mime: detectedMime };
  audioStreamCache.set(cacheKey, { buffer: finalBuf, mime: detectedMime, timestamp: Date.now() });

  // Limit cache size to 15 items
  if (audioStreamCache.size > 15) {
    const oldestKey = audioStreamCache.keys().next().value;
    if (oldestKey) audioStreamCache.delete(oldestKey);
  }

  return result;
}
