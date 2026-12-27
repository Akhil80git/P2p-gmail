import JSZip from 'jszip';
import type { QualityMode, ReceivedPhoto } from '../types';

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  const val = bytes / Math.pow(1024, idx);
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  if (!Number.isFinite(bps) || bps <= 0) return '0 KB/s';
  if (bps >= 1024 * 1024) {
    return `${(bps / (1024 * 1024)).toFixed(1)} MB/s`;
  }
  return `${Math.max(1, Math.round(bps / 1024))} KB/s`;
}

export function formatRelativeTime(timestamp: number): string {
  const diff = Date.now() - timestamp;
  const mins = Math.floor(diff / 60000);
  if (mins < 1) return 'Just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(timestamp).toLocaleDateString();
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  const normalized = normalizeEmail(email);
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized);
}

export function generateRandomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

async function sha256Short(input: string, len = 12): Promise<string> {
  const encoded = new TextEncoder().encode(input);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  const bytes = new Uint8Array(hashBuffer);
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  return Array.from(bytes.slice(0, len), (b) => alphabet[b % alphabet.length]).join('');
}

export async function deriveDirectedPeerIds(
  myEmail: string,
  peerEmail: string
): Promise<{ myPeerId: string; targetPeerId: string; pairCode: string }> {
  const a = normalizeEmail(myEmail);
  const b = normalizeEmail(peerEmail);
  const myHash = await sha256Short(`photobeam-v2:${a}->${b}`, 14);
  const targetHash = await sha256Short(`photobeam-v2:${b}->${a}`, 14);
  const pairCode = (await sha256Short(`photobeam-code:${[a, b].sort().join('::')}`, 6)).toUpperCase();
  return {
    myPeerId: `pb-${myHash}`,
    targetPeerId: `pb-${targetHash}`,
    pairCode,
  };
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows';
  if (/Linux/i.test(ua)) return 'Linux';
  return 'Web Device';
}

export function getDisplayNameFromEmail(email: string): string {
  const norm = normalizeEmail(email);
  if (!norm.includes('@')) return getDeviceLabel();
  const local = norm.split('@')[0].replace(/[._-]+/g, ' ').trim();
  if (!local) return getDeviceLabel();
  return local
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export async function prepareFileForTransfer(file: File, quality: QualityMode): Promise<Blob> {
  if (quality === 'original' || !file.type.startsWith('image/') || file.type === 'image/gif') {
    return file;
  }
  if (file.size < 450 * 1024) {
    return file;
  }
  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      const maxDim = 1920;
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const ratio = Math.min(maxDim / width, maxDim / height);
        width = Math.round(width * ratio);
        height = Math.round(height * ratio);
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      canvas.toBlob(
        (blob) => {
          if (blob && blob.size < file.size) {
            resolve(blob);
          } else {
            resolve(file);
          }
        },
        'image/jpeg',
        0.82
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export async function buildZipFromBlobs(
  items: Array<{ name: string; blob: Blob }>
): Promise<Blob> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const item of items) {
    const cleanName = item.name.replace(/[/\\?%*:|"<>]/g, '_');
    const count = usedNames.get(cleanName) ?? 0;
    usedNames.set(cleanName, count + 1);
    let finalName = cleanName;
    if (count > 0) {
      const dot = cleanName.lastIndexOf('.');
      finalName =
        dot > 0
          ? `${cleanName.slice(0, dot)}_${count}${cleanName.slice(dot)}`
          : `${cleanName}_${count}`;
    }
    zip.file(finalName, item.blob);
  }

  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', compressionOptions: { level: 3 } });
}

export function canShareFiles(files: File[]): boolean {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function' || typeof navigator.canShare !== 'function') {
    return false;
  }
  try {
    return navigator.canShare({ files });
  } catch {
    return false;
  }
}

export async function shareFilesNative(
  files: File[],
  title: string,
  text: string
): Promise<'shared' | 'cancelled' | 'unsupported'> {
  if (!canShareFiles(files)) return 'unsupported';
  try {
    await navigator.share({ files, title, text });
    return 'shared';
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return 'cancelled';
    }
    return 'unsupported';
  }
}

export function receivedToFile(photo: ReceivedPhoto): File {
  return new File([photo.blob], photo.name, { type: photo.type || 'image/jpeg' });
}

export function buildGmailComposeHref(
  toEmail: string,
  fromEmail: string,
  count: number,
  totalSizeText: string,
  connectUrl: string
): string {
  const subject = encodeURIComponent(
    `${count} photo${count === 1 ? '' : 's'} sent with PhotoBeam`
  );
  const bodyLines = [
    `Hi,`,
    ``,
    `I am sharing ${count} photo${count === 1 ? '' : 's'} (${totalSizeText}) with you${fromEmail ? ` from ${fromEmail}` : ''}.`,
    ``,
    `Attach the downloaded PhotoBeam ZIP file to this email, or open this link to connect directly:`,
    connectUrl,
  ];
  const body = encodeURIComponent(bodyLines.join('\n'));
  const to = encodeURIComponent(normalizeEmail(toEmail));
  return `mailto:${to}?subject=${subject}&body=${body}`;
}
