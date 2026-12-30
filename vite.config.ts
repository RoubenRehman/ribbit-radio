import basicSsl from '@vitejs/plugin-basic-ssl'
import {defineConfig} from 'vite'

export default defineConfig(({mode}) => ({
  // Relative paths work both on the custom domain and under github.io/ribbit-radio/.
  base: './',
  // Browsers only allow the mic over HTTPS, so other devices on the LAN need a certificate.
  plugins: mode === 'lan' ? [basicSsl()] : []
}))
