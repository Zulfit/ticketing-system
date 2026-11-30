import { BadRequestException } from '@nestjs/common';
import path from 'node:path';

export const maxPhotoBytes = 5 * 1024 * 1024;

const extensionByType = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/gif': 'gif',
  'image/webp': 'webp',
} as const;

const typeByExtension = {
  jpg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
} as const;

export type ImageType = keyof typeof extensionByType;

export type PhotoUpload = {
  bytes: Buffer;
  fileName: string;
  contentType: ImageType;
};

export type IncomingPhoto = {
  buffer?: Buffer;
  size?: number;
  mimetype?: string;
  originalname?: string;
};

const keyPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|gif|webp)$/;

export type PhotoKey = string & { readonly __brand: 'PhotoKey' };

export function isPhotoKey(value: string): value is PhotoKey {
  return keyPattern.test(value);
}

export function extensionFor(contentType: ImageType): string {
  return extensionByType[contentType];
}

export function imageTypeFor(extension: string): ImageType | null {
  if (!isExtension(extension)) return null;
  return typeByExtension[extension];
}

export function parsePhotoUpload(file: IncomingPhoto | undefined): PhotoUpload {
  if (!file?.buffer || !isImageType(file.mimetype)) {
    throw new BadRequestException('Only an image can be added');
  }
  if (
    file.buffer.length > maxPhotoBytes ||
    (file.size !== undefined && file.size > maxPhotoBytes)
  ) {
    throw new BadRequestException('A photo over 5 MB is refused');
  }
  const contentType = file.mimetype;
  const base = path.basename(file.originalname ?? '').trim();
  return {
    bytes: file.buffer,
    fileName: base.length > 0 ? base : `photo.${extensionByType[contentType]}`,
    contentType,
  };
}

function isImageType(value: string | undefined): value is ImageType {
  return value !== undefined && Object.hasOwn(extensionByType, value);
}

function isExtension(value: string): value is keyof typeof typeByExtension {
  return Object.hasOwn(typeByExtension, value);
}
