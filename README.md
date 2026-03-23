# Wisper

Applicazione full-stack con:

- frontend Vite + React + TypeScript
- backend Node.js + Express + TypeScript
- AI SDK per scegliere tra provider LLM diversi

L'app non implementa una chat. Ha una singola pagina dove l'utente inserisce un testo e richiede al modello di continuarlo in modo naturale.

## Stack

- React 19
- Vite 8
- Express 5
- AI SDK 6
- Provider predisposti: OpenAI, Google Gemini, Groq

## Requisiti

- Node.js 20+
- almeno una chiave API configurata in un file `.env` nella root del progetto

## Avvio locale

1. Copia `.env.example` in `.env`
2. Inserisci almeno una chiave tra `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY`, `GROQ_API_KEY`
3. Avvia tutto:

```bash
npm run dev
```

Frontend: `http://localhost:5173`

Backend: `http://localhost:8787`

## Script

- `npm run dev`
- `npm run dev:frontend`
- `npm run dev:backend`
- `npm run build`
- `npm run lint`

## API

### `GET /api/health`

Healthcheck backend.

### `GET /api/providers`

Restituisce provider, modelli disponibili e stato configurazione.

### `POST /api/complete`

Body JSON:

```json
{
  "text": "Il mare stasera sembrava",
  "provider": "google",
  "model": "gemini-2.5-flash",
  "maxOutputTokens": 160,
  "temperature": 0.8
}
```

La risposta e uno stream `text/plain` con il completamento generato.

## Note di comportamento

- il backend forza un prompt di continuazione del testo, non di risposta conversazionale
- il frontend mostra il completamento in streaming in una preview editoriale
- i provider senza API key vengono mostrati come non configurati e non selezionabili
