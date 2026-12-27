import Gun from 'gun';

export const APP_NAMESPACE = 'photobeam-gun-v1';

export const GUN_RELAYS = [
  'https://gun.defucc.me/gun',
  'https://gun.o8.is/gun',
  'https://shogun-relay.scobrudot.dev/gun',
  'https://relay.peer.ooo/gun',
];

export const gun = Gun({
  peers: GUN_RELAYS,
  localStorage: true,
});

export const appRoot = gun.get(APP_NAMESPACE);

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizeEmail(email));
}

export function emailToKey(email: string): string {
  return normalizeEmail(email).replace(/[^a-z0-9]/g, '_');
}

export function chatKeyForPair(emailA: string, emailB: string): string {
  return [emailToKey(emailA), emailToKey(emailB)].sort().join('__');
}

export function formatTime(ts: number): string {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function initialFromEmail(email: string): string {
  return normalizeEmail(email).charAt(0).toUpperCase() || '?';
}

export async function compressImageToDataUrl(file: File): Promise<{ dataUrl: string; size: number }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxSide = 1280;
        let { width, height } = img;
        if (width > maxSide || height > maxSide) {
          const ratio = Math.min(maxSide / width, maxSide / height);
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve({ dataUrl: String(reader.result), size: file.size });
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
        const approxBytes = Math.round((dataUrl.length * 3) / 4);
        resolve({ dataUrl, size: approxBytes });
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function downloadDataUrl(dataUrl: string, filename: string) {
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename || 'photo.jpg';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
