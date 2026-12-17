// Edge Function: chat
import { withSupabase } from 'npm:@supabase/server@1'
import { GoogleGenAI } from 'npm:@google/genai'
import { Ratelimit } from 'npm:@upstash/ratelimit@2.2.4'
import { Redis } from 'npm:@upstash/redis@1.41.1'

let ratelimit: Ratelimit | undefined

function getRatelimit(): Ratelimit {
  if (ratelimit) return ratelimit

  const url = Deno.env.get('UPSTASH_REDIS_REST_URL')
  const token = Deno.env.get('UPSTASH_REDIS_REST_TOKEN')
  if (!url || !token) {
    throw new Error('UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN must be configured.')
  }

  ratelimit = new Ratelimit({
    redis: new Redis({ url, token }),
    limiter: Ratelimit.slidingWindow(10, '60 s'),
    analytics: true,
    prefix: 'rag:chat:ratelimit',
  })
  return ratelimit
}

const ai = new GoogleGenAI({ apiKey: Deno.env.get('GEMINI_API_KEY') })

async function getRateLimitIdentifier(ip: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(ip))
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  return `ip:${hash}`
}

// Turns texts into 768-number vectors. Many texts in one call = one API request,
// which matters on free-tier rate limits.
async function embed(texts: string[]): Promise<number[][]> {
  const res = await ai.models.embedContent({
    model: 'gemini-embedding-2',
    // one { parts } per text: a plain list of strings gets merged into a single vector
    contents: texts.map((text) => ({ parts: [{ text }] })),
    config: { outputDimensionality: 768 },  // must match vector(768) in the table
  })
  return res.embeddings!.map((e) => e.values!)
}

const SYSTEM_PROMPT = `You answer questions about the user's documents.
Use ONLY the numbered context below. Cite sources inline like [1] or [2].
If the answer is not in the context, say "I don't know based on your documents." Never guess.`

export default {
  fetch: withSupabase({ auth: 'publishable' }, async (req, ctx) => {
    const clientIp = req.headers.get('cf-connecting-ip')?.trim()
    if (!clientIp) {
      return Response.json(
        { error: 'Unable to determine client IP; rate limiting is unavailable.' },
        { status: 503 },
      )
    }

    let rateLimit: Awaited<ReturnType<Ratelimit['limit']>>
    try {
      rateLimit = await getRatelimit().limit(await getRateLimitIdentifier(clientIp))
    } catch (error) {
      console.error('Chat rate limit check failed:', error)
      return Response.json(
        { error: 'Rate limiting service is unavailable. Try again shortly.' },
        { status: 503 },
      )
    }

    const rateLimitHeaders = new Headers({
      'X-RateLimit-Limit': String(rateLimit.limit),
      'X-RateLimit-Remaining': String(rateLimit.remaining),
      'X-RateLimit-Reset': String(Math.ceil(rateLimit.reset / 1000)),
    })
    if (!rateLimit.success) {
      const retryAfter = Math.max(1, Math.ceil((rateLimit.reset - Date.now()) / 1000))
      rateLimitHeaders.set('Retry-After', String(retryAfter))
      return Response.json(
        {
          error: 'Rate limit exceeded. Try again shortly.',
          retryAfter,
        },
        { status: 429, headers: rateLimitHeaders },
      )
    }

    const { question } = await req.json()

    // 1. RETRIEVE — embed the question, find the closest chunks
    const [query_embedding] = await embed([question])
    const { data: chunks } = await ctx.supabase.rpc('match_chunks', {
      query_embedding, match_threshold: 0.6, match_count: 5,
    })

    // 2. AUGMENT — number the chunks so the model can cite them
    const context = (chunks ?? [])
      .map((c, i) => `[${i + 1}] (${c.title})\n${c.content}`)
      .join('\n\n')

    // 3. GENERATE
    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-flash-lite',
      system_instruction: SYSTEM_PROMPT,
      generation_config: { max_output_tokens: 1024 },
      input: `Context:\n${context}\n\nQuestion: ${question}`,
    })
    const answer = interaction.output_text

    return Response.json(
      { answer, sources: chunks },
      { headers: rateLimitHeaders },
    )
  }),
}