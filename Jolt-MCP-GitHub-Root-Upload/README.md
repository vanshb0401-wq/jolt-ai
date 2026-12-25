# Jolt - Backend

Node.js/Express backend for the Jolt maths tutor. The frontend is hosted on Netlify.

## Railway deployment
- Root directory: `/`
- Build command: `npm install`
- Start command: `npm start`

Add these as private Railway environment variables:
- `GROQ_API_KEY` = your Groq API key
- `GROQ_MODEL` = `qwen/qwen3.8-27b` (or a model enabled for your Groq account)
- `JOLT_MAX_COMPLETION_TOKENS` = `4000`

Do not create or commit a `.env` file in this public repository. The API key belongs only in Railway's Variables settings.

The backend permits browser requests from:
`https://luxury-gumption-92086c.netlify.app`

## Textbook data
`data/textbook.json` contains the imported textbook text chunks. Railway's normal filesystem may be temporary; configure a persistent volume mounted at `/app/data` if textbook uploads must survive redeployments.

## Local use
Run `npm install`, set the environment variables in your local shell or a private `.env` file, then run `npm start`.

## Jolt MCP server

This backend also exposes a stateless Streamable HTTP MCP endpoint at `/mcp`.
It provides these read/tutor tools:
- `get_textbook_info`
- `search_textbook`
- `get_textbook_extract`
- `ask_jolt`
- `solve_math_problem`
- `explain_steps`

Add a private Railway variable named `JOLT_MCP_TOKEN` with a long random secret. The MCP endpoint requires `Authorization: Bearer <JOLT_MCP_TOKEN>`. Do not put this token in the public frontend or commit it to Git. Configure the MCP client with the endpoint URL and bearer-token authentication.

Install dependencies after pulling these changes with `npm install`; this updates `package-lock.json` for the added MCP SDK and Zod packages. Then deploy the backend. The public MCP endpoint will be `https://YOUR-RAILWAY-DOMAIN/mcp`.

The currently bundled `data/textbook.json` should be checked before relying on textbook answers. MCP search returns only the content actually present in that file; it does not create missing chapters or exercises.
