import { defineConfig } from 'vite'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig({
  plugins: [viteSingleFile()],
  assetsInclude: ['**/*.psd'],
  server: { port: 3000 },
})
