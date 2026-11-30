import { defineConfig, loadEnv, type Plugin } from 'vite';

/**
 * `/ci/endpoint.json` (AC-68): where the CI script finds the capture service,
 * written from VITE_CHECK_URL at build time, so a move of the hub needs only
 * a page deploy. Without the value the file says `url: null`.
 */
export function endpointFile(url: string | undefined): Plugin {
  return {
    name: 'heard-as-check-endpoint',
    generateBundle() {
      const clean = url && /^https?:\/\//.test(url) ? url.replace(/\/+$/, '') : null;
      this.emitFile({ type: 'asset', fileName: 'ci/endpoint.json', source: `${JSON.stringify({ url: clean })}\n` });
    },
  };
}

export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [endpointFile(process.env.VITE_CHECK_URL ?? loadEnv(mode, process.cwd(), 'VITE_').VITE_CHECK_URL)],
  build: {
    outDir: 'dist',
    sourcemap: true,
    target: 'es2022',
  },
}));
