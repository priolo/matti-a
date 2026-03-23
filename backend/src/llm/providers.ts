import type { LanguageModel } from 'ai'
import { google } from '@ai-sdk/google'
import { groq } from '@ai-sdk/groq'
import { openai } from '@ai-sdk/openai'

export type ProviderId = 'openai' | 'google' | 'groq'

export type ProviderModel = {
  id: string
  label: string
  description: string
}

export type ProviderDescriptor = {
  id: ProviderId
  label: string
  enabled: boolean
  models: ProviderModel[]
}

type ProviderRegistryEntry = {
  label: string
  envKey: string
  models: ProviderModel[]
  createModel: (modelId: string) => LanguageModel
}

const providerRegistry: Record<ProviderId, ProviderRegistryEntry> = {
  openai: {
    label: 'OpenAI',
    envKey: 'OPENAI_API_KEY',
    models: [
      {
        id: 'gpt-4.1-mini',
        label: 'GPT-4.1 Mini',
        description: 'Buon equilibrio tra qualita, costo e latenza.',
      },
      {
        id: 'gpt-4o-mini',
        label: 'GPT-4o Mini',
        description: 'Versione rapida per completamenti brevi.',
      },
    ],
    createModel: (modelId) => openai(modelId),
  },
  google: {
    label: 'Google Gemini',
    envKey: 'GOOGLE_GENERATIVE_AI_API_KEY',
    models: [
      {
        id: 'gemini-2.5-flash',
        label: 'Gemini 2.5 Flash',
        description: 'Molto rapido e adatto al completamento generale.',
      },
      {
        id: 'gemini-2.0-flash',
        label: 'Gemini 2.0 Flash',
        description: 'Alternativa stabile e veloce.',
      },
    ],
    createModel: (modelId) => google(modelId),
  },
  groq: {
    label: 'Groq',
    envKey: 'GROQ_API_KEY',
    models: [
      {
        id: 'llama-3.3-70b-versatile',
        label: 'Llama 3.3 70B Versatile',
        description: 'Buona qualita con bassa latenza.',
      },
      {
        id: 'qwen/qwen3-32b',
        label: 'Qwen 3 32B',
        description: 'Modello alternativo utile per confronti rapidi.',
      },
    ],
    createModel: (modelId) => groq(modelId),
  },
}

export function getAvailableProviders(): ProviderDescriptor[] {
  return (Object.entries(providerRegistry) as Array<[ProviderId, ProviderRegistryEntry]>).map(
    ([id, entry]) => ({
      id,
      label: entry.label,
      enabled: Boolean(process.env[entry.envKey]),
      models: entry.models,
    }),
  )
}

export function getDefaultSelection() {
  const firstEnabledProvider = getAvailableProviders().find((provider) => provider.enabled)

  if (!firstEnabledProvider) {
    return null
  }

  return {
    provider: firstEnabledProvider.id,
    model: firstEnabledProvider.models[0]?.id ?? null,
  }
}

export function resolveLanguageModel(providerId: ProviderId, modelId: string): LanguageModel {
  const provider = providerRegistry[providerId]

  if (!provider) {
    throw new Error('Provider non supportato.')
  }

  if (!process.env[provider.envKey]) {
    throw new Error(`${provider.label} non e configurato. Aggiungi ${provider.envKey} al file .env.`)
  }

  const modelExists = provider.models.some((model) => model.id === modelId)

  if (!modelExists) {
    throw new Error(`Modello ${modelId} non supportato per ${provider.label}.`)
  }

  return provider.createModel(modelId)
}
