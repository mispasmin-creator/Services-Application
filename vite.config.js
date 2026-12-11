import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { manageUsers } from './api/manage-users.js'

function localUserManagement(mode) {
  return {
    name: 'local-user-management',
    configureServer(server) {
      const env = loadEnv(mode, server.config.envDir, ['SUPABASE_', 'VITE_SUPABASE_URL'])
      server.middlewares.use(async (req, res, next) => {
        if (req.url?.split('?')[0] !== '/api/manage-users') return next()

        const reply = {
          setHeader: (name, value) => res.setHeader(name, value),
          status(code) {
            res.statusCode = code
            return reply
          },
          json(body) {
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify(body))
          },
          end: () => res.end(),
        }

        if (!/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i.test(req.headers.host || '') ||
            !['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress)) {
          return reply.status(403).json({ error: 'Open User Management from localhost.' })
        }

        if (req.method === 'POST' && req.headers['content-type']?.toLowerCase().startsWith('application/json')) {
          try {
            const chunks = []
            let size = 0
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
              size += chunk.length
              if (size > 64 * 1024) {
                req.resume()
                return reply.status(413).json({ error: 'Request is too large.' })
              }
              chunks.push(chunk)
            }
            req.body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          } catch {
            return reply.status(400).json({ error: 'Invalid JSON request.' })
          }
        }
        await manageUsers(req, reply, env)
      })
    },
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss(), localUserManagement(mode)],

  // ⚡ Build optimization
  build: {
    target: 'esnext',
    minify: 'terser',
    terserOptions: {
      compress: { drop_console: true, passes: 2 },
      mangle: true,
    },
    rollupOptions: {
      output: {
        manualChunks(id) {
          // Split vendors into separate chunks for better caching
          if (id.includes('node_modules/react')) return 'vendor-react';
          if (id.includes('node_modules/zustand')) return 'vendor-zustand';
          if (id.includes('node_modules/lucide-react')) return 'vendor-ui';
          if (id.includes('node_modules/framer-motion')) return 'vendor-ui';
          if (id.includes('node_modules/recharts')) return 'vendor-ui';
          if (id.includes('node_modules/react-hook-form')) return 'vendor-forms';
          if (id.includes('node_modules/react-router-dom')) return 'vendor-router';
        }
      }
    },
    // Disable CSS inlining for large apps
    cssCodeSplit: true,
    // Reduce chunk size warnings
    chunkSizeWarningLimit: 1000,
    // Enable compression
    reportCompressedSize: false,
  },

  // ⚡ Dev server optimization
  server: {
    middlewareMode: false,
    hmr: {
      protocol: 'ws',
      host: 'localhost',
      port: 5173,
    }
  }
}))
