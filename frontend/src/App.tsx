import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react'
import './App.css'

type ProviderModel = {
  id: string
  label: string
  description: string
}

type ProviderDescriptor = {
  id: 'openai' | 'google' | 'groq'
  label: string
  enabled: boolean
  models: ProviderModel[]
}

type ProvidersResponse = {
  providers: ProviderDescriptor[]
  defaultSelection: {
    provider: ProviderDescriptor['id']
    model: string | null
  } | null
}

type CompletionMode = 'auto' | 'manual'
type AutoAction = 'skip' | 'debounce' | 'immediate'

type ActiveRequest = {
  controller: AbortController
  requestId: number
  mode: CompletionMode
  signature: string
}

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL ?? ''
const INITIAL_TEXT = 'Nel cortile silenzioso del vecchio palazzo, la luce del tramonto sembrava'
const AUTO_SUGGEST_DEBOUNCE_MS = 500
const COMPLETION_MAX_TOKENS = 80
const COMPLETION_TEMPERATURE = 0.6

function wait(ms: number) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms)
  })
}

function getRequestSignature(mode: CompletionMode, provider: string, model: string, text: string) {
  return `${mode}:${provider}:${model}:${text}`
}

function App() {
  const [text, setText] = useState(INITIAL_TEXT)
  const [suggestion, setSuggestion] = useState('')
  const [providers, setProviders] = useState<ProviderDescriptor[]>([])
  const [selectedProvider, setSelectedProvider] = useState<ProviderDescriptor['id'] | ''>('')
  const [selectedModel, setSelectedModel] = useState('')
  const [isAutoLoading, setIsAutoLoading] = useState(false)
  const [isManualLoading, setIsManualLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [status, setStatus] = useState('Caricamento provider disponibili...')
  const mirrorRef = useRef<HTMLDivElement | null>(null)
  const textRef = useRef(text)
  const suggestionRef = useRef(suggestion)
  const autoActionRef = useRef<AutoAction>('debounce')
  const autoTimerRef = useRef<number | null>(null)
  const activeRequestRef = useRef<ActiveRequest | null>(null)
  const requestSequenceRef = useRef(0)
  const lastResolvedSignatureRef = useRef('')

  const selectedProviderConfig = useMemo(
    () => providers.find((provider) => provider.id === selectedProvider) ?? null,
    [providers, selectedProvider],
  )

  const hasValidSelection =
    Boolean(selectedProviderConfig?.models.some((model) => model.id === selectedModel))

  const canRequestSuggestion = Boolean(text.trim()) && hasValidSelection
  const isLoading = isAutoLoading || isManualLoading
  const canGenerate = canRequestSuggestion && !isManualLoading

  useEffect(() => {
    textRef.current = text
  }, [text])

  useEffect(() => {
    suggestionRef.current = suggestion
  }, [suggestion])

  useEffect(() => {
    async function loadProviders() {
      for (const delayMs of [0, 300, 900, 1800]) {
        if (delayMs > 0) {
          await wait(delayMs)
        }

        try {
          const response = await fetch(`${API_BASE_URL}/api/providers`)

          if (!response.ok) {
            throw new Error('Impossibile caricare i provider dal backend.')
          }

          const data = (await response.json()) as ProvidersResponse
          const firstEnabledProvider = data.providers.find((provider) => provider.enabled)

          setProviders(data.providers)
          setSelectedProvider(data.defaultSelection?.provider ?? firstEnabledProvider?.id ?? '')
          setSelectedModel(data.defaultSelection?.model ?? firstEnabledProvider?.models[0]?.id ?? '')
          setError(null)
          setStatus(
            firstEnabledProvider
              ? 'Scrivi e fermati un momento: il suggerimento della prossima frase si aggiornera da solo.'
              : 'Configura almeno una API key nel backend per abilitare i provider.',
          )
          return
        } catch (loadError) {
          if (delayMs !== 1800) {
            continue
          }

          const message =
            loadError instanceof Error ? loadError.message : 'Errore durante il caricamento dei provider.'

          setError(message)
          setStatus('Backend non raggiungibile o non configurato correttamente.')
        }
      }
    }

    void loadProviders()
  }, [])

  useEffect(() => {
    if (!selectedProviderConfig) {
      return
    }

    const modelExists = selectedProviderConfig.models.some((model) => model.id === selectedModel)

    if (!modelExists) {
      setSelectedModel(selectedProviderConfig.models[0]?.id ?? '')
    }
  }, [selectedModel, selectedProviderConfig])

  useEffect(() => {
    return () => {
      if (autoTimerRef.current !== null) {
        window.clearTimeout(autoTimerRef.current)
      }

      activeRequestRef.current?.controller.abort('component-unmount')
    }
  }, [])

  function clearAutoTimer() {
    if (autoTimerRef.current !== null) {
      window.clearTimeout(autoTimerRef.current)
      autoTimerRef.current = null
    }
  }

  function abortActiveRequest(reason: string) {
    activeRequestRef.current?.controller.abort(reason)
  }

  const requestSuggestion = useCallback(async (mode: CompletionMode, nextText: string, force = false) => {
    if (!selectedProvider || !selectedModel || !nextText.trim() || !hasValidSelection) {
      return
    }

    const signature = getRequestSignature(mode, selectedProvider, selectedModel, nextText)

    if (!force) {
      if (activeRequestRef.current?.signature === signature) {
        return
      }

      if (lastResolvedSignatureRef.current === signature && suggestionRef.current) {
        return
      }
    }

    abortActiveRequest('request-replaced')

    const abortController = new AbortController()
    const requestId = requestSequenceRef.current + 1

    requestSequenceRef.current = requestId
    activeRequestRef.current = {
      controller: abortController,
      requestId,
      mode,
      signature,
    }

    setSuggestion('')
    setError(null)

    if (mode === 'manual') {
      setIsManualLoading(true)
      setIsAutoLoading(false)
      setStatus('Il backend sta preparando il completamento della prossima frase...')
    } else {
      setIsAutoLoading(true)
      setIsManualLoading(false)
      setStatus('Suggerimento in aggiornamento mentre scrivi...')
    }

    try {
      const response = await fetch(`${API_BASE_URL}/api/complete`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: nextText,
          provider: selectedProvider,
          model: selectedModel,
          maxOutputTokens: COMPLETION_MAX_TOKENS,
          temperature: COMPLETION_TEMPERATURE,
        }),
        signal: abortController.signal,
      })

      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as { error?: string } | null
        throw new Error(payload?.error ?? 'Richiesta di completamento fallita.')
      }

      if (!response.body) {
        throw new Error('Lo stream di risposta non e disponibile.')
      }

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let streamedSuggestion = ''

      while (true) {
        const { done, value } = await reader.read()

        if (done) {
          break
        }

        const chunk = decoder.decode(value, { stream: true })

        if (!chunk || activeRequestRef.current?.requestId !== requestId) {
          continue
        }

        streamedSuggestion += chunk
        setSuggestion(streamedSuggestion)
      }

      if (activeRequestRef.current?.requestId !== requestId) {
        return
      }

      lastResolvedSignatureRef.current = signature

      setStatus(
        streamedSuggestion
          ? mode === 'manual'
            ? 'Completamento pronto. Puoi appenderlo al testo oppure continuare a scrivere.'
            : 'Suggerimento aggiornato in base al testo corrente.'
          : mode === 'manual'
            ? 'Il modello non ha restituito una frase utile.'
            : 'Nessun suggerimento utile per il testo corrente.',
      )
    } catch (requestError) {
      if (abortController.signal.aborted) {
        if (activeRequestRef.current?.requestId === requestId && mode === 'manual') {
          setStatus('Generazione interrotta.')
        }

        return
      }

      const message =
        requestError instanceof Error ? requestError.message : 'Errore durante il completamento del testo.'

      if (activeRequestRef.current?.requestId !== requestId) {
        return
      }

      setError(message)
      setStatus('La richiesta non e andata a buon fine.')
    } finally {
      if (activeRequestRef.current?.requestId === requestId) {
        activeRequestRef.current = null
        setIsAutoLoading(false)
        setIsManualLoading(false)
      }
    }
  }, [hasValidSelection, selectedModel, selectedProvider])

  useEffect(() => {
    clearAutoTimer()

    if (!canRequestSuggestion) {
      lastResolvedSignatureRef.current = ''
      setSuggestion('')
      return
    }

    const nextAction = autoActionRef.current
    autoActionRef.current = 'debounce'

    if (nextAction === 'skip') {
      return
    }

    if (nextAction === 'immediate') {
      void requestSuggestion('auto', text, true)
      return
    }

    autoTimerRef.current = window.setTimeout(() => {
      void requestSuggestion('auto', textRef.current)
    }, AUTO_SUGGEST_DEBOUNCE_MS)

    return () => {
      clearAutoTimer()
    }
  }, [canRequestSuggestion, requestSuggestion, selectedModel, selectedProvider, text])

  function handleTextChange(nextText: string) {
    const previousText = textRef.current
    const currentSuggestion = suggestionRef.current
    let nextAction: AutoAction = nextText.trim() ? 'debounce' : 'skip'

    if (activeRequestRef.current) {
      abortActiveRequest('text-changed')
    }

    if (currentSuggestion && nextText.startsWith(previousText)) {
      const appendedText = nextText.slice(previousText.length)

      if (currentSuggestion.startsWith(appendedText)) {
        const remainingSuggestion = currentSuggestion.slice(appendedText.length)

        setSuggestion(remainingSuggestion)
        lastResolvedSignatureRef.current = ''
        nextAction = remainingSuggestion ? 'skip' : 'immediate'
      } else {
        setSuggestion('')
      }
    } else if (currentSuggestion) {
      setSuggestion('')
    }

    autoActionRef.current = nextAction
    setError(null)
    setText(nextText)
  }

  function handleStop() {
    clearAutoTimer()
    abortActiveRequest('manual-stop')
  }

  function handleAppendCompletion() {
    if (!suggestion) {
      return
    }

    autoActionRef.current = 'immediate'
    setText((currentText) => currentText + suggestion)
    setSuggestion('')
    lastResolvedSignatureRef.current = ''
    setStatus('Completamento inserito nell editor.')
  }

  function handleResetPreview() {
    setSuggestion('')
    lastResolvedSignatureRef.current = ''
    setError(null)
    setStatus('Preview pulita. Il testo sorgente e rimasto invariato.')
  }

  function handleProviderChange(providerId: ProviderDescriptor['id']) {
    autoActionRef.current = 'debounce'
    lastResolvedSignatureRef.current = ''
    setSuggestion('')
    setSelectedProvider(providerId)
  }

  function handleModelChange(modelId: string) {
    autoActionRef.current = 'debounce'
    lastResolvedSignatureRef.current = ''
    setSuggestion('')
    setSelectedModel(modelId)
  }

  function handleEditorScroll(event: UIEvent<HTMLTextAreaElement>) {
    if (!mirrorRef.current) {
      return
    }

    mirrorRef.current.scrollTop = event.currentTarget.scrollTop
    mirrorRef.current.scrollLeft = event.currentTarget.scrollLeft
  }

  return (
    <main className="page-shell">
      <section className="hero-panel">
        <p className="eyebrow">Completion Only</p>
        <h1>Wisper completa il tuo testo senza trasformarlo in una chat.</h1>
        <p className="lede">
          Scrivi un inizio, scegli provider e modello, poi lascia che l&apos;LLM continui la frase o il
          paragrafo nello stesso tono.
        </p>
        <p className="status-line">{status}</p>
      </section>

      <section className="workspace-grid">
        <section className="editor-panel">
          <div className="panel-header">
            <div>
              <p className="panel-label">Testo sorgente</p>
              <h2>Editor</h2>
            </div>
            <span className="token-pill">{text.length} caratteri</span>
          </div>

          <div className="editor-stack">
            <div ref={mirrorRef} className="editor-mirror" aria-hidden="true">
              <p className="editor-copy">
                {text ? (
                  <>
                    <span>{text}</span>
                    <span className="ghost-suggestion">{suggestion}</span>
                  </>
                ) : (
                  <span className="editor-placeholder">
                    Scrivi qui l'inizio della frase o del paragrafo da completare...
                  </span>
                )}
              </p>
            </div>

            <textarea
              className="source-editor"
              value={text}
              onChange={(event) => handleTextChange(event.target.value)}
              onScroll={handleEditorScroll}
              placeholder="Scrivi qui l'inizio della frase o del paragrafo da completare..."
            />
          </div>

          <div className="controls-grid">
            <label className="control-block">
              <span>Provider</span>
              <select value={selectedProvider} onChange={(event) => handleProviderChange(event.target.value as ProviderDescriptor['id'])}>
                {providers.map((provider) => (
                  <option key={provider.id} value={provider.id} disabled={!provider.enabled}>
                    {provider.label}
                    {provider.enabled ? '' : ' - API key mancante'}
                  </option>
                ))}
              </select>
            </label>

            <label className="control-block">
              <span>Modello</span>
              <select value={selectedModel} onChange={(event) => handleModelChange(event.target.value)}>
                {(selectedProviderConfig?.models ?? []).map((model) => (
                  <option key={model.id} value={model.id}>
                    {model.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="model-description">
            {selectedProviderConfig?.models.find((model) => model.id === selectedModel)?.description ??
              'Seleziona un modello disponibile.'}
          </div>

          <div className="button-row">
            <button className="primary-button" onClick={() => void requestSuggestion('manual', text, true)} disabled={!canGenerate}>
              {isManualLoading ? 'Generazione in corso...' : 'Completa il testo'}
            </button>
            <button className="secondary-button" onClick={handleStop} disabled={!isLoading}>
              Interrompi
            </button>
            <button className="secondary-button" onClick={handleAppendCompletion} disabled={!suggestion || isLoading}>
              Appendi all editor
            </button>
            <button className="secondary-button" onClick={handleResetPreview} disabled={!suggestion && !error}>
              Pulisci preview
            </button>
          </div>

          {error ? <p className="error-banner">{error}</p> : null}
        </section>

        <section className="preview-panel">
          <div className="panel-header">
            <div>
              <p className="panel-label">Output</p>
              <h2>Preview suggerimento</h2>
            </div>
            <span className="token-pill accent-pill">{suggestion.length} caratteri</span>
          </div>

          <div className="preview-surface">
            <p className="preview-copy">
              <span>{text || 'Il testo sorgente comparira qui.'}</span>
              <span className="completion-ink">{suggestion || ' ...'}</span>
            </p>
          </div>

          <div className="provider-board">
            {providers.map((provider) => (
              <article
                key={provider.id}
                className={`provider-card ${provider.id === selectedProvider ? 'provider-card-active' : ''}`}
              >
                <div>
                  <p>{provider.label}</p>
                  <strong>{provider.enabled ? 'Pronto' : 'Non configurato'}</strong>
                </div>
                <span>{provider.models.length} modelli</span>
              </article>
            ))}
          </div>
        </section>
      </section>
    </main>
  )
}

export default App
