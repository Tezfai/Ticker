export type LlmConfig = {
  geminiKey?: string
  geminiModel?: string
  openaiKey?: string
  openaiModel?: string
}

/** One short JSON answer from whichever AI provider has a key, or null when none answers. */
export async function callFastLlm(
  cfg: LlmConfig,
  systemPrompt: string,
  userPayload: string,
  fetcher: typeof fetch,
  { tokens, seconds = 20 }: { tokens?: number; seconds?: number } = {},
): Promise<{ engine: 'gemini' | 'openai'; model: string; text: string } | null> {
  if (cfg.geminiKey) {
    const model = cfg.geminiModel || 'gemini-2.5-flash'
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(cfg.geminiKey)}`
    const response = await fetcher(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(seconds * 1000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: [{ role: 'user', parts: [{ text: userPayload }] }],
        generationConfig: {
          temperature: 0.15,
          maxOutputTokens: tokens ?? 700,
          responseMimeType: 'application/json',
        },
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      candidates?: { content?: { parts?: { text?: string }[] } }[]
    }
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text
    return text ? { engine: 'gemini', model, text } : null
  }
  if (cfg.openaiKey) {
    const model = cfg.openaiModel || 'gpt-4.1-mini'
    const response = await fetcher('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.openaiKey}`,
      },
      signal: AbortSignal.timeout(seconds * 1000),
      body: JSON.stringify({
        model,
        temperature: 0.15,
        max_tokens: tokens ?? 900,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: userPayload },
        ],
      }),
    })
    if (!response.ok) return null
    const data = (await response.json()) as {
      choices?: { message?: { content?: string } }[]
    }
    const text = data.choices?.[0]?.message?.content
    return text ? { engine: 'openai', model, text } : null
  }
  return null
}
