import react from '@vitejs/plugin-react'
import { createHash } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { Ratelimit } from '@upstash/ratelimit'
import { Redis } from '@upstash/redis'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig, loadEnv, type Plugin } from 'vite'

function loadTestQueryEndpoint(
  supabaseUrl: string,
  publishableKey: string,
  redisUrl: string,
  redisToken: string,
): Plugin {
  const supabase =
    supabaseUrl && publishableKey ? createClient(supabaseUrl, publishableKey) : null
  let redis: Redis | null = null
  let ratelimit: Ratelimit | null = null
  let redisConfigurationError: string | null = null
  if (!redisUrl || !redisToken) {
    redisConfigurationError = 'Set UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN to enable query caching and rate limiting.'
  } else {
    try {
      if (new URL(redisUrl).protocol !== 'https:') throw new Error()
      redis = new Redis({ url: redisUrl, token: redisToken })
      ratelimit = new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(10, '60 s'),
        analytics: true,
      })
    } catch {
      redisConfigurationError = 'UPSTASH_REDIS_REST_URL must be a valid HTTPS REST URL.'
    }
  }

  let cachedEmbedding: {
    question: string
    promise: Promise<number[] | null>
  } | undefined

  function parseEmbedding(value: unknown): number[] {
    const parsed: unknown = typeof value === 'string' ? JSON.parse(value) : value
    if (
      !Array.isArray(parsed) ||
      parsed.length !== 768 ||
      !parsed.every((item) => typeof item === 'number' && Number.isFinite(item))
    ) {
      throw new Error('The saved query embedding is not a valid 768-dimensional vector.')
    }
    return parsed
  }

  async function getEmbedding(question: string): Promise<number[] | null> {
    if (!supabase) throw new Error('Supabase URL or publishable key is not configured.')

    if (!cachedEmbedding || cachedEmbedding.question !== question) {
      const current = {
        question,
        promise: (async () => {
          const { data, error } = await supabase
            .from('demo_queries')
            .select('embedding')
            .eq('q', question)
            .maybeSingle()

          if (error) throw new Error(`Could not read the saved query embedding: ${error.message}`)
          if (data) return parseEmbedding(data.embedding)

          const { data: chunk, error: chunkError } = await supabase
            .from('document_chunks')
            .select('embedding')
            .order('document_id')
            .order('chunk_index')
            .limit(1)
            .maybeSingle()

          if (chunkError) throw new Error(`Could not read a stored document embedding: ${chunkError.message}`)
          return chunk ? parseEmbedding(chunk.embedding) : null
        })(),
      }
      cachedEmbedding = current
    }

    const current = cachedEmbedding
    try {
      const embedding = await current.promise
      if (!embedding && cachedEmbedding === current) cachedEmbedding = undefined
      return embedding
    } catch (error) {
      if (cachedEmbedding === current) cachedEmbedding = undefined
      throw error
    }
  }

  return {
    name: 'load-test-query-endpoint',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url?.split('?')[0] !== '/api/query') {
          next()
          return
        }

        if (req.method !== 'POST') {
          res.statusCode = 405
          res.setHeader('Allow', 'POST')
          res.end()
          return
        }

        const respond = (status: number, body: unknown) => {
          res.statusCode = status
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(body))
        }

        void (async () => {
          const chunks: Buffer[] = []
          for await (const chunk of req) chunks.push(Buffer.from(chunk))

          let body: unknown
          try {
            body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
          } catch {
            respond(400, { error: 'Request body must be valid JSON.' })
            return
          }

          if (
            typeof body !== 'object' ||
            body === null ||
            !('question' in body) ||
            typeof body.question !== 'string' ||
            !body.question.trim()
          ) {
            respond(400, { error: 'A non-empty question is required.' })
            return
          }

          if (!supabase) {
            respond(503, { error: 'Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY to enable this endpoint.' })
            return
          }

          if (!redis || !ratelimit) {
            respond(503, { error: redisConfigurationError ?? 'Redis cache configuration is invalid.' })
            return
          }

          try {
            const forwardedFor = req.headers['x-forwarded-for']
            const ip =
              (Array.isArray(forwardedFor) ? forwardedFor[0] : forwardedFor)
                ?.split(',')[0]
                ?.trim() || req.socket.remoteAddress || 'anonymous'
            const {
              success,
              limit,
              remaining,
              reset,
            } = await ratelimit.limit(`rag_limit:${ip}`)
            res.setHeader('X-RateLimit-Limit', limit)
            res.setHeader('X-RateLimit-Remaining', remaining)
            if (!success) {
              respond(429, {
                error: 'Rate limit exceeded. Try again shortly.',
                retryAfter: Math.max(0, Math.ceil((reset - Date.now()) / 1000)),
              })
              return
            }

            const question = body.question.trim()
            const normalized = `all:${question.toLowerCase()}`
            const cacheKey = `rag:query:${createHash('sha256').update(normalized).digest('hex')}`
            const cached = await redis.get<{ answer: string; sources: unknown[] }>(cacheKey)
            if (cached !== null) {
              respond(200, { ...cached, cached: true })
              return
            }

            const queryEmbedding = await getEmbedding(question)
            if (!queryEmbedding) {
              respond(428, {
                error: 'No saved query or document embedding is available for vector search.',
              })
              return
            }

            const { data: sources, error } = await supabase.rpc('match_chunks', {
              query_embedding: queryEmbedding,
              match_threshold: 0.6,
              match_count: 5,
            })
            if (error) throw new Error(`Supabase vector search failed: ${error.message}`)

            await new Promise((resolve) => setTimeout(resolve, 800))
            const result = { answer: 'Simulated answer for load testing.', sources: sources ?? [] }
            await redis.set(cacheKey, result, { ex: 86400 })
            respond(200, { ...result, cached: false })
          } catch (error) {
            console.error('Load-test rate limit, query, or cache failed:', error)
            respond(502, { error: 'The Supabase-backed load-test rate limit, query, or cache failed.' })
          }
        })().catch((error: unknown) => {
          console.error('Load-test request failed:', error)
          if (!res.headersSent) respond(500, { error: 'The load-test endpoint failed.' })
        })
      })
    },
  }
}

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), ['VITE_', 'UPSTASH_REDIS_REST_'])
  return {
    plugins: [
      react(),
      tailwindcss(),
      loadTestQueryEndpoint(
        env.VITE_SUPABASE_URL,
        env.VITE_SUPABASE_PUBLISHABLE_KEY,
        env.UPSTASH_REDIS_REST_URL,
        env.UPSTASH_REDIS_REST_TOKEN,
      ),
    ],
  }
})
