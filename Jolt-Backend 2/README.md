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
