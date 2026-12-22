import type { AppConfig } from '../config.js';

export interface AiGenerateOptions {
  timeoutMs?: number;
  maxTokens?: number;
}

export interface AiProvider {
  readonly name: string;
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

  constructor(
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  async generateText(
    prompt: string,
    options: AiGenerateOptions = {}
  ): Promise<string | null> {
    const timeoutMs = options.timeoutMs ?? 2000;
    const modelName = this.model || 'gemini-2.0-flash';
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelName
    )}:generateContent?key=${encodeURIComponent(this.apiKey)}`;

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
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

  constructor(
    private readonly apiKey: string,
    private readonly model: string
  ) {}

  async generateText(
    prompt: string,
    options: AiGenerateOptions = {}
  ): Promise<string | null> {
    const timeoutMs = options.timeoutMs ?? 2000;
    const modelName = this.model || 'llama-3.1-8b-instant';

    try {
      const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${this.apiKey}`,
        },
        signal: AbortSignal.timeout(timeoutMs),
        body: JSON.stringify({
          model: modelName,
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
