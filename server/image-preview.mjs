import { randomUUID } from 'node:crypto';
import { access, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';

const pending = new Map();

async function createPreview(source, directory, target, size) {
  const edge = size === 'thumb' ? 480 : 1200;
  const data = await sharp(source, { limitInputPixels: 64_000_000 })
    .rotate()
    .resize(edge, edge, { fit: 'inside', withoutEnlargement: true })
    .webp({ quality: size === 'thumb' ? 78 : 86 })
    .toBuffer();

  // Two preview servers can share the same upload directory.
  const temp = target + '.' + randomUUID();
  try {
    await mkdir(directory, { recursive: true });
    await writeFile(temp, data);
    await rename(temp, target);
  } catch (error) {
    await rm(temp, { force: true }).catch(() => {});
    console.warn('Image preview cache unavailable:', error.code);
  }
  return data;
}

// Only called after the same access check as the original. Upload names are immutable.
export async function readPreview(root, filename, size) {
  const source = join(root, filename);
  const directory = join(root, '.previews');
  const target = join(directory, filename + '.' + size + '.webp');
  await access(source);
  try {
    return await readFile(target);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  if (!pending.has(target)) {
    pending.set(target, createPreview(source, directory, target, size)
      .finally(() => pending.delete(target)));
  }
  return pending.get(target);
}
