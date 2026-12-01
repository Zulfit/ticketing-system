import { readPhotoFile, removePhotoFile, savePhoto } from './photo-files.js';

describe('photo files', () => {
  it('returns the bytes that were stored and nothing after removal', async () => {
    const bytes = Buffer.from('stored-photo');
    const key = await savePhoto({
      bytes,
      fileName: 'leak.jpg',
      contentType: 'image/jpeg',
    });

    const stored = await readPhotoFile(key);
    expect(stored?.contentType).toBe('image/jpeg');
    expect(stored?.bytes).toEqual(bytes);

    await removePhotoFile(key);
    expect(await readPhotoFile(key)).toBeNull();
    await removePhotoFile(key);
  });
});
