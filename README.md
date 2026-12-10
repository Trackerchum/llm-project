# llm-project

## System requirements

Everything runs in Docker on your own machine, the LLMs included, so it needs the software below and enough memory and disk space for the models it pulls.

**Software.** Windows, macOS or Linux, with:

- [Docker](https://www.docker.com/products/docker-desktop/) with Docker Compose v2, using Linux containers. Everything runs inside it.
- [Node](https://nodejs.org/) ≥22 with npm ≥10. Used for the setup and run commands, and for local tooling and IDE support.

**Hardware.** With the default models:

- **Disk:** about 30 GB free for the models (the `ollama_data` volume), on top of the Docker images.
- **Memory:** around 20 GB free to run the largest model, `qwen3.8:27b`, well. Without it, the others need around 8 GB at most.
- **GPU (optional):** an NVIDIA GPU makes replies much faster on Windows and Linux (see [Running the LLM on a GPU](#running-the-llm-on-a-gpu)). Docker on macOS can't use Apple GPUs, so on a Mac every model runs on the CPU however much memory it has, and `qwen3.8:27b` will be very slow.

**The default models.** `OLLAMA_MODELS` in `docker-compose.development.yml` lists the models `npm run dev` pulls. What each one needs:

| Model | Download | Runs well with | Keep in mind |
|---|---|---|---|
| `lfm3:1.7b` | 1–2 GB | any machine, even a CPU alone | The fastest model, but its small size shows: not recommended for coding or complex multi-step reasoning, and more likely to get facts wrong. Supports English, Arabic, Chinese, French, German, Italian, Japanese, Korean, Portuguese, Spanish, Vietnamese, Thai, Indonesian, Hindi, Russian and Polish. |
| `nemotron-3.5-bolt:e4b` | about 8 GB | around 8 GB of free memory, ideally on a GPU | On a CPU alone, replies can take a while. Noticeably weaker than `qwen3.8:27b` on hard reasoning and coding. |
| `qwen3.8:27b` | about 18 GB | around 20 GB of free memory, such as a 24 GB GPU | On smaller machines, or on a CPU alone, it is very slow or won't load. A GPU with less memory than the model runs part of it on the CPU, which is much slower. |
| `nomic-embed-text` | about 300 MB | any machine | The embedding model for web search ranking. It isn't offered for chat. |

If your machine can't run a model, take it out before the first `npm run dev` so it isn't downloaded (see [Removing a model](#removing-a-model)). To see the models you have and their sizes, run `docker compose -f docker-compose.development.yml exec llm-ollama ollama list` while the project is running.

## Quickstart

You need Docker and Node installed, and enough memory and disk space for the LLMs: see [System requirements](#system-requirements).

**1. Clone the repository**

```bash
git clone <repository-url>
cd llm-project
```

**2. Run the setup script**

```bash
npm run setup
```

This runs `scripts/setup.mjs`, a plain Node script that works the same on every OS. It:

- checks that Node meets the required version and that Docker and Docker Compose are installed and running, and warns if not;
- creates a `.env` file next to every `.env.template` under `src/` (the defaults work as-is for local development). Existing `.env` files are left alone; run `npm run setup -- --force` to reset them to the templates.

It is safe to run again at any time, for example after pulling a change that adds a new `.env.template`.

**3. Start everything**

```bash
npm run dev
```

This runs `scripts/dev.mjs`, which starts `docker compose -f docker-compose.development.yml up --build`. If Docker can reach an NVIDIA GPU, it adds `docker-compose.gpu.yml` so Ollama runs on the GPU (see [Running the LLM on a GPU](#running-the-llm-on-a-gpu)). Compose:

- builds the development images for the frontend, server, agent server, MCP server, identity server, Redis, MongoDB and NGINX;
- runs a one-off `dependencies` container that installs the npm workspaces into a shared Docker volume (your local `node_modules` is not used by the containers);
- starts every service: the apps above, MongoDB, Redis, RedisInsight, NGINX, Ollama, SearXNG and a local trace viewer (Grafana);
- runs a one-off `llm-ollama-init` container that pulls the LLM models listed in `OLLAMA_MODELS`.

The first run takes a few minutes while the LLM models download. Once it settles, open **http://localhost**.

To stop, press `Ctrl+C`. To wipe all data and start fresh, run `docker compose -f docker-compose.development.yml down -v`.

## Overview

This is a monorepo containing multiple frontend, backend, infrastructure projects and an Ollama LLM runtime that are developed and run together in a single Docker Compose environment. Node ≥22 and npm ≥10 are required on the host for the setup and run commands, local tooling and IDE support; all runtime code executes inside Linux Docker containers. The package manager is npm and uses workspaces, to install a package within a workspace use `npm install -w ./src/<path-to-project> <package-name>` in the root of the repository. The key components and projects are as follows: 

- A TypeScript/React frontend.
- A TypeScript/Express server. It handles authentication, chat history persistence and the public API, and delegates all LLM work to the agent server.
- A TypeScript/Express agent server. A stateless "harness" that runs the LLM + tool-calling loop and searches the web for context before answering (see [Agent server](#agent-server)). It has no database access and is only reachable from the server.
- A TypeScript/Express MCP server with utility tools (date, time, hashes, GUIDs, random numbers).
- A TypeScript/Express identity server responsible for authentication and authorization.
- A TypeScript project with components such as base controllers and utils, shared between the backend servers (the agent server is self-contained and does not use it).
- A TypeScript telemetry package (logging and OpenTelemetry tracing) used by every backend server, including the agent server (see [Logging and tracing](#logging-and-tracing)).
- A Redis database.
- A MongoDB database.
- An NGINX reverse proxy.
- An Ollama LLM instance with models pulled during startup.
- A SearXNG metasearch engine the agent server searches the web through.
- For development, a RedisInsight instance and a local trace viewer (Grafana with Tempo, see [Logging and tracing](#logging-and-tracing)).

The main directory structure is as follows:

    ├── src
    │   ├── backend
    │   │   ├── identity-server
    │   │   │   ├── src
    │   │   │   │   └── ...
    │   │   │   ├── .env
    │   │   │   ├── Dockerfile.development
    │   │   │   ├── tsconfig.json
    │   │   │   ├── package.json
    │   │   │   └── tsup.config.json
    │   │   ├── agent-server
    │   │   │   ├── src
    │   │   │   │   ├── contracts      (public API types only, no dependencies)
    │   │   │   │   ├── harness        (agent loop, tool-call recovery, MCP tool routing, web search step)
    │   │   │   │   ├── rag            (web retrieval: search, page fetching, text extraction, chunking, ranking)
    │   │   │   │   ├── telemetry      (logging/tracing contracts the agent depends on, and a built-in console implementation)
    │   │   │   │   └── ...
    │   │   │   ├── .env
    │   │   │   ├── Dockerfile.development
    │   │   │   ├── tsconfig.json
    │   │   │   ├── package.json
    │   │   │   └── tsup.config.json
    │   │   ├── server
    │   │   │   ├── src
    │   │   │   │   └── ...
    │   │   │   ├── .env
    │   │   │   ├── Dockerfile.development
    │   │   │   ├── tsconfig.json
    │   │   │   ├── package.json
    │   │   │   └── tsup.config.json
    │   │   ├── mcp-server
    │   │   │   ├── src
    │   │   │   │   └── ...
    │   │   │   ├── .env
    │   │   │   ├── Dockerfile.development
    │   │   │   ├── tsconfig.json
    │   │   │   ├── package.json
    │   │   │   └── tsup.config.json
    │   │   ├── shared
    │   │   │   ├── src
    │   │   │   │   └── ...
    │   │   │   ├── .env
    │   │   │   ├── Dockerfile.development
    │   │   │   ├── tsconfig.json
    │   │   │   ├── package.json
    │   │   │   └── tsup.config.json
    │   │   └── telemetry          (logging and OpenTelemetry tracing, bundled into each backend server)
    │   │       ├── src
    │   │       │   └── ...
    │   │       ├── tsconfig.json
    │   │       └── package.json
    │   ├── db
    │   │   └── redis
    │   │       └── Dockerfile.development
    │   ├── frontend
    │   │   └── main-ui
    │   │       ├── src
    │   │       │   └── ...
    │   │       ├── Dockerfile.development
    │   │       ├── tsconfig.json
    │   │       └── package.json
    │   └── proxy
    │       └── nginx
    │           ├── default.development.conf
    │           └── Dockerfile.development
    ├── scripts
    │   ├── dev.mjs
    │   └── setup.mjs
    ├── .dockerignore
    ├── .gitignore
    ├── docker-compose.development.yml
    ├── docker-compose.gpu.yml
    ├── package-lock.json
    ├── package.json
    └── README.md

Hot reload polling is enabled via `CHOKIDAR_USEPOLLING` and `WATCHPACK_POLLING`. THIS SETUP IS DEVELOPMENT-ONLY; production images and deployment will be handled separately. Once the `.env` files are created in the relevant projects specified above, Docker Compose is used to bring up all projects and components with a single command. The required `.env` variables can be found in the `.env.template` files in the same directory. The root `docker-compose.development.yml` file references all project-level `Dockerfile.development` files. RedisInsight is included only via a prebuilt image defined directly in the compose file. The project will be developed by hosts using Windows, macOS and Linux, and all Docker containers are built Linux based. Operating system compatibility and developer experience on development hosts is key. Any developer on any of those three main operating systems should be able to pull the repository from GitHub, install Docker and Node, and run `npm run setup` then `npm run dev` in the repository root to run everything with minimal setup. Note this will take a few minutes on first run due to the size of the LLM.

NGINX on port 80 is the recommended entrypoint. For convenience/debugging, the frontend and APIs are also exposed directly on their own ports. Services are isolated into frontend/server networks; only NGINX bridges them. NGINX listens on port 80 and proxies requests to internal services; RedisInsight is exposed separately for development convenience.

The agent server sits on its own `agent` network shared only with the server, and has no published port and no NGINX route. Ollama is only on the `agent-backends` network (shared with the agent server, the MCP server and SearXNG), so the agent server is the only service that can call it. SearXNG is on the same network with no published port.

NGINX (recommended): http://localhost
- Frontend: http://localhost/
- API: http://localhost/api/
- MCP: http://localhost/api/mcp
- Identity: http://localhost/api/user/

NGINX strips `/api` and passes the rest of the path on unchanged, so a service's routes are the same through the proxy as on its own port: `http://localhost/api/mcp` is the MCP server's `/mcp`, and `http://localhost/api/user/login` is the identity server's `/user/login`. The first path segment picks the service, and anything not routed elsewhere goes to the API server. The config is `src/proxy/nginx/default.development.conf`.

Direct ports (optional / debugging):
- Frontend dev server: http://localhost:3000
- API server: http://localhost:5001
- MCP server: http://localhost:6001
- Identity server: http://localhost:8001
- RedisInsight: http://localhost:6479
- Grafana (traces): http://localhost:3001
- Redis: http://localhost:6379
- MongoDB: mongodb://localhost:27017

## Agent server

`src/backend/agent-server` runs the LLM harness: it searches the web for context when the question needs it (see Web search below), asks the model for a reply, executes any tool calls the model makes against MCP servers, feeds the results back, and repeats until the model answers. It is deliberately stateless and self-contained (no database, no `@Shared` imports) so it can be extracted into its own repository or service later. The server loads and saves chat history and passes everything the agent needs in each request.

| Route | Purpose |
|---|---|
| `POST /agent/run` | `{ model, messages, mcpServers, webSearch? }` → `{ response, messages }`. Runs the loop. `messages` is the full updated transcript for the caller to persist. |
| `POST /agent/run/stream` | Same body as `/run`. Streams the run as NDJSON (see Streaming below). |
| `POST /agent/title` | `{ model, prompt }` → `{ title }`. Short chat title; separate so the caller can run it concurrently with `/run`. |
| `POST /agent/generate` | `{ model, prompt }` → `{ response }`. Single completion. |
| `GET /agent/models` | `{ models, details }`. Models available in Ollama: `models` is their names, `details` what Ollama reports about each (parameters, context length, size, quantization, capabilities such as tools or vision). Fields Ollama doesn't report are left out. |
| `GET /health` | Liveness (no auth). |

The request/response types are in `agent-server/src/contracts` (types only, no dependencies) and are imported by the server through the `@AgentContracts` path alias. That folder is the unit to turn into a package or SDK on extraction.

**MCP servers.** The caller says which MCP servers the agent may use in `mcpServers: [{ name, url, headers? }]` (the server builds this in `server/src/config/mcpServers.ts`; add entries there, or load them per user, to use more servers). The agent opens a fresh MCP session per server for each run and closes it afterwards, and merges the tools. If two servers expose a tool with the same name, both are exposed as `<server name>__<tool>`. If any server is unreachable the run fails with a 502.

**Web search (retrieval-augmented generation).** Before the model answers, the harness itself decides whether to search the web, rather than leaving it to the model to call a search tool (small models call tools unreliably). The code is in `agent-server/src/rag` (search, fetch, extract, chunk, rank) and `agent-server/src/harness/webSearch` (when to search and how the results reach the model). For each run:

1. **Plan.** One short model call, constrained by a JSON schema (Ollama structured outputs), decides from the recent conversation whether the latest message needs a web search and writes up to three standalone queries, resolving references like "their captain" to what they refer to. Greetings, maths, coding help and stable general knowledge are not searched. The call sends the conversation exactly as the answer request will (same system prompt, history, tools and context size) with only the latest message swapped for the planning instructions, so Ollama's prompt cache covers both and planning costs seconds even on a CPU. `webSearch` in the request overrides the decision: `"always"` or `"off"` (default `"auto"`).
2. **Search.** The queries go to the SearXNG container (`search-searxng`), falling back to scraping DuckDuckGo if it fails. The top results across queries are interleaved and de-duplicated (six pages at most).
3. **Read.** The pages are downloaded in parallel. Search results are untrusted URLs, so the fetcher only connects to public internet addresses on ports 80 and 443 (checked when it connects, so DNS rebinding cannot point it at the agent's own networks), follows at most four redirects, reads only HTML and plain text, and stops after 1.5 MB or 6 seconds. A page that cannot be read falls back to the search engine's snippet.
4. **Extract and chunk.** Readable text is pulled out of the HTML (the `<article>`/`<main>` element if there is one, without scripts, navigation, footers or cookie banners) and split into chunks of about 700 characters along paragraph and sentence boundaries, with a one-sentence overlap.
5. **Rank.** Chunks are scored by keyword relevance (BM25), then the best 24 (plus each page's opening) are embedded with `EMBEDDING_MODEL` (`nomic-embed-text`) and compared with the queries. Embedding takes about 0.2 s per chunk on a CPU, which is why it is limited to a shortlist. The two rankings are combined with reciprocal rank fusion. Without the embedding model, keywords alone decide.
6. **Answer.** The best passages (up to 8, at most 3 per page, about 6,000 characters in all) go into the user's message as numbered sources, with instructions to cite them as `[n]`. After the answer the harness appends a `Sources:` list of every page the model was given, cited or not, so the reader can see what the answer was based on; the UI marks the ones the answer did not cite.

In the transcript returned in `messages`, the user's message stays as they wrote it, and gets a `webSearch` record of the evidence the answer was based on: only the cited sources, with up to 600 characters of their passages (1,500 in all), so stored chats grow slowly. The server stores it like the rest of the message and the UI ignores it. In later turns the model sees each earlier message followed by its evidence, so follow-ups such as "how old is he?" stay grounded in what was found, and the planner can still decide to search again. A failed search does not fail the run; the model is told the search found nothing. While searching, the stream carries `web_search` and `web_search_result` events and the UI shows "Searching the web" and "Reading N sources".

Configuration is in the agent server's `.env` (see `.env.template`): `WEB_SEARCH_PROVIDER` (`searxng`, `duckduckgo` or `off`), `SEARXNG_BASE_URL`, `EMBEDDING_MODEL` and `OLLAMA_NUM_CTX`, the context window for chat requests (8192 by default, so the results are not cut off). An `.env` created before these settings existed still works (DuckDuckGo, keyword ranking, Ollama's default context); add them from the template to get the full pipeline. SearXNG's own settings are in `src/search/searxng/settings.yml`.

**Streaming.** The web UI streams answers as they are generated. The browser calls `POST /api/chat/stream` (same body as `POST /api/chat`), and the server relays `POST /agent/run/stream` to it as server-sent events. Both streams carry the same events (`agent-server/src/contracts/AgentRunStream.ts`):

| Event | Meaning |
|---|---|
| `delta` `{ content }` | More answer text; append it. |
| `discard` | The text so far was not the answer (the model went on to call a tool); clear it. |
| `tool_call` `{ name }` / `tool_result` `{ name, ok }` | Tool activity, for showing progress. |
| `web_search` `{ queries }` / `web_search_result` `{ ok, sources }` | Web search activity before the answer, for showing progress. `sources` are `{ title, url }`. |
| `name` `{ name }` | Server only, for a new chat: its generated name, sent as soon as it is ready (usually before the answer) so the UI can show it while waiting. Not sent if naming fails; `done` always carries the name the chat was saved under. |
| `done` | The final result. From the agent it carries `{ response, messages }`; from the server, the same body as `POST /api/chat` (`{ response, chatId, name }`). `response` is authoritative over the deltas. |
| `error` `{ error }` | The run failed after streaming started. The chat is not saved. |

A failure before anything was streamed (unknown model, MCP server down) gets an ordinary JSON error with an HTTP status, as on the non-streaming routes. For a new chat the `name` event may already have started the stream, and then the failure comes as an `error` event instead. Some models write tool calls as plain JSON text, which the harness turns into real tool calls. Text that might be such a call (it starts with `{`, `[` or a JSON code fence) is held back until the reply is complete, so it never flashes up in the UI. **Cancelling.** The UI's Stop button (or Esc in the prompt box) cancels by aborting the request. When the browser disconnects at any point, the server aborts the agent run, which aborts the Ollama request, and saves nothing: neither the prompt nor the partial answer. The UI then removes the prompt from the chat and puts it back in the input. The server sends `X-Accel-Buffering: no` so NGINX does not buffer the stream.

The non-streaming `POST /api/chat` and `POST /agent/run` stay for scripts and other API clients. They run the same code without the event listener.

**Images.** Models with Ollama's `vision` capability (shown as "Image input" in the model info) can read images sent with a message. The UI's composer has an attach button for them and also takes pasted and dropped images: up to 4 per message, each scaled down in the browser to 1536 px on its longer side and sent as JPEG. A message may be images alone. **PDFs** are attached the same way, for the same models: models can't read PDFs, so the browser renders each page to an image with PDF.js (`main-ui/src/helpers/renderPdfPages.ts`, loaded only when a PDF is attached) and the pages are sent as images, counting towards the 4. A longer PDF has its first pages attached, and the UI says how many were left out. The browser won't open a file over 50 MB, and says so. A body over the server's limit (25 MB, `server/src/requestBody`) gets a 413 with a JSON `error`, from NGINX as from the server. `POST /api/chat` and `/api/chat/stream` take them as `images: ["<base64>", ...]` (JPEG or PNG, no `data:` prefix, 4 MB each at most), and the agent passes them to Ollama on the user message (`images` in `agent-server/src/contracts/Message.ts`), with each chat's earlier images going back with their messages. A question with images to a model without `vision` fails with a 400; earlier images are left out for such a model. The web search planner is told how many images the message has but not shown them, so the model does not read them twice. Saved chats refer to images by id (a SHA-256 of the image) in `imageIds`, and the images are kept apart from the chat, since all of a user's chats share one MongoDB document, which is limited to 16 MB: in the `chatImages` collection for a signed-in user, or a Redis hash per chat for an anonymous session, expiring and moving with its chats. Deleting a chat deletes its images. The UI fetches one with `GET /api/chatHistory/:chatId/images/:imageId`.

**Long chats.** After every reply the agent reports how much of the model's context window the chat now fills, as `contextUsage`: Ollama's own count of the last request's tokens (`prompt_eval_count`, which covers the tool definitions too) plus the answer's (`eval_count`), against the window (`OLLAMA_NUM_CTX`, or Ollama's default of 4096, capped at what the model supports). The server keeps it with the chat and returns it to the UI, which shows it under the message box as a meter marked where the chat will be compressed, and warns above the message box from three quarters of the way there, offering a new chat (`main-ui/src/pages/chatPage/contextMeter`). The server also sends it back with the next message: before answering, the agent takes the chat as the model counted it and estimates only what is new (characters / 3.5, but numbers, hashes and GUIDs at a token a character, plus a few tokens a message, more for a tool result, and 768 an image), estimating the whole chat instead if there is no count from the same model. Over 60%, it has the model summarise every message between the system prompt and the new question (a part at a time if they don't fit in one request), and answers from the system prompt, the summary and the question (`agent-server/src/harness/compressContext.ts`). The stream says so with `context_compression` events, and the UI shows it while it happens and marks the place in the chat, with the summary one click away. The chat then goes on from the summary, and the messages it replaced are archived with it, kept apart from the chat like its images: in the `chatArchives` collection for a signed-in user, or a Redis hash per chat for an anonymous session, moving, expiring and deleted with the chat. `GET /api/chatHistory/histories` returns them as each chat's `archived` segments, so the whole conversation is still shown. If summarising fails, the answer goes ahead with the whole chat and the UI warns that the model may not see its start.

**Anonymous chats.** Signing in is optional for chatting. The chat routes (`/api/chat`, `/api/chat/stream`, `/api/chatHistory/*`) treat a request with an access token as the signed-in user's, whose chats are kept in MongoDB. A request without one belongs to an anonymous browser session: the server sets an HttpOnly `anonymous_session` cookie (a session cookie, so the browser drops it when it closes) and keeps that session's chats in a Redis hash that expires `ANONYMOUS_CHAT_TTL_SECONDS` (default a day) after it was last used. When the visitor logs in (or signs up and logs in), their first chat request still carries the cookie, so the server moves that session's chats into their account, after any chats already there, and clears the cookie (`server/src/chatOwner/claimAnonymousChats.ts`). If the move fails, the chats stay in Redis and the next request tries again.

**Sessions.** Logging in (`POST /api/user/login`) returns the user with a short-lived access token (a JWT, valid for 2 hours) that the frontend keeps in its `_user` cookie and sends in the `x-access-token` header. It also sets an HttpOnly `refresh_token` cookie, scoped to `/api/user` and valid for 30 days. When the access token expires, the frontend swaps the refresh token for a new access token and a new refresh token with `POST /api/user/refresh` (`frontend/main-ui/src/auth/session.ts`); each refresh token works only once, and Redis keeps only a hash of it (`identity-server/src/refreshTokens`). If the refresh is refused, the user is signed out and sent to the home page with a message saying so. `POST /api/user/logout` ends the refresh token.

**Access control.** Besides network isolation, every `/agent` request must carry the shared secret in the `X-Agent-Token` header (`AGENT_TOKEN`, which must match in the server and agent env files). `MCP_ALLOWED_HOSTS` (optional, comma-separated `host` or `host:port`) restricts which hosts MCP server URLs may point at; set it, and validate server-side, before MCP server URLs can come from users (SSRF).

**Tests.** `npm test` inside any backend workspace (or `npm test -w @untitled-llm-project/agent-server` from the root) runs its Vitest suite. The tests replace Ollama with fakes; to measure how well the real models do, see [Evals](#evals).

MongoDB defaults (development only):
- Host (inside Docker network): `db-mongo`
- Port: `27017`
- Root user: `root`
- Root password: `dev_root_password_change_me`
- App database: `llm_project`
- App user: `llm_project_app`
- App user password: `dev_app_password_change_me`
- Backend `MONGO_URL` value (inside Docker network): `mongodb://llm_project_app:dev_app_password_change_me@db-mongo:27017/llm_project?authSource=llm_project`

If things get weird with NPM dependencies, run `docker compose -f docker-compose.development.yml down -v` to nuke it and start fresh. NOTE: This also nukes Redis, MongoDB, RedisInsight, Ollama and trace data.

Ollama models are configured in `docker-compose.development.yml` under the `llm-ollama-init` service. The `OLLAMA_MODELS` environment variable controls which models are pulled on startup. It includes `nomic-embed-text`, the embedding model for web search ranking; embedding models are left out of the model list the UI offers. What each default model needs to run is in [System requirements](#system-requirements).

To add a model:

1. Append it to the space-delimited list in `OLLAMA_MODELS`, for example `OLLAMA_MODELS: "model-a model-b model-c"`. Use the name and tag from [ollama.com/library](https://ollama.com/library), such as `qwen3:4b`. To chat with it, it needs the **tools** capability on its Ollama page: the agent always offers the model its MCP tools, and Ollama rejects the request if the model can't take them.
2. Rerun `npm run dev` in root so `llm-ollama-init` runs again and pulls the new models. They then appear in the chat page's model list.
3. Optionally, describe it for users. The **?** button next to the model list opens a panel describing each model. The facts in it (parameters, context window, size, quantization, what it can do) come from Ollama, so they appear for any model without changes. The summary and "Best for" notes can't come from Ollama, so they are written by hand in `src/frontend/main-ui/src/pages/chatPage/modelInfo/modelDescriptions.ts`, keyed by the exact model name and tag. A model with no entry there shows its facts with a link to its page on Ollama instead.

If the panel says a model can't chat (an embedding model, for example), it can't be used from the chat page.

### Removing a model

Taking a model out of `OLLAMA_MODELS` only stops it being pulled: one that is already pulled stays in the `ollama_data` volume, and in the chat page's model list. To remove it completely:

1. Delete it from the space-delimited list in `OLLAMA_MODELS` in `docker-compose.development.yml`, so the next `npm run dev` doesn't pull it again.
2. With the project running (`npm run dev`), delete the downloaded model to free its disk space. It leaves the model list the next time the chat page loads:

    ```bash
    docker compose -f docker-compose.development.yml exec llm-ollama ollama rm <model>
    ```

3. Optionally, delete its entry in `src/frontend/main-ui/src/pages/chatPage/modelInfo/modelDescriptions.ts`.

To stop a model being pulled at all, do step 1 before running `npm run dev` for the first time: nothing is downloaded until then.

## Evals

The unit tests check that the agent's code is right, with fake models. Evals check how well the real models do at its LLM steps: they run the agent's own code against Ollama on a set of cases and score each output from 0 to 1. Models are not deterministic, so a score is a measure to track (for example, when you change a prompt or add a model), not a pass or fail.

They use [Evalite](https://github.com/mattpocock/evalite), which runs on Vitest, and live in `src/backend/agent-server/evals`:

| Eval | What it scores |
|---|---|
| `planWebSearch.eval.ts` | Whether the web search planner searches exactly when a message needs it, and whether its queries make sense without the conversation (references like "their" resolved to names). |
| `toolCalling.eval.ts` | Whether the model calls an MCP tool when, and only when, a message asks for what one provides, and answers with its result. The tools return fixed values (`evals/support/mcpTools.ts`, a copy of the MCP server's tool list to keep in step with it). |
| `compressContext.eval.ts` | Whether a compressed chat's summary keeps its names, figures and decisions, and a follow-up question can be answered from it; and how close the token estimate that decides when to compress is to the model's own count. |

**Running them.** Ollama must be running (`npm run dev` starts it, published on `localhost:11434`) with the models you want to evaluate pulled. Then, from the repository root:

```bash
npm run eval -w @untitled-llm-project/agent-server
```

This runs every eval once for each model and prints a table of scores. The other ways to run them:

- `npm run eval:serve -w @untitled-llm-project/agent-server` runs them and then serves Evalite's UI on http://localhost:3006, with each case's input, output and scores, and the models side by side. Stop it with `Ctrl+C`.
- `npm run eval:watch -w @untitled-llm-project/agent-server` reruns the evals you change, with the UI.
- Add a file name to run one eval, for example `npm run eval -w @untitled-llm-project/agent-server -- evals/planWebSearch.eval.ts`.

Settings, as environment variables (Evalite also reads a `.env` file in `src/backend/agent-server`, but the one `npm run setup` creates points at Ollama by its Docker name, so these have their own names):

| Variable | Default | Meaning |
|---|---|---|
| `EVAL_MODELS` | `lfm3:1.7b` | Comma-separated models to evaluate, for example `lfm3:1.7b,nemotron-3.5-bolt:e4b`. |
| `EVAL_OLLAMA_URL` | `http://localhost:11434` | Where Ollama is. |
| `EVAL_NUM_CTX` | `8192` | The context window for chat requests, like the agent's `OLLAMA_NUM_CTX`. |

In PowerShell, set one for a single run with `$env:EVAL_MODELS = "lfm3:1.7b,qwen3.8:27b"; npm run eval -w @untitled-llm-project/agent-server`. Larger models take far longer, especially on a CPU.

Results are kept in memory and shown while the command runs; they are not saved between runs. Evals are not in CI, which has no GPU and no Ollama.

**Adding an eval.** Create `src/backend/agent-server/evals/<name>.eval.ts`. Each `evalite.each(modelVariants)(name, { data, task, scorers })` call is one eval: `data` is the cases, `task` runs the agent code for one case with the real Ollama client (`evals/support/ollama.ts`), and each scorer turns the output into a score from 0 to 1. Prefer scorers that check something exact (which tool was called, whether the answer contains a value); they are cheaper and more trustworthy than asking a model to grade the answer.

## Running the LLM on a GPU

Ollama is much faster on a GPU. As a rough guide, `llama3.1:8b` on a 6 GB laptop RTX 3050 generates about 3x faster than on the CPU and reads prompts more than 10x faster. `npm run dev` checks on every start whether Docker can hand a container an NVIDIA GPU, by briefly starting one from the Ollama image with a GPU attached. If it can, it layers `docker-compose.gpu.yml` on top of the main compose file. If it can't, Ollama runs on the CPU as before. The first line of output says which:

```text
GPU: NVIDIA GPU found, Ollama will use it
```

What Docker needs to reach the GPU:

- **Windows:** an NVIDIA GPU, a current NVIDIA driver, and Docker Desktop using the WSL 2 backend (the default). Nothing else to install.
- **Linux:** an NVIDIA GPU and driver, plus the [NVIDIA Container Toolkit](https://docs.nvidia.com/datacenter/cloud-native/container-toolkit/latest/install-guide.html) configured for Docker (`sudo nvidia-ctk runtime configure --runtime=docker`, then restart Docker).
- **macOS:** Docker can't use Apple GPUs, so Ollama always runs on the CPU inside Docker.
- **AMD GPUs** are not set up yet. Ollama supports them on Linux through its `-rocm` image, which would need its own override file.

To override the check, use `npm run dev -- --gpu` to always use the GPU (compose fails to start if Docker can't reach one), or `npm run dev -- --no-gpu` to stay on the CPU. Any other arguments after `--` are passed to `docker compose up`. If you run compose yourself, add the file explicitly: `docker compose -f docker-compose.development.yml -f docker-compose.gpu.yml up --build`.

To see where a loaded model is running, send a chat message and then run:

```bash
docker compose -f docker-compose.development.yml exec llm-ollama ollama ps
```

The `PROCESSOR` column shows `100% GPU`, a CPU/GPU split when the model is bigger than the GPU's memory, or `100% CPU`.
## Logging and tracing

Every backend server logs and traces through `src/backend/telemetry` (`@untitled-llm-project/telemetry`). It depends only on [pino](https://getpino.io) and the [OpenTelemetry](https://opentelemetry.io) SDK, so the agent server can use it without `@Shared`. Each server's `src/instrumentation.ts` starts it, and `index.ts` imports that file first, so tracing is set up before Express and the HTTP clients are loaded.

**Logs** are one JSON object per line on stdout:

```json
{"level":"info","time":"2026-12-04T11:37:54.635Z","service":"server","trace_id":"aec9…","span_id":"252f…","action_name":"Agent list models","result":"SUCCESS","duration_ms":227.1,"msg":"Agent list models"}
```

Use `log.info/warn/error(message, attributes?, error?)` for events, and `measure(name, operation, attributes?)` to time a unit of work: it writes one record with `action_name`, `result` (`SUCCESS`, `ERROR`, or `CANCELLED` when an `AbortSignal` stopped it) and `duration_ms`, and returns or rethrows exactly what the operation did. Errors are logged with their type, message, stack and cause. `LOG_LEVEL` sets the lowest level written (`info` by default, `silent` under Vitest). The shared servers import these from `@Shared/logging`.

**Traces** are off until `OTEL_EXPORTER_OTLP_ENDPOINT` (or `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`) points at an OpenTelemetry collector or any backend that accepts OTLP over HTTP. Docker Compose sets it for every backend server, so in development they are on (see Viewing traces below). The other standard `OTEL_*` variables apply too (`OTEL_SERVICE_NAME`, `OTEL_EXPORTER_OTLP_HEADERS`, `OTEL_SDK_DISABLED`, ...). When tracing is on:

- every `measure` call is a span, and log lines carry the `trace_id` and `span_id` of the span they were written in;
- incoming requests continue the caller's trace, and requests to the other services (with `fetch` or `http`) carry it on with a W3C `traceparent` header, so a chat request is one trace from the server through the agent server to Ollama, MCP and SearXNG;
- only internal hosts (single-label Docker service names such as `llm-ollama`, and loopback addresses) are sent trace headers: web pages and search engines on the internet are not;
- request spans are named after their Express route (`GET /chatHistory/:chatId`), with a span for each middleware and route handler;
- every MongoDB and Redis command is a span. MongoDB statements have their values replaced by `?`, and Redis spans record only the command name, because keys hold emails and session ids.

The servers are bundled with tsup, but the Express, MongoDB and Redis instrumentations patch those packages as Node loads them from `node_modules`. So each server's `tsup.config.ts` leaves them out of the bundle with `tracedBundleOptions` (in `telemetry/src/bundling.ts`), and they are required at runtime. To instrument another package, add it to `instrumentedPackages` there as well as registering its instrumentation in `tracing.ts`.

**Viewing traces.** `npm run dev` also starts `observability-lgtm` ([grafana/otel-lgtm](https://github.com/grafana/docker-otel-lgtm): an OpenTelemetry collector, Tempo, Prometheus, Loki and Grafana in one container), and the backend servers send their traces to it. Open Grafana at **http://localhost:3001** (no login; port 3000 is the frontend), then:

- to see recent requests, go to **Explore**, pick the **Tempo** data source, choose **Search**, and filter by **Service Name** (`server`, `agent-server`, `mcp-server` or `identity-server`). Open a trace to see its spans as a waterfall, from the server's request through the agent's web search, model turns and tool calls to Ollama, MCP and SearXNG;
- to go from a log line to its trace, choose the **Trace ID** query type instead and paste the line's `trace_id`.

Traces are kept in the `lgtm_data` volume. The container uses about 600–700 MB of RAM. To turn tracing off for a server, set `OTEL_SDK_DISABLED=true` in its `.env`; to stop the viewer itself, run `docker compose -f docker-compose.development.yml stop observability-lgtm`. Logs are not sent to it yet: they stay on each container's stdout.

**The agent server's contracts.** The agent server depends on interfaces, not on the package. `agent-server/src/telemetry/contracts.ts` (types only, like `src/contracts`) defines `Logger`, `Measure` and `Telemetry`, and the records every implementation writes (`LogRecord`, `OperationRecord`). The harness imports `log` and `measure` from `src/telemetry`, which delegate to whichever implementation `setTelemetry` registered:

- `createConsoleTelemetry` is built in and has no dependencies: JSON lines on the console, no tracing. It is the default, and what tests use.
- `src/instrumentation.ts` registers `@untitled-llm-project/telemetry`. It is the only agent file that imports the package, and it is typed with the agent's own `Telemetry`, so the build fails if the package stops satisfying the contract.

To use something else (another vendor's SDK, a fake in a test), implement `Telemetry` and pass it to `setTelemetry`. If the agent server is moved out of this repository without the package, delete the lines in `instrumentation.ts` that start it and it falls back to the console implementation.
