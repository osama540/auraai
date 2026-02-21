# AURA AI — Adaptive Universal Response Assistant

Voice-first AI assistant web app from the PRD. Built with **React**, **Node.js**, **MongoDB**, **Gemini AI**, and **Web Speech API**.

## Features (included)

- **Voice input & output** — Web Speech API (mic + TTS)
- **Gemini AI** — Smart replies with streaming
- **JWT auth** — Register, login, refresh
- **Customization** — Assistant name, avatar URL, conversation style
- **Soul system** — Personality traits (empathy, curiosity, humor, seriousness, creativity) 0–100
- **Memory vault** — Add/edit/delete memories; injected into prompts
- **Chat history** — Persisted per user in MongoDB

## Excluded (per your request)

- Emotion detection / camera / face-api
- Biometric login
- 3D avatar mode
- ElevenLabs voice cloning

## Setup

1. **Clone / open project**
   ```bash
   cd d:\auraai
   ```

2. **Backend**
   ```bash
   npm install
   cp .env.example .env
   ```
   Edit `.env`:
   - `MONGODB_URI` — e.g. `mongodb://localhost:27017/auraai`
   - `JWT_SECRET` / `JWT_REFRESH_SECRET` — any long random strings
   - `GEMINI_API_KEY` — from [Google AI Studio](https://aistudio.google.com/apikey)

3. **Frontend**
   ```bash
   cd client && npm install
   ```

4. **Run**
   - Terminal 1: `npm run server` (backend on http://localhost:5000)
   - Terminal 2: `cd client && npm run dev` (frontend on http://localhost:5173)
   - Or from root: `npm run dev` (if you have `concurrently`)

5. **MongoDB** — Ensure MongoDB is running locally or set `MONGODB_URI` to your Atlas URL.

## Usage

- Register → Login → Chat (type or use mic).
- **Profile**: set assistant name, avatar URL, Soul sliders, voice speed/pitch.
- **Memory**: add facts; AURA uses them in replies.
