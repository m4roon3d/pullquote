// Bring-your-own-key model calls. Browser and Node. Keys are passed in, never stored here.

export const PROVIDERS = {
  gemini: { label: 'Google Gemini', defaultModel: 'gemini-flash-latest' },
  openai: { label: 'OpenAI or compatible', defaultModel: 'gpt-5-mini', defaultBase: 'https://api.openai.com/v1' },
};

export async function complete({ provider, apiKey, model, baseUrl, prompt, signal }) {
  if (!apiKey) throw new Error('No API key set.');
  if (provider === 'gemini') return gemini({ apiKey, model, prompt, signal });
  return openai({ apiKey, model, baseUrl, prompt, signal });
}

async function gemini({ apiKey, model, prompt, signal }) {
  const m = (model || PROVIDERS.gemini.defaultModel).replace(/^models\//, '');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(m)}:generateContent`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.6, responseMimeType: 'application/json' },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Gemini: ${data.error?.message || res.status}`);
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!text) throw new Error('Gemini returned an empty answer.');
  return text;
}

async function openai({ apiKey, model, baseUrl, prompt, signal }) {
  const base = (baseUrl || PROVIDERS.openai.defaultBase).replace(/\/+$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    signal,
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify({
      model: model || PROVIDERS.openai.defaultModel,
      messages: [
        { role: 'system', content: 'You are a precise tech news editor. Reply with JSON only.' },
        { role: 'user', content: prompt },
      ],
      response_format: { type: 'json_object' },
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Model API: ${data.error?.message || res.status}`);
  const text = data.choices?.[0]?.message?.content || '';
  if (!text) throw new Error('The model returned an empty answer.');
  return text;
}
