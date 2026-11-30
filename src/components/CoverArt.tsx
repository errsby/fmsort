import React, { useState, useEffect } from 'react';
import { Disc, User, Music, ListMusic, Sliders } from 'lucide-react';
import Avatar from 'boring-avatars';

export type FunkyVariant = 'bauhaus' | 'ring' | 'sunset' | 'pixel' | 'marble' | 'beam';
export const FUNKY_VARIANTS: readonly FunkyVariant[] = ['bauhaus', 'ring', 'sunset', 'pixel', 'marble', 'beam'];

export const FUNKY_PALETTES: string[][] = [
  // 1. Synthwave Neon / Cyberpunk
  ['#0a0017', '#ff007f', '#00f0ff', '#ffe600', '#7928ca'],
  // 2. 80s Memphis Boogie / Disco
  ['#180b2a', '#ff0055', '#ff5400', '#ffbd00', '#00f5d4'],
  // 3. Acid House / Electric Rave
  ['#050505', '#39ff14', '#00f5d4', '#d000ff', '#ff007f'],
  // 4. Velvet Soul / Deep Funk
  ['#20002c', '#cbb4d4', '#e06b9f', '#ff7b54', '#ffd56b'],
  // 5. Tokyo Vaporwave / City Pop
  ['#09090e', '#f72585', '#7209b7', '#3a0ca3', '#4cc9f0'],
  // 6. Bauhaus Constructivist
  ['#141416', '#e63946', '#f1faee', '#a8dadc', '#e76f51'],
  // 7. Tropical Afrobeat / Sunshine
  ['#0c1b1a', '#ffb703', '#fb8500', '#02c39a', '#e71d36'],
  // 8. Detroit Techno / Minimal Gold
  ['#0d0e12', '#d4af37', '#64748b', '#06b6d4', '#f59e0b'],
  // 9. Cosmic Vinyl / Purple Haze
  ['#10002b', '#3c096c', '#7b2cbf', '#c77dff', '#e0aaff'],
  // 10. Dub Bass / Reggae Sound System
  ['#061d12', '#2a9d8f', '#e9c46a', '#f4a261', '#e76f51'],
  // 11. Glitch Hyperpop / Candy
  ['#0f051d', '#ff1493', '#00e5ff', '#fff01f', '#bf00ff'],
  // 12. French Touch / Filter Disco
  ['#190b28', '#ff3366', '#ff9933', '#33ccff', '#cc33ff'],
  // 13. Deep Ambient / Aurora Borealis
  ['#020b14', '#00c6ff', '#0072ff', '#38ef7d', '#11998e'],
  // 14. Berlin Underground / Raw Industrial
  ['#111113', '#ff3e3e', '#888888', '#ffffff', '#222222'],
  // 15. Warm Analog / 70s Crate Gold
  ['#241208', '#e29578', '#ffddd2', '#83c5be', '#006d77'],
  // 16. Psychedelic Trance / Ultraviolet
  ['#18002e', '#ff00a0', '#7b00ff', '#00fff0', '#ffea00'],
  // 17. Minimalist Nordic / Arctic Ice
  ['#0b1320', '#e0f2fe', '#7dd3fc', '#0284c7', '#0369a1'],
  // 18. Sunset Strip / California Warmth
  ['#1c0a00', '#f97316', '#fbbf24', '#f43f5e', '#a855f7'],
  // 19. UK Garage / Speed Bass
  ['#0a0f1d', '#3b82f6', '#10b981', '#f59e0b', '#ec4899'],
  // 20. Darkwave Goth / Crimson Velvet
  ['#0d0007', '#9f1239', '#e11d48', '#fb7185', '#fda4af'],
  // 21. Emerald Jungle / Modular Moss
  ['#03140a', '#10b981', '#34d399', '#6ee7b7', '#a7f3d0'],
  // 22. Electric Indigo / Deep Space
  ['#05081c', '#6366f1', '#818cf8', '#c7d2fe', '#e0e7ff'],
  // 23. Golden Hour / Soulful Amber
  ['#191000', '#d97706', '#f59e0b', '#fcd34d', '#fef3c7'],
  // 24. Cyber Matrix / CRT Phosphor
  ['#001100', '#00ff66', '#00cc44', '#88ff88', '#003300'],
  // 25. High-Tech Obsidian / Monolith
  ['#0a0a0a', '#fafafa', '#a1a1aa', '#52525b', '#27272a'],
  // 26. Coral Reef / Deep Ocean
  ['#041e2b', '#06b6d4', '#22d3ee', '#fb7185', '#f43f5e'],
  // 27. Lavender Haze / Dream Pop
  ['#13091e', '#a855f7', '#c084fc', '#e9d5ff', '#f3e8ff'],
  // 28. Copper & Rust / Industrial Bronze
  ['#1a0c02', '#c2410c', '#ea580c', '#fb923c', '#fed7aa'],
  // 29. Pastel Arcade / 90s Chillout
  ['#111827', '#f472b6', '#38bdf8', '#4ade80', '#facc15'],
  // 30. Supernova Flare / Radiant Orange
  ['#1c0404', '#ef4444', '#f97316', '#eab308', '#ffffff'],
  // 31. Midnight Jazz / Blue Note
  ['#030712', '#1d4ed8', '#2563eb', '#60a5fa', '#93c5fd'],
  // 32. Cherry Blossom / Neo Tokyo
  ['#16000a', '#db2777', '#f472b6', '#fbcfe8', '#ffffff'],
  // 33. Forest Rain / Lo-Fi Chill
  ['#06170d', '#15803d', '#22c55e', '#86efac', '#dcfce7'],
  // 34. Hot Fuchsia / Eurodance
  ['#1a0014', '#c026d3', '#e879f9', '#f0abfc', '#fae8ff'],
  // 35. Deep Cobalt / Minimalist Techno
  ['#020617', '#1e40af', '#3b82f6', '#93c5fd', '#bfdbfe'],
  // 36. Molten Lava / Magma Core
  ['#140200', '#b91c1c', '#dc2626', '#f97316', '#fef08a'],
];

/**
 * High-entropy FNV-1a 32-bit hash algorithm for uniform dispersion
 */
export function hashString(str: string): number {
  if (!str) return 0;
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function hashSeed(seed: string): number {
  return hashString(seed);
}

/**
 * Deterministic pseudo-random number generator [0, 1) seeded by string hash.
 * Guarantees zero flickering while providing rich mathematical randomness.
 */
export function createPRNG(seedStr: string): () => number {
  let s = hashString(seedStr) || 123456789;
  return () => {
    s = Math.imul(s ^ (s >>> 16), 2246822507);
    s = Math.imul(s ^ (s >>> 13), 3266489909);
    s = (s ^ (s >>> 16)) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Pure SVG Generative Cover Art Engine.
 * Generates dynamic mathematical shapes, rotating faceted prisms, concentric audio rings,
 * sweeping sonic ribbons, and multi-stop mesh gradients.
 * Completely eliminates flat solid colors, noise pixels, and static-like splots.
 */
interface GenerativeCoverProps {
  seed: string;
  size: number;
  rounded: number | 'full';
}

export const GenerativeCover: React.FC<GenerativeCoverProps> = ({ seed, size, rounded }) => {
  const prng = createPRNG(seed);
  const palette = getFunkyPalette(seed);
  const c0 = palette[0] || '#0f172a';
  const c1 = palette[1] || '#6366f1';
  const c2 = palette[2] || '#ec4899';
  const c3 = palette[3] || '#06b6d4';
  const c4 = palette[4] || '#f59e0b';

  // Scoped unique ID prefix for SVG gradients to prevent DOM ID collisions
  const gid = `gc_${(hashString(seed) % 10000000).toString(36)}`;

  // Multi-stop background gradient angle
  const bgAngle = Math.floor(prng() * 360);
  const bgRad = (bgAngle * Math.PI) / 180;
  const bgX1 = Math.round(50 - Math.cos(bgRad) * 50);
  const bgY1 = Math.round(50 - Math.sin(bgRad) * 50);
  const bgX2 = Math.round(50 + Math.cos(bgRad) * 50);
  const bgY2 = Math.round(50 + Math.sin(bgRad) * 50);

  // Pick 1 of 5 generative geometric composition styles
  const styleIdx = Math.floor(prng() * 5);
  const borderRadius = rounded === 'full' ? '50%' : `${rounded}px`;

  const renderShapes = () => {
    switch (styleIdx) {
      // Style 0: Geometric Facets & Rotated Prisms
      case 0: {
        const rot1 = Math.round(prng() * 60 - 30);
        const rot2 = Math.round(prng() * 90 + 20);
        const polySize1 = Math.round(prng() * 20 + 35);
        const polySize2 = Math.round(prng() * 25 + 40);
        return (
          <>
            <polygon
              points={`50,${50 - polySize1} ${50 + polySize1},50 50,${50 + polySize1} ${50 - polySize1},50`}
              fill={`url(#${gid}_grad1)`}
              transform={`rotate(${rot1} 50 50)`}
              opacity="0.85"
            />
            <rect
              x={50 - polySize2 / 2}
              y={50 - polySize2 / 2}
              width={polySize2}
              height={polySize2}
              rx={prng() > 0.5 ? 8 : 2}
              fill={`url(#${gid}_grad2)`}
              transform={`rotate(${rot2} 50 50)`}
              opacity="0.75"
              style={{ mixBlendMode: 'screen' }}
            />
            <circle
              cx={Math.round(prng() * 40 + 30)}
              cy={Math.round(prng() * 40 + 30)}
              r={Math.round(prng() * 12 + 8)}
              fill={`url(#${gid}_rad1)`}
              opacity="0.9"
            />
          </>
        );
      }

      // Style 1: Modern Concentric Audio Discs & Rings
      case 1: {
        const cx = Math.round(prng() * 20 + 40);
        const cy = Math.round(prng() * 20 + 40);
        const r1 = Math.round(prng() * 10 + 38);
        const r2 = Math.round(prng() * 8 + 24);
        const r3 = Math.round(prng() * 6 + 12);
        return (
          <>
            <circle
              cx={cx}
              cy={cy}
              r={r1}
              fill="none"
              stroke={`url(#${gid}_grad1)`}
              strokeWidth={Math.round(prng() * 6 + 6)}
              opacity="0.85"
            />
            <circle
              cx={cx}
              cy={cy}
              r={r2}
              fill={`url(#${gid}_rad1)`}
              opacity="0.85"
            />
            <circle
              cx={cx}
              cy={cy}
              r={r3}
              fill={`url(#${gid}_grad2)`}
              opacity="0.95"
            />
            <circle
              cx={100 - cx}
              cy={100 - cy}
              r={Math.round(prng() * 14 + 16)}
              fill="none"
              stroke={`url(#${gid}_grad2)`}
              strokeWidth={prng() * 4 + 3}
              strokeDasharray={`${Math.round(prng() * 40 + 40)} ${Math.round(prng() * 20 + 20)}`}
              opacity="0.75"
            />
          </>
        );
      }

      // Style 2: Sweeping Diagonal Bands & Sonic Ribbons
      case 2: {
        const angle = Math.round(prng() * 50 + 20);
        const w1 = Math.round(prng() * 16 + 16);
        const w2 = Math.round(prng() * 20 + 22);
        const yOff = Math.round(prng() * 20 - 10);
        return (
          <g transform={`rotate(${angle} 50 50)`}>
            <rect
              x="-30"
              y={20 + yOff}
              width="160"
              height={w1}
              rx={w1 / 3}
              fill={`url(#${gid}_grad1)`}
              opacity="0.85"
            />
            <rect
              x="-30"
              y={46 + yOff}
              width="160"
              height={w2}
              rx={w2 / 3}
              fill={`url(#${gid}_grad2)`}
              opacity="0.8"
              style={{ mixBlendMode: 'screen' }}
            />
            <circle
              cx={Math.round(prng() * 30 + 35)}
              cy={yOff + 35}
              r={Math.round(prng() * 14 + 10)}
              fill={`url(#${gid}_rad1)`}
              opacity="0.9"
            />
          </g>
        );
      }

      // Style 3: Bauhaus Minimalist Shapes (Intersecting Orbs & Wedges)
      case 3: {
        const isLeft = prng() > 0.5;
        const cornerX = isLeft ? 10 : 90;
        const cornerY = prng() > 0.5 ? 10 : 90;
        const radius = Math.round(prng() * 20 + 38);
        return (
          <>
            <circle
              cx={cornerX}
              cy={cornerY}
              r={radius}
              fill={`url(#${gid}_rad1)`}
              opacity="0.85"
            />
            <rect
              x={isLeft ? 25 : 15}
              y={25}
              width={50}
              height={50}
              rx={Math.round(prng() * 16 + 6)}
              fill={`url(#${gid}_grad1)`}
              transform={`rotate(${Math.round(prng() * 45 + 15)} 50 50)`}
              opacity="0.8"
              style={{ mixBlendMode: 'screen' }}
            />
            <circle
              cx={50}
              cy={50}
              r={Math.round(prng() * 12 + 14)}
              fill={`url(#${gid}_grad2)`}
              opacity="0.9"
            />
          </>
        );
      }

      // Style 4: Harmonic Flow & Undulating Resonance
      case 4:
      default: {
        const cp1 = Math.round(prng() * 30 + 10);
        const cp2 = Math.round(prng() * 40 + 40);
        const cp3 = Math.round(prng() * 30 + 60);
        return (
          <>
            <path
              d={`M -10,35 Q ${cp1},${cp2} 50,50 T 110,${cp3} L 110,110 L -10,110 Z`}
              fill={`url(#${gid}_grad1)`}
              opacity="0.85"
            />
            <path
              d={`M -10,55 Q ${100 - cp1},${100 - cp2} 50,70 T 110,${100 - cp3} L 110,110 L -10,110 Z`}
              fill={`url(#${gid}_grad2)`}
              opacity="0.75"
              style={{ mixBlendMode: 'screen' }}
            />
            <circle
              cx={Math.round(prng() * 40 + 30)}
              cy={Math.round(prng() * 20 + 20)}
              r={Math.round(prng() * 14 + 14)}
              fill={`url(#${gid}_rad1)`}
              opacity="0.9"
            />
          </>
        );
      }
    }
  };

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{
        width: size,
        height: size,
        borderRadius,
        display: 'block',
        flexShrink: 0,
      }}
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* Background Multi-stop Linear Gradient */}
        <linearGradient id={`${gid}_bg`} x1={`${bgX1}%`} y1={`${bgY1}%`} x2={`${bgX2}%`} y2={`${bgY2}%`}>
          <stop offset="0%" stopColor={c0} />
          <stop offset="50%" stopColor={c1} />
          <stop offset="100%" stopColor={c2} />
        </linearGradient>

        {/* Foreground Shape Gradient 1 */}
        <linearGradient id={`${gid}_grad1`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={c2} />
          <stop offset="100%" stopColor={c3} />
        </linearGradient>

        {/* Foreground Shape Gradient 2 */}
        <linearGradient id={`${gid}_grad2`} x1="100%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stopColor={c4} />
          <stop offset="100%" stopColor={c1} />
        </linearGradient>

        {/* Radiant Sphere Gradient */}
        <radialGradient id={`${gid}_rad1`} cx="35%" cy="35%" r="65%">
          <stop offset="0%" stopColor={c4} stopOpacity="0.95" />
          <stop offset="60%" stopColor={c3} stopOpacity="0.8" />
          <stop offset="100%" stopColor={c1} stopOpacity="0" />
        </radialGradient>

        {/* Ambient Top-Left Glass Lighting Sheen */}
        <radialGradient id={`${gid}_sheen`} cx="20%" cy="15%" r="75%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.25" />
          <stop offset="45%" stopColor="#ffffff" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#000000" stopOpacity="0.28" />
        </radialGradient>
      </defs>

      {/* Base Canvas Gradient */}
      <rect width="100" height="100" fill={`url(#${gid}_bg)`} />

      {/* Layered Geometric Gradient Shapes */}
      {renderShapes()}

      {/* Glass Lighting Sheen Overlay */}
      <rect width="100" height="100" fill={`url(#${gid}_sheen)`} style={{ mixBlendMode: 'overlay' }} />

      {/* Crisp 1px Inner Highlight Border */}
      <rect
        x="0.5"
        y="0.5"
        width="99"
        height="99"
        fill="none"
        stroke="rgba(255, 255, 255, 0.16)"
        strokeWidth="1"
        rx={rounded === 'full' ? 50 : rounded}
      />
    </svg>
  );
};

/**
 * Generates or retrieves a persistent, user-specific browser fingerprint seed.
 * Combines browser details, timeZone, screen geometry, and a persistent salt
 * to ensure that text-generated folder thumbnails are uniquely generated for this user.
 */
export function getUserThumbnailSalt(): string {
  if (typeof window === 'undefined') return 'server_seed';
  try {
    let salt = localStorage.getItem('fmsort_user_thumbnail_salt');
    if (!salt) {
      const parts = [
        navigator.userAgent || '',
        navigator.language || '',
        Intl.DateTimeFormat().resolvedOptions().timeZone || '',
        window.screen?.width || 0,
        window.screen?.height || 0,
        window.screen?.colorDepth || 0,
        navigator.hardwareConcurrency || 0,
        Date.now().toString(36),
        Math.random().toString(36).slice(2, 12),
      ].join('::');
      const hash = hashString(parts).toString(36);
      salt = `usr_${hash}_${Date.now().toString(36).slice(-4)}`;
      localStorage.setItem('fmsort_user_thumbnail_salt', salt);
    }
    return salt;
  } catch {
    return 'fallback_user_salt';
  }
}

export function getFunkyPalette(seed: string): string[] {
  const hash = hashString(seed || 'Crate');
  return FUNKY_PALETTES[hash % FUNKY_PALETTES.length] || FUNKY_PALETTES[0]!;
}

export function getFunkyVariant(seed: string): FunkyVariant {
  const hash = hashString(seed || 'Crate');
  const variantHash = Math.floor(hash / FUNKY_PALETTES.length);
  return FUNKY_VARIANTS[variantHash % FUNKY_VARIANTS.length] || 'bauhaus';
}

export function getDiceBearUrl(
  seed: string,
  style: 'shapes' | 'rings' | 'glass' | 'identicon' = 'shapes'
): string {
  const clean = encodeURIComponent((seed || 'Crate').trim());
  return `https://api.dicebear.com/9.x/${style}/svg?seed=${clean}&backgroundColor=09090b,18181b,1e1b4b,2e0854,022c22,450a0a,172554,0f172a`;
}

const GRADIENTS = [
  'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)', // Deep Violet / Indigo
  'linear-gradient(135deg, #ec4899 0%, #8b5cf6 100%)', // Fuchsia / Violet
  'linear-gradient(135deg, #06b6d4 0%, #2563eb 100%)', // Cyan / Blue
  'linear-gradient(135deg, #10b981 0%, #059669 100%)', // Emerald / Mint
  'linear-gradient(135deg, #f59e0b 0%, #ea580c 100%)', // Amber / Flame
  'linear-gradient(135deg, #6366f1 0%, #d946ef 100%)', // Electric Indigo / Magenta
  'linear-gradient(135deg, #f43f5e 0%, #be123c 100%)', // Rose / Crimson
  'linear-gradient(135deg, #14b8a6 0%, #0284c7 100%)', // Teal / Deep Sky
  'linear-gradient(135deg, #8b5cf6 0%, #ec4899 100%)', // Purple / Hot Pink
  'linear-gradient(135deg, #3b82f6 0%, #1d4ed8 100%)', // Sapphire Blue
  'linear-gradient(135deg, #84cc16 0%, #15803d 100%)', // Lime / Forest
  'linear-gradient(135deg, #d97706 0%, #b45309 100%)', // Warm Bronze
];

function getGradient(seed?: string): string {
  if (!seed) return GRADIENTS[0] || 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)';
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash << 5) - hash + seed.charCodeAt(i);
    hash |= 0;
  }
  return GRADIENTS[Math.abs(hash) % GRADIENTS.length] || GRADIENTS[0] || 'linear-gradient(135deg, #7c3aed 0%, #4f46e5 100%)';
}

function getInitials(text?: string): string {
  if (!text) return '';
  const words = text.trim().split(/\s+/).filter(Boolean);
  const w1 = words[0];
  const w2 = words[1];
  if (w1 && w2 && w1[0] && w2[0]) {
    return (w1[0] + w2[0]).toUpperCase();
  }
  return text.slice(0, 2).toUpperCase();
}

export interface CoverArtProps {
  id?: string | number | null;
  src?: string | null;
  alt?: string;
  size?: number;
  rounded?: number | 'full';
  type?: 'album' | 'artist' | 'track' | 'playlist' | 'folder' | string;
  seed?: string;
  className?: string;
  style?: React.CSSProperties;
  variant?: FunkyVariant | 'auto';
  funky?: boolean;
}

export const CoverArt: React.FC<CoverArtProps> = ({
  id,
  src,
  alt = 'Cover',
  size = 28,
  rounded = 4,
  type = 'album',
  seed,
  className = '',
  style,
  variant = 'auto',
  funky,
}) => {
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    setLoadFailed(false);
  }, [src]);

  const isFolder = type === 'folder' || type === 'Folder';
  const isFunky = funky !== undefined ? funky : isFolder;
  const baseSeed = (seed?.trim() || alt?.trim() || (isFolder ? 'Crate' : ''));
  const userSalt = getUserThumbnailSalt();
  const folderKey = id ? String(id) : '';
  
  // Every folder thumbnail is guaranteed unique: combines folder name, unique folder ID, and user browser fingerprint
  const uniqueAvatarSeed = [baseSeed, folderKey, userSalt].filter(Boolean).join(':::');
  const borderRadius = rounded === 'full' ? '50%' : `${rounded}px`;

  // System Folder special icon rendering
  if (id === 'system' || (isFolder && baseSeed.toLowerCase() === 'system')) {
    const iconSize = Math.max(10, Math.round(size * 0.52));
    return (
      <div
        className={`cover-art-wrapper system-folder-icon ${className}`}
        title="System Folder"
        style={{
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          borderRadius,
          position: 'relative',
          overflow: 'hidden',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: 'linear-gradient(135deg, #1e2029 0%, #0d0e12 100%)',
          border: '1px solid rgba(255, 255, 255, 0.16)',
          boxShadow: size >= 40 ? '0 4px 14px rgba(0, 0, 0, 0.6)' : '0 1px 4px rgba(0, 0, 0, 0.3)',
          flexShrink: 0,
          color: '#38bdf8',
          ...style,
        }}
      >
        <Sliders size={iconSize} strokeWidth={2.2} />
      </div>
    );
  }

  // Folders always prioritize text-generated thumbnails (never taken over by child album or track covers)
  const hasValidImage = isFolder ? false : (!!src && !loadFailed && src.trim() !== '' && src !== '—');

  // If this is a folder (or explicitly funky), render generative gradient shapes thumbnail (no flat colors, no static splots)
  if (isFolder || (isFunky && !hasValidImage)) {
    return (
      <div
        className={`cover-art-wrapper funky-thumbnail ${className}`}
        title={baseSeed || 'Crate'}
        style={{
          width: size,
          height: size,
          minWidth: size,
          minHeight: size,
          borderRadius,
          position: 'relative',
          overflow: 'hidden',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          boxShadow: size >= 40 ? '0 4px 14px rgba(0, 0, 0, 0.5)' : '0 1px 4px rgba(0, 0, 0, 0.25)',
          border: '1px solid rgba(255, 255, 255, 0.12)',
          flexShrink: 0,
          ...style,
        }}
      >
        <GenerativeCover seed={uniqueAvatarSeed} size={size} rounded={rounded} />
      </div>
    );
  }

  // Standard album/artist/playlist fallback or image render
  const bgGradient = getGradient(seed || alt || '');
  const iconSize = Math.max(10, Math.round(size * 0.44));

  const renderFallbackIcon = () => {
    if (size >= 32 && seed && seed.trim()) {
      const initials = getInitials(seed);
      return (
        <span
          style={{
            fontSize: Math.max(10, Math.round(size * 0.36)),
            fontWeight: 700,
            letterSpacing: '-0.02em',
            color: 'rgba(255, 255, 255, 0.95)',
            textShadow: '0 1px 3px rgba(0,0,0,0.5)',
            lineHeight: 1,
            userSelect: 'none',
          }}
        >
          {initials}
        </span>
      );
    }

    const iconColor = 'rgba(255, 255, 255, 0.9)';
    if (type === 'artist' || type === 'Artist') return <User size={iconSize} color={iconColor} />;
    if (type === 'playlist' || type === 'Playlist') return <ListMusic size={iconSize} color={iconColor} />;
    if (type === 'track') return <Music size={iconSize} color={iconColor} />;
    return <Disc size={iconSize} color={iconColor} />;
  };

  return (
    <div
      className={`cover-art-wrapper ${className}`}
      style={{
        width: size,
        height: size,
        minWidth: size,
        minHeight: size,
        borderRadius,
        position: 'relative',
        overflow: 'hidden',
        background: bgGradient,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxShadow: size >= 40 ? '0 4px 14px rgba(0, 0, 0, 0.5)' : '0 1px 4px rgba(0, 0, 0, 0.25)',
        border: '1px solid rgba(255, 255, 255, 0.12)',
        flexShrink: 0,
        ...style,
      }}
    >
      {hasValidImage ? (
        <img
          src={src!}
          alt={alt}
          loading="lazy"
          onError={() => setLoadFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            display: 'block',
            borderRadius,
          }}
        />
      ) : (
        renderFallbackIcon()
      )}
    </div>
  );
};
