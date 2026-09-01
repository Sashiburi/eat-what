import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseHandle } from '../db/client.js';

export function cleanupUnreferencedUploads(database: DatabaseHandle, uploadDir: string, now = Date.now()): number {
  const threshold = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const rows = database.sqlite.prepare(`
    SELECT id, relative_path AS relativePath
    FROM uploads
    WHERE referenced = 0 AND created_at < ?
      AND NOT EXISTS (SELECT 1 FROM dishes WHERE image_url = '/uploads/' || uploads.relative_path)
      AND NOT EXISTS (SELECT 1 FROM order_items WHERE snapshot_json LIKE '%' || uploads.relative_path || '%')
  `).all(threshold) as Array<{ id: string; relativePath: string }>;
  const remove = database.sqlite.prepare('DELETE FROM uploads WHERE id = ? AND referenced = 0');
  let count = 0;
  for (const row of rows) {
    const filePath = path.resolve(uploadDir, row.relativePath);
    if (!filePath.startsWith(path.resolve(uploadDir) + path.sep)) continue;
    try {
      fs.unlinkSync(filePath);
      count += Number(remove.run(row.id).changes);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') count += Number(remove.run(row.id).changes);
    }
  }
  return count;
}
