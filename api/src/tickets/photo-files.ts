import { randomUUID } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export const maxPhotoBytes = 5 * 1024 * 1024;

const extensions = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
} as const;

export type PhotoExtension = (typeof extensions)[keyof typeof extensions];

export function photoExtension(mime: string): PhotoExtension | null {
  if (mime in extensions) return extensions[mime as keyof typeof extensions];
  return null;
}

export function uploadsRoot() {
  return join(process.cwd(), 'uploads');
}

export function publicPhotoPath(extension: PhotoExtension) {
  const name = `${randomUUID()}${extension}`;
  return { name, url: `/uploads/${name}` };
}

export async function writePublicPhoto(name: string, bytes: Buffer) {
  const root = uploadsRoot();
  await mkdir(root, { recursive: true });
  await writeFile(join(root, name), bytes);
}

export async function removePublicPhoto(url: string) {
  const prefix = '/uploads/';
  if (!url.startsWith(prefix)) return;
  const name = url.slice(prefix.length);
  if (name.length === 0 || name.includes('/') || name.includes('..')) return;
  await rm(join(uploadsRoot(), name), { force: true });
}
