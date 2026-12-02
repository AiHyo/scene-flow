// Generate the webp images the pages display from their source files.
// Outputs are committed; neither the build nor CI runs this. Re-run after replacing
// a source image:
//
//   node scripts/optimize-images.mjs
//
// Venue reference PNGs stay in place: their paths are a contract with the backend
// (sample seeding, SAMPLE_VENUES) and back the "下载原图" button. Pages show the
// webp derivatives (see sampleDisplay() in src/data/venueSamples.ts).
import { statSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const ROOT = join(import.meta.dirname, '..', 'public', 'images');

const VENUES = ['01-lawn', '02-graduation', '03-courtyard'].flatMap((v) => [`${v}-before`, `${v}-after`]);

/** source (relative to public/images) → outputs; width only, aspect ratio is kept */
const MANIFEST = [
  ...VENUES.map((name) => ({
    src: `layout-reference/${name}.png`,
    out: [
      { file: `layout-reference/${name}-800.webp`, width: 800, quality: 80 },
      { file: `layout-reference/${name}-1672.webp`, width: 1672, quality: 82 },
    ],
  })),
  // 以下三张的源 PNG 在转换后已删除（页面只用 webp，路径不入库）：换图时把新 PNG 放到该路径再运行，
  // 源文件缺失时脚本跳过、保留已提交的 webp。
  // 默认头像：最大显示约 96px，按 2x 输出
  { src: 'assets/default-avatar.png', out: [{ file: 'assets/default-avatar.webp', width: 256, quality: 85 }] },
  // AI 小猫（透明背景）：最大显示约 112px
  { src: 'assets/sceneflow-ai-cat.png', out: [{ file: 'assets/sceneflow-ai-cat.webp', width: 256, quality: 90, alpha: true }] },
  { src: 'assets/sceneflow-ai-cat-face.png', out: [{ file: 'assets/sceneflow-ai-cat-face.webp', width: 256, quality: 85 }] },
];

const kb = (n) => `${(n / 1000).toFixed(0)} kB`;
for (const { src, out } of MANIFEST) {
  const input = join(ROOT, src);
  let size;
  try {
    size = statSync(input).size;
  } catch {
    console.warn(`skip  ${src} (source missing; outputs left as they are)`);
    continue;
  }
  for (const o of out) {
    const info = await sharp(input)
      .resize({ width: o.width, withoutEnlargement: true })
      .webp({ quality: o.quality, effort: 6, alphaQuality: o.alpha ? 100 : undefined })
      .toFile(join(ROOT, o.file));
    console.log(`${src} (${kb(size)}) → ${o.file} ${info.width}×${info.height} ${kb(info.size)}`);
  }
}
