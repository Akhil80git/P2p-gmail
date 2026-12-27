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

export function generateRandomRoomCode(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
}

export async function deriveRoomCodeFromEmails(emailA: string, emailB: string): Promise<string> {
  const pair = [normalizeEmail(emailA), normalizeEmail(emailB)].sort().join('::');
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const encoded = new TextEncoder().encode(`photobeam:${pair}`);
    const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
    const bytes = new Uint8Array(hashBuffer);
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    return Array.from(bytes.slice(0, 8), (b) => alphabet[b % alphabet.length]).join('');
  }
  let hash = 2166136261;
  for (let i = 0; i < pair.length; i++) {
    hash ^= pair.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `PB${Math.abs(hash).toString(36).toUpperCase().slice(0, 6)}`;
}

export function getDeviceLabel(): string {
  if (typeof navigator === 'undefined') return 'Browser';
  const ua = navigator.userAgent;
  if (/Android/i.test(ua)) return 'Android Phone';
  if (/iPhone/i.test(ua)) return 'iPhone';
  if (/iPad/i.test(ua)) return 'iPad';
  if (/Mac/i.test(ua)) return 'Mac';
  if (/Windows/i.test(ua)) return 'Windows PC';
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
  // Only compress files larger than 450 KB in balanced mode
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

export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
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
  roomCode: string
): string {
  const subject = encodeURIComponent(
    `${count} photo${count === 1 ? '' : 's'} sent with PhotoBeam`
  );
  const pairUrl = `${window.location.origin}/?room=${encodeURIComponent(roomCode)}`;
  const bodyLines = [
    `Hi,`,
    ``,
    `I am sharing ${count} photo${count === 1 ? '' : 's'} (${totalSizeText}) with you${fromEmail ? ` from ${fromEmail}` : ''}.`,
    ``,
    `Attach the downloaded PhotoBeam ZIP file to this email, or tap the link below while both phones are open to receive full-quality photos directly:`,
    pairUrl,
  ];
  const body = encodeURIComponent(bodyLines.join('\n'));
  const to = encodeURIComponent(normalizeEmail(toEmail));
  return `mailto:${to}?subject=${subject}&body=${body}`;
}
