import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import process from 'node:process'
const backend = process.env.ESERBISYO_BACKEND_URL || 'http://127.0.0.1:3000'
export default defineConfig({
  plugins:[react()],
  server:{host:'127.0.0.1',port:5173,strictPort:true,proxy:{'/api':backend,'/uploads':backend}}
})
