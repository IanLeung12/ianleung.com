import { defineConfig } from 'vite'
import blog from './scripts/blog.js'

export default defineConfig({
  root: 'src',
  publicDir: '../public',
  plugins: [blog()],
  build: {
    outDir: '../dist'
  }
})
