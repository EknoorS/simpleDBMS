// @author Vladislav Morozov
// @date 2024-10-21

import ollama from 'ollama';
import type { Branded } from './utils.mjs';
import type { ByteString } from './bytestring.mjs';

export const DEFAULT_EMBEDDING_DIM = 768; // nomic-embed-text does 768
export const EMBEDDING_DIM = 256; // Choose one of: 64, 128, 256, 512, 768
const MODEL = 'nomic-embed-text';
/**
 * DEFAULT_EMBEDDING_DIM-long, normalized
 */
export type Embedding = Branded<Buffer, 'TrimmedModelEmbedding'>;
export type Embedding768n = Branded<number[], 'ModelEmbedding'>;
export function makeRawDBChunk(emb: Embedding768n): Embedding {
  const ans = Buffer.allocUnsafe(EMBEDDING_DIM * 4);
  let norm = 0;
  for (let j = 0; j < EMBEDDING_DIM; j++) {
    const val = emb[j];
    norm += val * val;
  }
  norm = 1 / Math.sqrt(norm);
  for (let j = 0; j < EMBEDDING_DIM; j++) {
    ans.writeFloatLE(emb[j] * norm, j * 4);
  }
  return ans as Embedding;
}

export function embeddingToBytes(emb: Embedding): ByteString {
  return emb as ByteString;
}

export function bytesToEmbedding(buf: ByteString): Embedding {
  return buf as Embedding;
}

/* c8 ignore next 9 requires ollama */
async function embedoll(input: string[]): Promise<Embedding768n[]> {
  const response = await ollama.embed({ model: MODEL, input: input });
  return response.embeddings as Embedding768n[];
}

async function embed1oll(input: string): Promise<Embedding768n> {
  const response = await ollama.embed({ model: MODEL, input: input });
  return response.embeddings[0] as Embedding768n;
}

// FALLBACK

async function embedfall(input: string[]): Promise<Embedding768n[]> {
  const ans = new Array<Embedding768n>(input.length);
  for (let i = 0; i < input.length; i++) ans[i] = await embed1fall(input[i]);
  return ans;
}

async function embed1fall(input: string): Promise<Embedding768n> {
  await Promise.resolve();
  const m = input.length;
  const asciiKeys = new Array<number>(DEFAULT_EMBEDDING_DIM);
  let norm = 0;
  for (let i = 0; i < DEFAULT_EMBEDDING_DIM; i++) {
    const val = input.charCodeAt(i % m);
    asciiKeys[i] = val;
    norm += val * val;
  }
  norm = Math.sqrt(norm);
  for (let i = 0; i < DEFAULT_EMBEDDING_DIM; i++) {
    asciiKeys[i] /= norm;
  }
  return asciiKeys as Embedding768n;
}

// EXPORTS

let ollamaRunning = false;

/* c8 ignore next 3 requires ollama */
export function assertOllama(): void | never {
  if (!ollamaRunning) throw new Error('Requires Ollama');
}

try {
  /* c8 ignore start error without ollama */
  const ls = await ollama.list();
  const modelInstalled =
    ls.models.filter((model) => (model as unknown as { model: string }).model.includes(MODEL)).length > 0;
  if (!modelInstalled) {
    /* FROM: https://github.com/ollama/ollama-js/blob/main/examples/pull-progress/pull.ts */
    console.log(`Downloading ${MODEL}...`);
    let currentDigestDone = false;
    const stream = await ollama.pull({ model: MODEL, stream: true });
    for await (const part of stream) {
      if (part.digest) {
        let percent = 0;
        if (part.completed && part.total) {
          percent = Math.round((part.completed / part.total) * 100);
        }
        process.stdout.clearLine(0); // Clear the current line
        process.stdout.cursorTo(0); // Move cursor to the beginning of the line
        process.stdout.write(`${part.status} ${percent}%...`); // Write the new text
        if (percent === 100 && !currentDigestDone) {
          console.log(); // Output to a new line
          currentDigestDone = true;
        } else {
          currentDigestDone = false;
        }
      } else {
        console.log(part.status);
      }
    }
    /* END FROM */
  }
  ollamaRunning = true;
  /* c8 ignore end  */
} catch (error) {
  if (error instanceof Error && error.cause instanceof Error && error.cause.message?.includes('ECONNREFUSED')) {
    /* c8 ignore next 4 */
    if (process.env['NODE_ENV'] !== 'test') {
      console.error(error);
      console.error('\n\nOllama server not found! Using fallback');
    }
    ollamaRunning = false;
  } else throw error;
}

export const embed = ollamaRunning ? embedoll : embedfall;
export const embed1 = ollamaRunning ? embed1oll : embed1fall;
