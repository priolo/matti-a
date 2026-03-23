import type { RequestHandler } from 'express'
import { streamText } from 'ai'
import { z } from 'zod'
import { getDefaultSelection, getAvailableProviders, resolveLanguageModel } from '../llm/providers.js'
import { buildCompletionPrompt, completionSystemPrompt } from '../llm/prompt.js'

const completionRequestSchema = z.object({
  text: z.string().trim().min(1, 'Inserisci un testo da completare.').max(4000),
  provider: z.enum(['openai', 'google', 'groq']).optional(),
  model: z.string().min(1).optional(),
  maxOutputTokens: z.number().int().min(32).max(512).default(80),
  temperature: z.number().min(0).max(1.2).default(0.6),
})

function sanitizeInitialChunk(chunk: string) {
  return chunk
    .replace(/^\s+/, '')
    .replace(/^(assistant|response|reply)\s*:\s*/i, '')
    .replace(/^[\"“”']+/, '')
}

function findSentenceBoundaryIndex(text: string) {
  for (let index = 0; index < text.length; index += 1) {
    const character = text[index]

    if (!['.', '!', '?'].includes(character)) {
      continue
    }

    let boundaryIndex = index + 1

    while (boundaryIndex < text.length && ['"', "'", ')', ']', '}'].includes(text[boundaryIndex])) {
      boundaryIndex += 1
    }

    const nextCharacter = text[boundaryIndex]

    if (!nextCharacter || /\s/.test(nextCharacter)) {
      return boundaryIndex
    }
  }

  return null
}

function finalizeSuggestion(text: string) {
  const normalized = text.trimEnd()

  if (!normalized) {
    return ''
  }

  const sentenceBoundaryIndex = findSentenceBoundaryIndex(normalized)

  if (sentenceBoundaryIndex !== null) {
    return normalized.slice(0, sentenceBoundaryIndex).trimEnd()
  }

  return normalized
}

export const listProvidersHandler: RequestHandler = (_req, res) => {
  res.json({
    providers: getAvailableProviders(),
    defaultSelection: getDefaultSelection(),
  })
}

export const completeTextHandler: RequestHandler = async (req, res) => {
  const parsed = completionRequestSchema.safeParse(req.body)

  if (!parsed.success) {
    res.status(400).json({
      error: parsed.error.issues[0]?.message ?? 'Richiesta non valida.',
    })
    return
  }

  const defaultSelection = getDefaultSelection()

  if (!defaultSelection || !defaultSelection.model) {
    res.status(503).json({
      error: 'Nessun provider configurato. Aggiungi almeno una API key nel file .env.',
    })
    return
  }

  const provider = parsed.data.provider ?? defaultSelection.provider
  const model = parsed.data.model ?? defaultSelection.model
  const abortController = new AbortController()
  let completedSingleSentence = false

  req.on('aborted', () => {
    abortController.abort('client-disconnected')
  })

  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort('client-disconnected')
    }
  })

  try {
    const result = streamText({
      model: resolveLanguageModel(provider, model),
      system: completionSystemPrompt,
      prompt: buildCompletionPrompt(parsed.data.text),
      maxOutputTokens: parsed.data.maxOutputTokens,
      temperature: parsed.data.temperature,
      abortSignal: abortController.signal,
      timeout: {
        totalMs: 45000,
        chunkMs: 15000,
      },
    })

    res.status(200)
    res.setHeader('Content-Type', 'text/plain; charset=utf-8')
    res.setHeader('Cache-Control', 'no-cache, no-transform')
    res.setHeader('X-Provider', provider)
    res.setHeader('X-Model', model)

    let bufferedText = ''

    for await (const chunk of result.textStream) {
      bufferedText += chunk
      const sanitized = sanitizeInitialChunk(bufferedText)

      if (!sanitized) {
        continue
      }

      const sentenceBoundaryIndex = findSentenceBoundaryIndex(sanitized)

      if (sentenceBoundaryIndex === null) {
        continue
      }

      res.write(sanitizeInitialChunk(sanitized.slice(0, sentenceBoundaryIndex)).trimEnd())
      completedSingleSentence = true
      abortController.abort('sentence-complete')
      break
    }

    if (!completedSingleSentence && bufferedText) {
      const fallbackSuggestion = finalizeSuggestion(sanitizeInitialChunk(bufferedText))

      if (fallbackSuggestion) {
        res.write(fallbackSuggestion)
      }
    }

    res.end()
  } catch (error) {
    if (abortController.signal.aborted && completedSingleSentence) {
      res.end()
      return
    }

    if (abortController.signal.aborted) {
      res.end()
      return
    }

    const message = error instanceof Error ? error.message : 'Errore durante il completamento del testo.'

    if (!res.headersSent) {
      res.status(500).json({ error: message })
      return
    }

    res.write(`\n${message}`)
    res.end()
  }
}
