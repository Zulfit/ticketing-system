import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  extensionFor,
  imageTypeFor,
  isPhotoKey,
  type ImageType,
  type PhotoKey,
  type PhotoUpload,
} from './photo-upload.js';

const uploadsDir = path.resolve(process.cwd(), 'uploads');

export async function savePhoto(upload: PhotoUpload): Promise<PhotoKey> {
  await mkdir(uploadsDir, { recursive: true });
  const candidate = `${randomUUID()}.${extensionFor(upload.contentType)}`;
  if (!isPhotoKey(candidate)) {
    throw new Error('Could not store the photo');
  }
  await writeFile(photoPath(candidate), upload.bytes);
  return candidate;
}

export async function readPhotoFile(
  key: PhotoKey,
): Promise<{ bytes: Buffer; contentType: ImageType } | null> {
  const extension = key.slice(key.lastIndexOf('.') + 1);
  const contentType = imageTypeFor(extension);
  if (!contentType) return null;
  try {
    return { bytes: await readFile(photoPath(key)), contentType };
  } catch (error) {
    if (isMissing(error)) return null;
    throw error;
  }
}

export async function removePhotoFile(key: PhotoKey): Promise<void> {
  await rm(photoPath(key), { force: true });
}

function photoPath(key: PhotoKey): string {
  const full = path.resolve(uploadsDir, key);
  const root = uploadsDir.endsWith(path.sep)
    ? uploadsDir
    : `${uploadsDir}${path.sep}`;
  if (!full.startsWith(root)) {
    throw new Error('Could not read the photo');
  }
  return full;
}

function isMissing(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === 'ENOENT'
  );
}
