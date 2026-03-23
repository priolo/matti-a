import express from 'express'
import cors from 'cors'
import './config.js'
import { FRONTEND_ORIGIN, HOST, PORT } from './config.js'
import { completeTextHandler, listProvidersHandler } from './routes/complete.js'

const app = express()

app.use(
  cors({
    origin: FRONTEND_ORIGIN,
  }),
)
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({ ok: true })
})

app.get('/api/providers', listProvidersHandler)
app.post('/api/complete', completeTextHandler)

app.use((error: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  const message = error instanceof Error ? error.message : 'Errore interno del server.'

  res.status(500).json({ error: message })
})

app.listen(PORT, HOST, () => {
  console.log(`Backend listening on http://${HOST}:${PORT}`)
})
