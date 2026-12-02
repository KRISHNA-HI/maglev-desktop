import crypto from 'node:crypto';

export type FoundKind = 'video' | 'audio' | 'image' | 'document' | 'other';

export interface FoundItem {
  id: string;
  url: string;
  kind: FoundKind;
  mime: string | null;
  ext: string | null;
  name: string;
  size: number | null;
  width: number | null;
  height: number | null;
  source: 'network' | 'page' | 'download';
  stream: null | 'hls' | 'dash';
  pageUrl: string;
  pageTitle: string;
  referer?: string | null;
  userAgent?: string | null;
  userAgents?: string[];
}

const VIDEO_EXTS = new Set(['mp4', 'm4v', 'webm', 'mkv', 'mov', 'avi', 'ts']);
const AUDIO_EXTS = new Set(['mp3', 'm4a', 'aac', 'flac', 'ogg', 'opus', 'wav']);
const IMAGE_EXTS = new Set(['jpg', 'jpeg', 'png', 'gif', 'webp', 'avif', 'bmp', 'svg']);
const DOC_EXTS = new Set([
  'pdf', 'epub', 'mobi', 'djvu', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx',
  'odt', 'ods', 'odp', 'txt', 'rtf', 'csv', 'md',
]);
const OTHER_EXTS = new Set([
  'zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz', 'iso', 'apk', 'exe', 'dmg', 'torrent',
  'srt', 'vtt', 'ass', 'msi', 'bat', 'cmd', 'scr',
]);

const DROP_PARAMS = new Set(['range', 'bytes']);
const URL_RE = /^(https?):\/\/([^/?#]*)([^?#]*)(\?[^#]*)?(#.*)?$/i;

export function normalizeFoundUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  const m = URL_RE.exec(url.trim());
  if (!m) return null;
  const scheme = m[1].toLowerCase();
  const authority = m[2];
  if (!authority) return null;
  const at = authority.lastIndexOf('@');
  const userinfo = at >= 0 ? authority.slice(0, at + 1) : '';
  const hostPort = authority.slice(at + 1).toLowerCase();
  if (!hostPort) return null;
  const path = m[3] || '/';
  const rawQuery = (m[4] || '').replace(/^\?/, '');
  const kept = rawQuery
    ? rawQuery.split('&').filter((part) => part && !DROP_PARAMS.has(part.split('=')[0].toLowerCase()))
    : [];
  const q = kept.length ? `?${kept.join('&')}` : '';
  return `${scheme}://${userinfo}${hostPort}${path}${q}`;
}

export function foundIdOf(normalizedUrl: string): string {
  return crypto.createHash('sha256').update(normalizedUrl).digest('hex').slice(0, 16);
}

export function extensionOfUrl(url: string): string | null {
  const m = URL_RE.exec(url.trim());
  const path = m ? m[3] : url.split('#')[0].split('?')[0];
  const seg = path.slice(path.lastIndexOf('/') + 1);
  const dot = seg.lastIndexOf('.');
  if (dot < 0 || dot === seg.length - 1) return null;
  const ext = seg.slice(dot + 1).toLowerCase();
  return ext.length >= 1 && ext.length <= 7 && /^[a-z0-9]+$/.test(ext) ? ext : null;
}

export function nameOfUrl(url: string): string {
  const m = URL_RE.exec(url.trim());
  const path = (m ? m[3] : url.split('#')[0].split('?')[0]).replace(/\/+$/, '');
  const seg = path.slice(path.lastIndexOf('/') + 1);
  if (seg) {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  }
  const authority = m?.[2] ?? '';
  return authority.split('@').pop()?.split(':')[0] || url;
}

export interface ClassifiedMedia {
  kind: FoundKind;
  ext: string | null;
  stream: null | 'hls' | 'dash';
}

export function classifyByExtension(ext: string | null): ClassifiedMedia | null {
  if (!ext) return null;
  if (ext === 'm3u8') return { kind: 'video', ext, stream: 'hls' };
  if (ext === 'mpd') return { kind: 'video', ext, stream: 'dash' };
  if (VIDEO_EXTS.has(ext)) return { kind: 'video', ext, stream: null };
  if (AUDIO_EXTS.has(ext)) return { kind: 'audio', ext, stream: null };
  if (IMAGE_EXTS.has(ext)) return { kind: 'image', ext, stream: null };
  if (DOC_EXTS.has(ext)) return { kind: 'document', ext, stream: null };
  if (OTHER_EXTS.has(ext)) return { kind: 'other', ext, stream: null };
  return null;
}

export function classifyByMime(mime: string | null | undefined): ClassifiedMedia | null {
  if (!mime) return null;
  const clean = mime.split(';')[0].trim().toLowerCase();
  if (!clean) return null;
  if (clean === 'application/vnd.apple.mpegurl' || clean === 'application/x-mpegurl') {
    return { kind: 'video', ext: 'm3u8', stream: 'hls' };
  }
  if (clean === 'application/dash+xml') {
    return { kind: 'video', ext: 'mpd', stream: 'dash' };
  }
  if (clean.startsWith('video/')) {
    const sub = clean.slice('video/'.length);
    const ext = sub === 'mp2t' ? 'ts' : sub === 'quicktime' ? 'mov' : sub === 'x-matroska' ? 'mkv' : sub;
    return { kind: 'video', ext, stream: null };
  }
  if (clean.startsWith('audio/')) {
    const sub = clean.slice('audio/'.length);
    const ext = sub === 'mpeg' ? 'mp3' : sub === 'mp4' ? 'm4a' : sub;
    return { kind: 'audio', ext, stream: null };
  }
  if (clean === 'application/pdf') return { kind: 'document', ext: 'pdf', stream: null };
  if (clean === 'application/x-bittorrent') return { kind: 'other', ext: 'torrent', stream: null };
  return null;
}

export function classifyNetworkMedia(
  url: string,
  mime: string | null | undefined,
  hlsSeenOnPage: boolean,
  acceptHeader?: string,
  hasRangeHeader?: boolean,
  contentDisposition?: string | null,
  resourceType?: string,
): ClassifiedMedia | null {
  let ext = extensionOfUrl(url);
  if (!ext && contentDisposition) {
    const m = /filename\*?=(?:UTF-8'')?["']?([^"';\r\n]+)["']?/i.exec(contentDisposition);
    if (m?.[1]) {
      const dot = m[1].lastIndexOf('.');
      if (dot >= 0 && dot < m[1].length - 1) {
        const dExt = m[1].slice(dot + 1).trim().toLowerCase();
        if (/^[a-z0-9]{1,7}$/.test(dExt)) ext = dExt;
      }
    }
  }
  if (ext === 'ts' && hlsSeenOnPage) return null;

  const byMime = classifyByMime(mime);
  if (byMime) {
    if (byMime.ext === 'ts' && hlsSeenOnPage) return null;
    if (byMime.kind === 'video' || byMime.kind === 'audio' || byMime.kind === 'document' || byMime.ext === 'torrent') {
      return byMime;
    }
  }

  const byExt = classifyByExtension(ext);
  if (byExt && (byExt.kind === 'video' || byExt.kind === 'audio')) {
    return byExt;
  }

  if (resourceType === 'media') {
    return { kind: 'video', ext: ext ?? 'mp4', stream: null };
  }

  if (!byExt && hasRangeHeader && acceptHeader) {
    const acc = acceptHeader.toLowerCase();
    if (acc.includes('video/')) return { kind: 'video', ext: 'mp4', stream: null };
    if (acc.includes('audio/')) return { kind: 'audio', ext: 'mp3', stream: null };
  }
  return null;
}

export function isLocalOrPrivateHost(hostname: string): boolean {
  const h = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!h) return true;
  if (h === 'localhost' || h.endsWith('.local') || h === '::1') return true;
  const parts = h.split('.').map(Number);
  if (parts.length === 4 && parts.every((n) => Number.isInteger(n) && n >= 0 && n <= 255)) {
    const [a, b] = parts;
    if (a === 127 || a === 10 || a === 0) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 169 && b === 254) return true;
  }
  if (h.startsWith('fc') || h.startsWith('fd') || h.startsWith('fe80:')) return true;
  return false;
}
