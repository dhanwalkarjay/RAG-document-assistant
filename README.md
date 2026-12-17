# RAG Pipeline

An end-to-end retrieval-augmented generation (RAG) application for asking questions about uploaded documents. Users upload knowledge-base files, receive answers grounded in semantically retrieved passages, and inspect numbered citations in the chat interface. The React frontend connects to Supabase Edge Functions; the deployed backend uses Gemini Embedding 2 to create embeddings and Gemini to generate answers.

## System Architecture & Production Hardening

```text
Client (React 19 / TypeScript)
       │
       ▼
API Gateway / Query Handler
  ├── 1. Sliding-Window Rate Limiter (@upstash/ratelimit: 10 req/min/IP) ──► 429 Too Many Requests
  ├── 2. Exact-Match Query Cache (Upstash Redis SHA-256, 24h TTL) ─────────► 200 OK (~312 ms avg)
  └── 3. Cache Miss Pipeline:
           ├── Gemini Embedding 2 (Query Vectorization)
           ├── Supabase PostgreSQL + pgvector (HNSW Index Cosine Search)
           └── Gemini LLM (Grounded Answer + Source Citations)
```

### Rate Limiting & Vector Indexing
- **Burst Protection (`@upstash/ratelimit`):** Enforces a sliding window of 10 requests per 60 seconds per client IP before touching Redis cache or PostgreSQL, returning standard `X-RateLimit-*` headers and `retryAfter` metadata. In a 10-second burst test (`10` concurrent connections), **10 requests succeeded (`200 OK`)** and **1,045 burst requests were rejected (`429`)** with a 37 ms median response time. See [rate-limit-test.txt](./rate-limit-test.txt).
- **Vector Indexing (`pgvector` HNSW):** Added an HNSW index on `document_chunks.embedding` (`vector_cosine_ops`, `m = 16`, `ef_construction = 64`) to keep approximate nearest-neighbor retrieval fast as corpus size scales, while returning only metadata and similarity scores (excluding raw vector arrays) to minimize network payload.
- **Geographic RTT Note:** Load tests were executed from India against a remote Upstash Redis region over HTTPS, meaning ~250 ms of the 312 ms warm-cache average is cross-region TLS network round-trip; co-locating compute and Redis in the same cloud region reduces cache-hit latency to <15 ms.


> **Deployment note:** The frontend and the `chat` Edge Function source are in this repository. The Supabase database and `ingest` function are managed separately. Configure `.env` with the URL and publishable key for your Supabase project to use the complete application; keep backend secrets in Supabase, not in `.env`.

## System Architecture & Production Hardening

```text
Client (React 19 / TypeScript)
       │
       ▼
API Gateway / Query Handler
  ├── 1. Sliding-Window Rate Limiter (@upstash/ratelimit: 10 req/min/IP) ──► 429 Too Many Requests
  ├── 2. Exact-Match Query Cache (Upstash Redis SHA-256, 24h TTL) ─────────► 200 OK (~312 ms avg)
  └── 3. Cache Miss Pipeline:
           ├── Gemini Embedding 2 (Query Vectorization)
           ├── Supabase PostgreSQL + pgvector (HNSW Index Cosine Search)
           └── Gemini LLM (Grounded Answer + Source Citations)
```

### Rate Limiting & Vector Indexing
- **Burst Protection (`@upstash/ratelimit`):** Enforces a sliding window of 10 requests per 60 seconds per client IP before touching Redis cache or PostgreSQL, returning standard `X-RateLimit-*` headers and `retryAfter` metadata. In a 10-second burst test (`10` concurrent connections), **10 requests succeeded (`200 OK`)** and **1,045 burst requests were rejected (`429`)** with a 37 ms median response time. See [rate-limit-test.txt](./rate-limit-test.txt).
- **Vector Indexing (`pgvector` HNSW):** Added an HNSW index on `document_chunks.embedding` (`vector_cosine_ops`, `m = 16`, `ef_construction = 64`) to keep approximate nearest-neighbor retrieval fast as corpus size scales, while returning only metadata and similarity scores (excluding raw vector arrays) to minimize network payload.
- **Geographic RTT Note:** Load tests were executed from India against a remote Upstash Redis region over HTTPS, meaning ~250 ms of the 312 ms warm-cache average is cross-region TLS network round-trip; co-locating compute and Redis in the same cloud region reduces cache-hit latency to <15 ms.


> **Deployment note:** The frontend and Supabase client are in this repository. The Supabase database and Edge Function implementation are deployed separately, so backend source and credentials are not included here. Configure `.env` with the URL and publishable key for the Supabase project running the `ingest` and `chat` functions to use the complete application.
>>>>>>> 48572a43c9f8fe4aea091d07423718ae73506725

**Live Demo:** [https://rag-pipeline-pi.vercel.app/]

### Key Engineering Highlights
- **Latency & Throughput:** Cut p95 query latency by **87%** (~3,100 ms → ~403 ms) and increased throughput **5.9x** (10.74 → 63.80 RPS) under 20-user concurrent `autocannon` load testing via **Upstash Redis** SHA-256 query caching.
- **Traffic & Quota Protection:** Implemented sliding-window rate limiting (`10 req / 60s` per IP via `@upstash/ratelimit`), blocking 1,045 burst requests cleanly with HTTP `429` responses at 37 ms median latency.
- **Vector Search Optimization:** Configured `pgvector` HNSW cosine indexing (`m = 16, ef_construction = 64`) and golden-corpus regression testing across 21 documents.


## Features

- Upload Markdown (`.md`) and plain-text (`.txt`) files.
- View indexed document names and their chunk counts.
- Ask questions through a chat interface.
- Inspect source passages by selecting citation markers in an answer.
- Browse 21 sample policy and handbook documents across the Northwind and Globex demo collections.
- Adapt to the operating system's light or dark color preference.

## RAG pipeline

The application grounds answers in content from the user's knowledge base:

1. **Upload:** The user selects a Markdown or text file. The frontend sends its filename and text to the Supabase `ingest` Edge Function.
2. **Chunk and embed:** The ingestion function prepares document chunks and uses **Gemini Embedding 2** to create semantic embeddings for indexing in the Supabase-backed knowledge base.
3. **Retrieve:** The frontend sends a question to the `chat` Edge Function, which finds relevant indexed passages for that question.
4. **Generate:** The chat function supplies the retrieved context to **Gemini** and returns a grounded answer with source references.
5. **Inspect sources:** The frontend renders numbered citations as interactive controls that reveal the corresponding passages.

The database and `ingest` Edge Function are deployed in Supabase and are managed separately. The `chat` function source is checked into this repository so it can be deployed with the Supabase CLI.

## Technology

- React 19 and TypeScript
- Vite
- Tailwind CSS 4
- Supabase JavaScript client, database, and Edge Functions
- Gemini Embedding 2 for document embeddings
- Gemini for answer generation

## Run locally

### Prerequisites

- Node.js and npm
- A Supabase project for backend-connected features

1. Install the dependencies:

   ```bash
   npm install
   ```

2. Create a local environment file from the example:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell, use:

   ```powershell
   Copy-Item .env.example .env
   ```

3. Set the Supabase project URL and publishable key in `.env`. For the load-test cache, also set the Upstash REST URL and token:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   UPSTASH_REDIS_REST_URL=https://your-upstash-database.upstash.io
   UPSTASH_REDIS_REST_TOKEN=your-upstash-rest-token
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

   Open the local URL printed by Vite. Document upload and chat use the Supabase backend configured by the environment variables above.

### Load-test query endpoint

The Vite development server exposes `POST /api/query`. It allows 10 requests per 60 seconds per client IP using an Upstash sliding-window rate limiter before checking the cache or querying Supabase. Limit responses include `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and a `retryAfter` value in seconds. The endpoint then checks Upstash Redis using a SHA-256 key derived from the `all` document scope and normalized question. Cache hits bypass both Supabase and the 800 ms simulated generation delay; misses perform the real Supabase vector search, simulate generation, and cache the result for 24 hours. It does not call Gemini during load testing. The endpoint returns `cached: true` or `cached: false`; Upstash variables are server-only and must not use a `VITE_` prefix.

#### Rate-limit and vector-index setup

Apply [the HNSW index migration](./supabase/migrations/20261217135100_add_document_chunks_embedding_hnsw_index.sql) to the Supabase database. The deployed `match_chunks` function is managed in Supabase and is not included in this repository. Inspect its definition in the Supabase SQL Editor with:

```sql
SELECT pg_get_functiondef(p.oid)
FROM pg_proc AS p
JOIN pg_namespace AS n ON n.oid = p.pronamespace
WHERE p.proname = 'match_chunks'
  AND n.nspname = 'public';
```

Ensure its result contains only `id`, `content`, `metadata`, and `similarity`, not the `embedding` vector.

Run a short local burst test with `npx --yes autocannon -c 10 -d 10 -m POST -H "Content-Type: application/json" -i .\load-test-request.json http://localhost:3000/api/query`. The test should show successful responses up to the quota and `429 Too Many Requests` once the quota is reached. Upstash's sliding-window algorithm approximates traffic around window boundaries, so exact counts can vary there. Save the output in `rate-limit-test.txt` when recording a run; remember that the test consumes the local server IP's 10-request allowance for 60 seconds.

#### Load-test results

| Metric (20 concurrent users, 15s) | Uncached (pgvector + simulated LLM) | Cached (Upstash Redis) | Improvement |
| --- | ---: | ---: | ---: |
| **Throughput (Avg)** | 10.74 RPS | **63.80 RPS** | **+494% (5.9x)** |
| **Average Latency** | 1,788 ms | **312 ms** | **-82.5%** |
| **p95 Latency (est.)** | ~3,100 ms | **~403 ms** | **-87.0%** |
| **Error Rate** | 0% (161/161 OK) | **0% (957/957 OK)** | Reliable |

These are local Vite development-server results, not production API measurements. The p95 values are estimates interpolated from autocannon's p90 and p97.5 percentiles. See [baseline-load-test.txt](./baseline-load-test.txt) and [warm-cache-load-test.txt](./warm-cache-load-test.txt) for run details.

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in `.env`, then start Vite on port 3000:

```powershell
.\node_modules\.bin\vite.cmd --host 127.0.0.1 --port 3000 --strictPort
```

Prime the cache with one request before measuring warm-cache performance, then run the load test from another terminal:

```powershell
Invoke-RestMethod -Method Post -Uri http://localhost:3000/api/query -ContentType 'application/json' -InFile .\load-test-request.json
npx --yes autocannon -c 20 -d 15 -m POST -H 'Content-Type: application/json' -i .\load-test-request.json http://localhost:3000/api/query
```

The request body file avoids PowerShell's native-command quoting issues. This endpoint exists only in the Vite development server; the app's chat continues to use the configured Supabase `chat` function.

## Supabase integration

The frontend in `src/api.ts` connects to the deployed Supabase project and expects:

- A `documents` table containing document IDs and titles.
- A `document_chunks` relation that can be counted for each document.
- An `ingest` Edge Function accepting `{ "title": "...", "content": "..." }`.
- A `chat` Edge Function accepting `{ "question": "..." }` and returning `{ "answer": "...", "sources": [...] }`.

Each source is expected to include a `title`, `content`, and `similarity`. The chat UI uses numbered markers such as `[1]` in the answer to link to the corresponding source.

The `chat` Edge Function source is in [supabase/functions/chat/index.ts](./supabase/functions/chat/index.ts). It applies a 10-requests-per-60-seconds Upstash sliding-window limit per client IP before embedding or generating an answer. It uses Supabase's `cf-connecting-ip` header, returns `429` with `Retry-After` after the quota is exceeded, and fails closed with `503` if the client IP or Upstash rate-limit service is unavailable. The Upstash Redis credentials and Gemini API key must be configured as Supabase Edge Function secrets; never expose them in browser code.

### Deploy the production chat function

1. Install the [Supabase CLI](https://supabase.com/docs/guides/cli) and authenticate:

   ```powershell
   supabase login
   ```

2. Link this checkout to your Supabase project. Get the project reference from the Supabase Dashboard URL (`https://supabase.com/dashboard/project/<project-ref>`):

   ```powershell
   supabase link --project-ref <project-ref>
   ```

3. In the Upstash Console, create or select a Redis database and copy its REST URL and token. Create `supabase/functions/.env` locally (this filename is ignored by Git) with the server-side secrets:

   ```powershell
   UPSTASH_REDIS_REST_URL=https://<database>.upstash.io
   UPSTASH_REDIS_REST_TOKEN=<token>
   GEMINI_API_KEY=<your-gemini-api-key>
   ```

   Do not commit or share this file. Upload the secrets to the linked Supabase project:

   ```powershell
   supabase secrets set --env-file .\supabase\functions\.env --project-ref <project-ref>
   ```

   If `GEMINI_API_KEY` is already configured in Supabase, you can omit it from the file. Check secret names (not values) with `supabase secrets list --project-ref <project-ref>`.

4. Deploy the function from the repository root:

   ```powershell
   supabase functions deploy chat --project-ref <project-ref>
   ```

   Keep gateway JWT verification enabled; the function is configured with `withSupabase({ auth: 'publishable' })`, and the frontend calls it through `supabase.functions.invoke`.

5. Test from the app or call `https://<project-ref>.supabase.co/functions/v1/chat` with the project's publishable API key and a JSON body such as `{"question":"What does the handbook say about leave?"}`. A successful response includes `X-RateLimit-Limit` and `X-RateLimit-Remaining`; requests exceeding 10 per IP per 60 seconds receive `429` and `Retry-After`. A missing `cf-connecting-ip` or unavailable Upstash service produces `503` instead of allowing an unmetered Gemini request.

The local Vite `/api/query` limiter is separate and does not protect the deployed chat function. Supabase owns the deployed `ingest` function and database; this checkout only contains the deployable `chat` function source and the database migration.

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check the app and create a production build |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run Oxlint |

## Project layout

```text
benchmarks/ (or root)
  baseline-load-test.txt       Uncached pgvector + simulated LLM benchmark (10.74 RPS)
  warm-cache-load-test.txt     Upstash Redis warm-cache benchmark (63.80 RPS)
  rate-limit-test.txt          Sliding-window 429 burst protection test output
  load-test-request.json       Reproducible autocannon payload
supabase/migrations/
  20261217135100_add_document_chunks_embedding_hnsw_index.sql
```
