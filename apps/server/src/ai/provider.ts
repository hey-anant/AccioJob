import type { AppConfig } from '../config.js';

export const DEFAULT_FREE_GEMINI_MODEL = 'gemini-3.5-flash-lite';
export const DEFAULT_FREE_GROQ_MODEL = 'llama-3.1-8b-instant';

export const FREE_GEMINI_MODELS = new Set<string>([
  'gemini-3.5-flash-lite',
  'gemini-flash-lite-latest',
  'gemini-3.1-flash-lite',
  'gemini-3.1-flash-lite-preview',
  'gemini-3.5-flash',
  'gemini-3.8-flash',
  'gemini-flash-latest',
  'gemma-4-26b-a4b-it',
  'gemma-4-31b-it',
]);

export const FREE_GROQ_MODELS = new Set<string>([
  'llama-3.1-8b-instant',
  'llama-3.3-70b-versatile',
  'gemma2-9b-it',
  'mixtral-8x7b-32768',
]);

export function resolveFreeModel(
  provider: 'gemini' | 'groq',
  requestedModel: string
): string {
  const trimmed = requestedModel.trim();
  if (provider === 'gemini') {
    if (trimmed && FREE_GEMINI_MODELS.has(trimmed)) return trimmed;
    return DEFAULT_FREE_GEMINI_MODEL;
  }
  if (trimmed && FREE_GROQ_MODELS.has(trimmed)) return trimmed;
  return DEFAULT_FREE_GROQ_MODEL;
}

export interface AiGenerateOptions {
  timeoutMs?: number;
  maxTokens?: number;
}

export interface AiProvider {
  readonly name: string;
  readonly model?: string;
  readonly isEnabled: boolean;
  generateText(prompt: string, options?: AiGenerateOptions): Promise<string | null>;
}

class NoopAiProvider implements AiProvider {
  readonly name = 'none';
  readonly isEnabled = false;

  async generateText(): Promise<string | null> {
    return null;
  }
}

class GeminiAiProvider implements AiProvider {
  readonly name = 'gemini';
  readonly isEnabled = true;
  readonly model: string;

  constructor(
    private readonly apiKey: string,
    requestedModel: string
  ) {
    this.model = resolveFreeModel('gemini', requestedModel);
  }

  async generateText(
    prompt: string,
    options: AiGenerateOptions = {}
  ): Promise<string | null> {
    const timeoutMs = options.timeoutMs ?? 2000;
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      this.model
    )}:generateContent`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': this.apiKey,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.2,
            maxOutputTokens: options.maxTokens ?? 200,
          },
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
      return typeof text === 'string' && text.trim() ? text.trim() : null;
    } catch {
      return null;
    }
  }
}

class GroqAiProvider implements AiProvider {
  readonly name = 'groq';
  readonly isEnabled = true;
  readonly model: string;

  constructor(
    private readonly apiKey: string,
    requestedModel: string
  ) {
    this.model = resolveFreeModel('groq', requestedModel);
  }

  async generateText(
    prompt: string,
    options: AiGenerateOptions = {}
  ): Promise<string | null> {
    const timeoutMs = options.timeoutMs ?? 2000;

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model: this.model,
          temperature: 0.2,
          max_tokens: options.maxTokens ?? 200,
          messages: [{ role: 'user', content: prompt }],
        }),
      });
      if (!res.ok) return null;
      const data = (await res.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      const text = data.choices?.[0]?.message?.content;
      return typeof text === 'string' && text.trim() ? text.trim() : null;
    } catch {
      return null;
    }
  }
}

export function createAiProvider(config: AppConfig): AiProvider {
  const key = config.aiApiKey.trim();
  if (!key || config.aiProvider === 'none') {
    return new NoopAiProvider();
  }
  if (config.aiProvider === 'gemini') {
    return new GeminiAiProvider(key, config.aiModel);
  }
  if (config.aiProvider === 'groq') {
    return new GroqAiProvider(key, config.aiModel);
  }
  return new NoopAiProvider();
}
