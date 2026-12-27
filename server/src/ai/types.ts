// The AI contract. Feature code depends on this file only, never on a vendor SDK.
//
// A provider does one thing: turn a prompt (and optionally an image) into JSON that
// follows a schema. What to ask and what shape to expect lives in ai/tasks.ts and is
// the same for every provider, so adding a provider is one small adapter file.

import type { z } from 'zod';

export type AiImageType = 'image/jpeg' | 'image/png' | 'image/webp';

export interface AiImage {
  base64: string;
  mediaType: AiImageType;
}

export interface AiJsonRequest<T> {
  system: string;
  prompt: string;
  image?: AiImage;
  /** Shape the answer must have. Keep it to plain required fields so every vendor's JSON mode accepts it. */
  schema: z.ZodType<T>;
  schemaName: string;
}

export interface AiUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface AiJsonResult {
  /** Unvalidated: the router checks it against the request schema. */
  data: unknown;
  model: string;
  usage: AiUsage;
  /** True when nutrition was printed in the photo, on a pack or a menu. */
  printed?: boolean;
}

export interface AiProvider {
  readonly name: string;
  readonly supportsImages: boolean;
  generateJson<T>(request: AiJsonRequest<T>): Promise<AiJsonResult>;
}

export type AiTask = 'text' | 'image';

export interface AiOutcome<T> {
  data: T;
  provider: string;
  model: string;
  usage: AiUsage;
  printed?: boolean;
  latencyMs: number;
}
