# RAG Pipeline

A retrieval-augmented generation (RAG) document-question-answering project. It is designed to let users upload knowledge-base documents, ask questions grounded in those documents, and inspect the source passages behind an answer. The React frontend provides the document and chat experience and calls a Supabase backend for ingestion and question answering.

> **Implementation status:** This repository currently contains the frontend and Supabase client calls—not the complete RAG pipeline. The database setup and `ingest` / `chat` Edge Functions are not included, so document ingestion, retrieval, and generated answers will not work end to end until those backend components are implemented and deployed.

## Features

- Upload Markdown (`.md`) and plain-text (`.txt`) files.
- View indexed document names and their chunk counts.
- Ask questions through a chat interface.
- Inspect source passages by selecting citation markers in an answer.
- Browse 21 sample policy and handbook documents across the Northwind and Globex demo collections.
- Adapt to the operating system's light or dark color preference.

## How the RAG pipeline is designed to work

The intended flow grounds generated answers in the uploaded documents rather than relying only on a language model's general knowledge:

1. **Ingest documents:** A user uploads a `.md` or `.txt` file. The frontend sends its name and text to the Supabase `ingest` Edge Function.
2. **Prepare and index content:** The backend should split the document into chunks, create embeddings, and store the document and searchable chunks in Supabase. This backend processing is not implemented in this repository.
3. **Retrieve relevant context:** The `chat` Edge Function should embed a user's question and retrieve the most relevant document chunks. Retrieval and vector search are not implemented here.
4. **Generate a grounded answer:** The backend should provide the retrieved passages to a language model and return an answer with source references. Model configuration and answer generation are not included.
5. **Show citations:** The frontend renders numbered answer citations as interactive controls that reveal the corresponding source passages.

## Technology

- React 19 and TypeScript
- Vite
- Tailwind CSS 4
- Supabase JavaScript client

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

3. Set the Supabase project URL and publishable key in `.env`:

   ```dotenv
   VITE_SUPABASE_URL=https://your-project.supabase.co
   VITE_SUPABASE_PUBLISHABLE_KEY=your-supabase-publishable-key
   ```

4. Start the development server:

   ```bash
   npm run dev
   ```

   Open the local URL printed by Vite. The interface can be explored locally, but document and chat operations require the backend described below.

## Backend integration

The client in `src/api.ts` expects a Supabase backend with:

- A `documents` table containing document IDs and titles.
- A `document_chunks` relation that can be counted for each document.
- An `ingest` Edge Function accepting `{ "title": "...", "content": "..." }`.
- A `chat` Edge Function accepting `{ "question": "..." }` and returning `{ "answer": "...", "sources": [...] }`.

Each source is expected to include a `title`, `content`, and `similarity`. The chat UI uses numbered markers such as `[1]` in the answer to link to the corresponding source.

The client calls for listing documents, ingestion, and chat are marked with TODOs in `src/api.ts`. This repository does not provide database migrations, chunking or embedding logic, vector search, prompt construction, model configuration, or Edge Function implementations. Configure those pieces in your own Supabase project before using the app for end-to-end retrieval-augmented generation.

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

These bullets describe the implementation in this repository. Add real user, test, or performance metrics only if you have measured them.

- Built a document-Q&A frontend, covering four workflows (file upload, document/chunk browsing, question submission, and source inspection), by implementing typed React components and Supabase client calls.
- Made answer provenance inspectable, with numbered citations opening their matching source excerpts, by mapping answer markers to interactive controls in the chat UI.
- Seeded a policy-Q&A demo corpus with 21 Markdown documents across two fictional organizations by adding policy and handbook examples under `demo-docs/`.