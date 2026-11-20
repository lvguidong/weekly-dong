import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import viteCompression from 'vite-plugin-compression';
import fs from 'fs';
import path from 'path';

const DATA_DIR = path.resolve(__dirname, 'data');

export default defineConfig({
  plugins: [
    react(),
    // 把构建期生成的 data/*.json 作为静态资源写入产物，供前端 fetch('./data/resources.json')。
    {
      name: 'copy-data',
      apply: 'build',
      generateBundle() {
        if (!fs.existsSync(DATA_DIR)) return;
        for (const f of fs.readdirSync(DATA_DIR)) {
          if (!f.endsWith('.json') || f.startsWith('_')) continue;
          this.emitFile({
            type: 'asset',
            fileName: `data/${f}`,
            source: fs.readFileSync(path.join(DATA_DIR, f)),
          });
        }
      },
    },
    // 预压缩 JSON 数据；CDN / Pages 解压后传输 ~1.5MB，满足索引体积目标。
    viteCompression({ algorithm: 'gzip', filter: /\.(json|js|css|html)$/i, threshold: 1024, deleteOriginFile: false }),
    viteCompression({ algorithm: 'brotliCompress', filter: /\.(json|js|css|html)$/i, threshold: 1024, deleteOriginFile: false }),
  ],
  base: './',
  define: { 'import.meta.env.BUILD_TIME': JSON.stringify(new Date().toISOString()) },
  build: { target: 'es2022', outDir: 'dist' },
  server: { host: '127.0.0.1' },
});
