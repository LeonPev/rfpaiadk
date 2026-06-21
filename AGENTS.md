Introduction for AI.

## Core Commands

- `source .venv/bin/activate && npm run adk`: start the FastAPI plus ADK backend on port `8001`
- `npm run dev`: start the Vite frontend dev server on port `5173` or the next free port
- `npm run build`: type-check and build the frontend into `dist/`
- `source .venv/bin/activate && npm run check:agents`: verify every builtin ADK agent imports cleanly and exports `root_agent`

## Architecture

- `server.py` mounts the Google ADK FastAPI app under `/adk`, exposes local JSON and document APIs under `/api`, and serves `dist/` in the deployed shape.
- `src/` is the React and TypeScript frontend. API access is concentrated in the client modules there.
- `agents/` contains the builtin workflow agents. Shared agent construction and the output contract live in `agents/ayit_common.py`.
- `app_store.py` manages local JSON-backed state in `data/` for projects, templates, agent overrides, and custom agents.
- `agents/document_rag.py` owns document ingestion, markdown storage, vector search, and project-scoped document search.

## Validation Expectations

- Run `npm run check:agents` after changes under `agents/`, changes to `agents/ayit_common.py`, or backend wiring in `server.py`.
- Run `npm run build` after frontend changes in `src/` and after API contract changes that can affect the UI.

## Pitfalls

- `data/` contains live local state and uploaded-document artifacts; avoid manual edits unless the task specifically targets persisted data.
