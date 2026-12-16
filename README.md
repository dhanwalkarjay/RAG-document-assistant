# RAG Pipeline

An end-to-end retrieval-augmented generation (RAG) application for asking questions about uploaded documents. Users upload knowledge-base files, receive answers grounded in semantically retrieved passages, and inspect numbered citations in the chat interface. The React frontend connects to Supabase Edge Functions; the deployed backend uses Gemini Embedding 2 to create embeddings and Gemini to generate answers.

> **Deployment note:** The frontend and Supabase client are in this repository. The Supabase database and Edge Function implementation are deployed separately, so backend source and credentials are not included here. Configure `.env` with the URL and publishable key for the Supabase project running the `ingest` and `chat` functions to use the complete application.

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

The database and Edge Function implementation are deployed in Supabase and are not checked into this frontend repository.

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

The Vite development server exposes `POST /api/query`. It checks Upstash Redis first using a SHA-256 key derived from the `all` document scope and normalized question. Cache hits bypass both Supabase and the 800 ms simulated generation delay; misses perform the real Supabase vector search, simulate generation, and cache the result for 24 hours. It does not call Gemini during load testing. The endpoint returns `cached: true` or `cached: false`; Upstash variables are server-only and must not use a `VITE_` prefix.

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

The Edge Function and database implementations are managed in Supabase and are not part of this repository. Keep the Gemini API key and other server-side secrets in Supabase Edge Function secrets. Upstash credentials are used only by the local Vite development server and must never be exposed to browser code.

## Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Type-check the app and create a production build |
| `npm run preview` | Preview the production build locally |
| `npm run lint` | Run Oxlint |

## Project layout

```text
src/
  api.ts                 Supabase client calls and shared API types
  App.tsx                Main application layout
  components/
    Chat.tsx             Question form, conversation, and source citations
    Documents.tsx        Document upload and indexed-document list
  index.css              Tailwind theme and color settings
demo-docs/
  globex/                Sample Globex policy documents
  northwind/             Sample Northwind policy and handbook documents
```

## Resume bullets

These XYZ-style bullets describe the complete application, including the separately deployed Supabase backend. Add measured usage or quality metrics only if you have collected them.

- Delivered end-to-end RAG question answering, measured by the complete upload-to-cited-answer flow, by integrating a React/TypeScript interface with Supabase Edge Functions, Gemini Embedding 2, and Gemini answer generation.
- Made uploaded Markdown and text documents searchable by retrieving relevant source chunks in response to questions, by embedding document chunks with Gemini Embedding 2 and indexing them in Supabase.
- Improved answer verifiability, measured by showing the source excerpt behind each numbered citation, by linking generated answer markers to interactive source previews in the chat UI.
- Prepared a realistic policy-Q&A demo corpus, measured by 21 Markdown documents across two fictional organizations, by adding policy and handbook examples under `demo-docs/`.