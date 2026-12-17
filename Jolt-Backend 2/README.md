# Jolt - Maths Tutor Backend

This repository contains the Node.js/Express backend for Jolt. The frontend is hosted separately on Netlify.

## Deploy
- Build command: `npm install`
- Start command: `npm start`
- Add private environment variables in the hosting dashboard:
  - `GROQ_API_KEY` - your Groq API key
  - `GROQ_MODEL` - optional; defaults to `qwen/qwen3.8-27b`
  - `JOLT_MAX_COMPLETION_TOKENS` - optional; defaults to `4000`
  - `PORT` is normally supplied by the host.

Never commit `.env` or put API keys in frontend code.

## Textbook
The `data/textbook.json` file contains the imported textbook text chunks. The host must provide persistent storage if the app will update this file through the textbook-upload endpoint. For reliable production use, configure a persistent volume mounted at the app's `data` directory.

## Local development
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and put your own Groq key in `.env`.
4. Run `npm start`.
5. Open `http://localhost:3000`.
