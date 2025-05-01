//@author Arnaud Vauterin
//@date 1-5-2025

import { describe, bench } from 'vitest';
import { fillIndexRandom, generateNormalizedEmbedding } from '../vector-index.test.mjs';
import { HNSWIndex } from '../vector-index.mjs';
import { EMBEDDING_DIM, embeddingToBytes, type Embedding } from '../ollama-api.mjs';
import { PageTableFile } from '../freeblockfile.mjs';
import { fileURLToPath } from 'url';
import path from 'path';
import { RealFile } from '../file.mjs';

//[100, 300, 1000, 3000, 10000, 30000, 100000]
describe.each([100, 300, 1000])(`Searchng HNSWIndex`, (amountEmbeddings) => {
  let index: HNSWIndex;
  let queryEmbedding: Embedding;
  let blockFile: PageTableFile;
  let realFile: RealFile;
  bench(
    `n=${amountEmbeddings}`,
    async () => {
      await index.getNearestNeighbors(queryEmbedding, 5, 10);
    },
    {
      setup: async () => {
        //open or create file index
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        const tempFilePath = path.join(__dirname, `index-search-${amountEmbeddings}.db`);
        realFile = new RealFile(tempFilePath);
        let alreadyBuilt: boolean;
        try {
          await realFile.open();
          alreadyBuilt = true;
        } catch {
          await realFile.create();
          alreadyBuilt = false;
        }

        //load or build the index
        if (alreadyBuilt) {
          blockFile = await PageTableFile.open(realFile);
          index = await HNSWIndex.load(blockFile, 0);
        } else {
          blockFile = await PageTableFile.open(realFile);
          index = HNSWIndex.create(blockFile, 0);
          await fillIndexRandom(index, blockFile, amountEmbeddings);
          await index.save();
          await blockFile.commit();
        }

        //make query embedding
        queryEmbedding = generateNormalizedEmbedding();
      },
      teardown: async () => {
        await realFile.close();
      },
    },
  );
});

//[100, 300, 1000, 3000, 10000, 30000, 100000]
describe.each([100])(`Building HNSWIndex`, (amountEmbeddings) => {
  let index: HNSWIndex;
  let blockFile: PageTableFile;
  let realFile: RealFile;
  const embeddings = new Array<Embedding>(amountEmbeddings);
  bench(
    `n=${amountEmbeddings}`,
    async () => {
      index = HNSWIndex.create(blockFile, 0);
      const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
      const embeddingLength = EMBEDDING_DIM * 4;
      for (let i = 0; i < amountEmbeddings; i++) {
        await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
        await index.insert(embeddingAddress + i * embeddingLength, 0, 0);
      }
    },
    {
      setup: async () => {
        const __filename = fileURLToPath(import.meta.url);
        const __dirname = path.dirname(__filename);
        const tempFilePath = path.join(__dirname, `index-build-${amountEmbeddings}.db`);
        realFile = new RealFile(tempFilePath);
        await realFile.create();
        blockFile = await PageTableFile.open(realFile);

        //generate the embeddings
        for (let i = 0; i < amountEmbeddings; i++) {
          embeddings[i] = generateNormalizedEmbedding();
        }
      },
      teardown: async () => {
        await blockFile.commit();
      },
    },
  );
});
