import type { z } from 'zod';

export interface LlmJsonRequest<T> {
  systemPrompt: string;
  userPrompt: string;
  schema: z.ZodType<T, z.ZodTypeDef, unknown>;
  temperature?: number;
  maxTokens?: number;
  fastMode?: boolean;
  timeoutMs?: number;
}

export type LlmJsonResponse<T> =
  | {
      ok: true;
      data: T;
      provider: string;
      model: string;
      inputTokens: number;
      outputTokens: number;
    }
  | {
      ok: false;
      code: 'unconfigured' | 'budget_exceeded' | 'provider_error' | 'validation_error';
      messageZh: string;
      rawText?: string;
      provider?: string;
      model?: string;
    };

export interface TtsSynthesisResult {
  ok: true;
  audioBuffer: Buffer;
  contentType: string;
  provider: string;
  model: string;
  voice: string;
  cacheHit: boolean;
  isSyntheticVoice: true;
  attributionLabelZh: string;
}

export interface TtsUnavailableResult {
  ok: false;
  code: 'unconfigured' | 'budget_exceeded' | 'invalid_text' | 'provider_error';
  fallbackToBrowserTts: boolean;
  messageZh: string;
}

export interface SttTranscriptionResult {
  ok: true;
  transcriptJa: string;
  provider: string;
  model: string;
}

export interface SttUnavailableResult {
  ok: false;
  code: 'unconfigured' | 'budget_exceeded' | 'provider_error';
  fallbackToBrowserStt: boolean;
  messageZh: string;
}
