import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseHandle } from '../db/client.js';

/**
 * 延迟清理家庭图片库中 `reference_count=0` 且创建超过 24 小时的图片。
 * 删除前必须确认没有任何订单快照仍引用该图片的相对路径。
 */
export function cleanupUnreferencedUploads(database: DatabaseHandle, uploadDir: string, now = Date.now()): number {
  const threshold = new Date(now - 24 * 60 * 60 * 1000).toISOString();
  const rows = database.sqlite.prepare(`
    SELECT id, relative_path AS relativePath
    FROM dish_images
    WHERE reference_count = 0 AND created_at < ?
      AND NOT EXISTS (SELECT 1 FROM dishes WHERE dishes.image_id = dish_images.id)
      AND NOT EXISTS (SELECT 1 FROM order_items WHERE snapshot_json LIKE '%' || dish_images.relative_path || '%')
  `).all(threshold) as Array<{ id: string; relativePath: string }>;
  const remove = database.sqlite.prepare('DELETE FROM dish_images WHERE id = ? AND reference_count = 0');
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
