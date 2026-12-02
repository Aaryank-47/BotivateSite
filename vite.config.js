import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { loadEnv } from 'vite'

// Dev-only: serve /api/whatsapp locally (production uses Supabase Edge Function `whatsapp`).
// Wrapped in try/catch so a handler exception can never kill the dev server.
const whatsappDevApi = () => ({
  name: 'whatsapp-dev-api',
  configureServer(server) {
    Object.assign(process.env, loadEnv(server.config.mode, process.cwd(), ''))
    server.middlewares.use('/api/whatsapp', async (req, res) => {
      try {
        const { default: handler } = await server.ssrLoadModule('/api/whatsapp.js')
        await handler(req, res)
      } catch (e) {
        console.error('[WhatsApp dev middleware] handler crashed:', e)
        if (!res.headersSent) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ ok: false, error: `Dev handler crashed: ${e?.message || e}` }))
        }
      }
    })
  },
})

// Dev-only: local twin of the Supabase `whatsapp-reminders` Edge Function.
// Opt-in via WHATSAPP_LOCAL_REMINDERS=true — local and Supabase share one DB, so running
// both would send every reminder twice.
const whatsappDevReminders = () => ({
  name: 'whatsapp-dev-reminders',
  configureServer(server) {
    const env = loadEnv(server.config.mode, process.cwd(), '')
    if (env.WHATSAPP_LOCAL_REMINDERS !== 'true') return
    Object.assign(process.env, env)

    let last = Date.now()
    let running = false
    const tick = async () => {
      if (running) return
      running = true
      const end = Date.now()
      const start = Math.max(last, end - 60 * 60 * 1000)
      try {
        const { runReminders } = await server.ssrLoadModule('/api/whatsapp-reminders.js')
        const r = await runReminders(start, end)
        if (r.checklists || r.delegations) console.log('[reminders]', r)
        last = end
      } catch (e) {
        console.error('[reminders] run failed, will retry this window:', e?.message || e)
      } finally {
        running = false
      }
    }
    const timer = setInterval(tick, 60 * 1000)
    server.httpServer?.on('close', () => clearInterval(timer))
    console.log('[reminders] local WhatsApp reminder scheduler ON (every 1 min)')
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    whatsappDevApi(),
    whatsappDevReminders(),
  ],
  server: {
    host: true
  },
  optimizeDeps: {
    // pre-bundle the PDF reader so the first quotation upload does not trigger a dev re-optimization
    include: ["pdfjs-dist"],
  },
  base: "/",
  build: {
    outDir: "dist",
  },
})
