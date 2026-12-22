import type { AiProvider } from './ai/provider.js';

const ABUSIVE_WORDS = [
  // English
  'fuck',
  'fucking',
  'fucker',
  'motherfucker',
  'bitch',
  'asshole',
  'bastard',
  'slut',
  'whore',
  'dickhead',
  'cunt',
  'retard',
  // Hindi / Hinglish (Latin & Devanagari)
  'madarchod',
  'madarchodh',
  'behenchod',
  'bhenchod',
  'bhosdike',
  'bhosdi',
  'chutiya',
  'chutiye',
  'chut',
  'gandu',
  'gaandu',
  'harami',
  'kamina',
  'kamine',
  'kutta',
  'kutti',
  'randi',
  'lauda',
  'loda',
  'lund',
  'jhaatu',
  'jhatu',
  'bsdk',
  'mc',
  'bc',
  'bkl',
  'mkc',
  'bkc',
  'मादरचोद',
  'बहनचोद',
  'भोसड़ीके',
  'चूतिया',
  'गांडू',
  'हरामी',
  'रंडी',
  'कमीना',
  'लौड़ा',
];

function normalizeForFilter(text: string): string {
  return text
    .toLowerCase()
    .replace(/[@4]/g, 'a')
    .replace(/[3]/g, 'e')
    .replace(/[1!]/g, 'i')
    .replace(/[0]/g, 'o')
    .replace(/[$5]/g, 's')
    .replace(/[^a-z0-9\u0900-\u097f\s]/g, ' ');
}

export function isAbusiveByWordList(text: string): boolean {
  const normalized = normalizeForFilter(text);
  const tokens = normalized.split(/\s+/).filter(Boolean);
  for (const token of tokens) {
    if (ABUSIVE_WORDS.includes(token)) {
      return true;
    }
  }
  // Also catch joined obfuscated forms of longer slurs
  const collapsed = normalized.replace(/\s+/g, '');
  for (const word of ABUSIVE_WORDS) {
    if (word.length >= 5 && collapsed.includes(word)) {
      return true;
    }
  }
  return false;
}

export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function moderateChatText(
  text: string,
  ai: AiProvider,
  timeoutMs = 2000
): Promise<{ allowed: boolean; reason?: string; method: 'llm' | 'wordlist' }> {
  if (ai.isEnabled) {
    const prompt = [
      'You are a strict cricket live-chat moderator.',
      'Detect abusive language, profanity, slurs, harassment, or hate speech in English, Hindi, or Hinglish (including abbreviated or obfuscated forms like bsdk, mc, bc).',
      'Respond with ONLY one word: ALLOW or BLOCK.',
      `Message: ${JSON.stringify(text)}`,
    ].join('\n');

    const verdict = await ai.generateText(prompt, { timeoutMs, maxTokens: 10 });
    if (verdict) {
      const upper = verdict.trim().toUpperCase();
      if (upper.includes('BLOCK')) {
        return {
          allowed: false,
          reason: 'Message rejected by chat moderation',
          method: 'llm',
        };
      }
      if (upper.includes('ALLOW')) {
        return { allowed: true, method: 'llm' };
      }
    }
    // Timeout or unclear response -> fall back to word-list filter
  }

  if (isAbusiveByWordList(text)) {
    return {
      allowed: false,
      reason: 'Message rejected by chat moderation',
      method: 'wordlist',
    };
  }

  return { allowed: true, method: 'wordlist' };
}
