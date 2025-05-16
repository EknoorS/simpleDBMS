//@author Arnaud Vauterin
//@date 1-5-2025

import { describe, bench } from 'vitest';
import { createEmbedding, fillIndexRandom, generateNormalizedEmbedding } from '../vector-index.test.mjs';
import { HNSWIndex, type DistanceFunction, Layer } from '../vector-index.mjs';
import { bytesToEmbedding, EMBEDDING_DIM, embeddingToBytes, type Embedding } from '../ollama-api.mjs';
import { PageTableFile, type BlockFile, type VirtualAddress } from '../freeblockfile.mjs';
import { fileURLToPath } from 'url';
import path from 'path';
import { RealFile } from '../file.mjs';
import { unlink } from 'node:fs/promises';
import fs from 'fs';

//[100, 300, 1000, 3000, 10000, 30000, 100000]
describe.each([100, 300, 1000, 3000, 10000])(`Searchng HNSWIndex random vectors`, (amountEmbeddings) => {
  let index: HNSWIndex;
  let queryEmbedding: Embedding;
  let blockFile: PageTableFile;
  let alreadyBuilt: boolean;
  let realFile: RealFile;
  bench(
    `n=${amountEmbeddings}`,
    async () => {
      await index.getNearestNeighbors(queryEmbedding, 5, 10);
    },
    {
      setup: async () => {
        const filename = `index-search-${amountEmbeddings}.db`;
        alreadyBuilt = await fileExists(filename);

        if (alreadyBuilt) {
          [blockFile, realFile] = await openBlockFile(filename);
          index = await HNSWIndex.load(blockFile, 0);
        } else {
          [index, blockFile, realFile] = await buildIndex(filename, amountEmbeddings, 'RANDOM', 'COSINE_SIMILARITY');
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

// //[100, 300, 1000, 3000, 10000]
// describe.each([100, 300])(`Searchng HNSWIndex SIFT`, (amountEmbeddings) => {
//   let index: HNSWIndex;
//   let queryEmbedding: Embedding;
//   let blockFile: PageTableFile;
//   let realFile: RealFile;
//   let alreadyBuilt: boolean;
//   bench(
//     `n=${amountEmbeddings}`,
//     async () => {
//       await index.getNearestNeighbors(queryEmbedding, 5, 10);
//     },
//     {
//       setup: async () => {
//         const filename = `index-search-SIFT-${amountEmbeddings}.db`;
//         alreadyBuilt = await fileExists(filename);

//         //load or build the index
//         if (alreadyBuilt) {
//           [blockFile, realFile] = await openBlockFile(filename);
//           index = await HNSWIndex.load(blockFile, 0, 'EUCLIDIAN_DISTANCE');
//         } else {
//           [index, blockFile, realFile] = await buildIndex(
//             filename,
//             amountEmbeddings,
//             'SIFT',
//             'EUCLIDIAN_DISTANCE',
//             false,
//             'siftsmall_base.csv',
//           );
//         }

//         //make query embedding
//         queryEmbedding = createEmbedding(getVectorsFromCSV(`siftsmall_query.csv`)[50]);
//       },
//       teardown: async () => {
//         await realFile.close();
//       },
//     },
//   );
// });

//[100, 300, 1000, 3000, 10000]
// describe.each([100, 300, 1000, 3000, 10000])(`Searchng HNSWIndex Glove`, (amountEmbeddings) => {
//   let index: HNSWIndex;
//   let queryEmbedding: Embedding;
//   let blockFile: PageTableFile;
//   let realFile: RealFile;
//   let alreadyBuilt: boolean;
//   bench(
//     `n=${amountEmbeddings}`,
//     async () => {
//       await index.getNearestNeighbors(queryEmbedding, 5, 10);
//     },
//     {
//       setup: async () => {
//         const filename = `index-search-GloVe-${amountEmbeddings}.db`;
//         alreadyBuilt = await fileExists(filename);

//         //load or build the index
//         if (alreadyBuilt) {
//           [blockFile, realFile] = await openBlockFile(filename);
//           index = await HNSWIndex.load(blockFile, 0, 'COSINE_SIMILARITY');
//         } else {
//           [index, blockFile, realFile] = await buildIndex(
//             filename,
//             amountEmbeddings,
//             'SIFT',
//             'COSINE_SIMILARITY',
//             false,
//             'glove_base.csv',
//           );
//         }

//         //make query embedding
//         queryEmbedding = createEmbedding(getVectorsFromCSV(`glove_query.csv`)[50]);
//       },
//       teardown: async () => {
//         await realFile.close();
//       },
//     },
//   );
// });

// //[100, 300, 1000, 3000, 10000, 30000, 100000]
// describe.each([5])(`Building HNSWIndex`, (amountEmbeddings) => {
//   let index: HNSWIndex;
//   let blockFile: PageTableFile;
//   let realFile: RealFile;
//   let embeddingAddress: VirtualAddress;
//   let embeddingLength: number;
//   let filename: string;
//   const embeddings = new Array<Embedding>(amountEmbeddings);
//   bench(
//     `n=${amountEmbeddings}`,
//     async () => {
//       index = HNSWIndex.create(blockFile, 0);
//       for (let i = 0; i < amountEmbeddings; i++) {
//         await index.insert(embeddingAddress + i * embeddingLength, 0, 0);
//       }
//     },
//     {
//       setup: async () => {
//         filename = `index-build-${amountEmbeddings}.db`;
//         [blockFile, realFile] = await openBlockFile(filename, true, true);

//         //generate and write the embeddings
//         embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
//         embeddingLength = EMBEDDING_DIM * 4;
//         for (let i = 0; i < amountEmbeddings; i++) {
//           embeddings[i] = generateNormalizedEmbedding();
//           await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
//         }
//       },
//       teardown: async () => {
//         await realFile.close();
//         await unlink(path.join(__dirname, filename));
//       },
//     },
//   );
// });

/**
 * This function will find the nearest embedding for some amount of query embeddings.
 * It will do this using the index given in filename and via linear search through
 * all embeddings. The accuracy is the percentage of closest embeddings are equal to
 * the linearly found closest embeddings.
 * @param filename file which contains the index and the embeddings
 * index should be at address 0
 * embeddings should be at address 4096
 * embeddings should follow eachother one after the other
 * @param distanceFunction what distance function to use
 * @param amountEmbeddings the amount of embeddings in the file
 * @param queryEmbeddings the embeddings it should use to test the recall
 * @param ef the amount of entry points in the index
 * @returns accuracy in percent
 */
async function benchAccuracy(
  filename: string,
  distanceFunction: DistanceFunction,
  amountEmbeddings: number,
  queryEmbeddings: Embedding[],
  ef: number,
): Promise<number> {
  if (!(await fileExists(filename))) throw Error('filename does not exist');
  const [blockFile, realFile] = await openBlockFile(filename, false, false);

  const embeddings = new Array<Embedding>(amountEmbeddings);
  for (let i = 0; i < amountEmbeddings; i++) {
    const buffer = await blockFile.read(4096 + EMBEDDING_DIM * 4 * i, EMBEDDING_DIM * 4);
    embeddings[i] = bytesToEmbedding(buffer);
  }

  const calculateSimilarity = Layer.getDistanceFunction(distanceFunction);

  const index = await HNSWIndex.load(blockFile, 0, distanceFunction);

  let amountCorrect = 0;
  for (const queryEmbedding of queryEmbeddings) {
    //linear search to get best match
    let realClosestEmbedding = embeddings[0];
    let realSimilarity = calculateSimilarity(realClosestEmbedding, queryEmbedding);
    for (let j = 0; j < amountEmbeddings; j++) {
      const similarity = calculateSimilarity(embeddings[j], queryEmbedding);
      if (similarity > realSimilarity) {
        realClosestEmbedding = embeddings[j];
        realSimilarity = similarity;
      }
    }

    //index search
    const closestEmbedding = await index.getNearestNeighbors(queryEmbedding, 1, ef);

    if (closestEmbedding[1][0] === 1 - realSimilarity) {
      amountCorrect++;
    }
  }

  await realFile.close();
  return 100 * (amountCorrect / queryEmbeddings.length);
}

//get the vectors of sift out of file (should be .csv)
function getVectorsFromCSV(filename: string): number[][] {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const data = fs.readFileSync(path.join(__dirname, filename), 'utf8');
  return data
    .trim()
    .split('\n')
    .map((line) => line.split(',').map(Number));
}

/**
 * opens blockfile
 * @param filename
 * @param create create if file does not exist (default true)
 * @param overwrite if file exists should it overwrite (default false)
 * @returns blockfile
 */
async function openBlockFile(
  filename: string,
  overwrite: boolean = false,
  create: boolean = true,
): Promise<[BlockFile, RealFile]> {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const tempFilePath = path.join(__dirname, filename);
  const realFile = new RealFile(tempFilePath);
  const existed = await fileExists(filename);
  if (existed) {
    if (overwrite) {
      await realFile.create();
    } else {
      await realFile.open();
    }
  } else {
    if (create) {
      await realFile.create();
    }
  }
  return [await PageTableFile.open(realFile), realFile];
}

async function fileExists(filename: string): Promise<boolean> {
  const __filename = fileURLToPath(import.meta.url);
  const __dirname = path.dirname(__filename);
  const tempFilePath = path.join(__dirname, filename);
  const realFile = new RealFile(tempFilePath);
  try {
    await realFile.open();
  } catch {
    return false;
  }
  await realFile.close();
  return true;
}

/**
 * Builds an index inside filename for you
 * @param filename
 * @param amountEmbeddings amount of embeddings in your index
 * @param type RANDOM (random vectors) SIFT (sift vectors)
 * @param distanceFunction what distance function should the index use
 * @param embeddingsFilename for any other type than RANDOM,
 * @param overwrite overwrite file if filename already existed (be careful)
 * specify a .csv file with following layout:
 * embeddings seperated by newline
 * elements seperated by ,
 */
async function buildIndex(
  filename: string,
  amountEmbeddings: number,
  type: string,
  distanceFunction: DistanceFunction,
  overwrite: boolean = false,
  embeddingsFilename?: string,
): Promise<[HNSWIndex, PageTableFile, RealFile]> {
  if (!overwrite && (await fileExists(filename))) throw new Error('Filename already exists and cannot overwrite');
  const [blockFile, realFile] = await openBlockFile(filename, overwrite);

  let index: HNSWIndex;
  if (type === 'RANDOM') {
    index = HNSWIndex.create(blockFile, 0, distanceFunction);
    await fillIndexRandom(index, blockFile, amountEmbeddings);
    await index.save();
    await blockFile.commit();
  } else if (type === 'SIFT') {
    if (embeddingsFilename === undefined) throw new Error('give a .csv file for type SIFT');
    index = HNSWIndex.create(blockFile, 0, distanceFunction);
    const vectors = getVectorsFromCSV(embeddingsFilename);
    const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
    const embeddingLength = EMBEDDING_DIM * 4;
    for (let i = 0; i < amountEmbeddings; i++) {
      const embedding = createEmbedding(vectors[i]);
      await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embedding));
      await index.insert(embeddingAddress + i * embeddingLength, 0, 0);
    }
    await index.save();
    await blockFile.commit();
  } else throw new Error(`no support for type ${type}`);

  return [index, blockFile, realFile];
}

//await buildIndex('index-search-SIFT-100.db', 100, 'SIFT', 'EUCLIDIAN_DISTANCE', false, 'siftsmall_base.csv');
//await buildIndex('index-search-GloVe-10000.db', 10000, 'SIFT', 'COSINE_SIMILARITY', false, 'glove_base.csv');

// console.log('Testing recall of index SIFT (amntEmb=10000,amntQueries=100,M=10)');
// let queryEmbeddings = getVectorsFromCSV('siftsmall_query.csv').map((vector) => createEmbedding(vector));
// for (const ef of [3, 5, 10, 20, 30, 100]) {
//   console.log(
//     `ef=${ef}, Recall = ${await benchAccuracy('index-search-SIFT-10000.db', 'EUCLIDIAN_DISTANCE', 10000, queryEmbeddings, ef)}%`,
//   );
// }

// console.log('Testing recall of index random (amntEmb=10000,amntQueries=100,M=10)');
// queryEmbeddings = new Array<Embedding>(100);
// for (let i = 0; i < queryEmbeddings.length; i++) {
//   queryEmbeddings[i] = generateNormalizedEmbedding();
// }
// for (const ef of [3, 5, 10, 20, 30, 100]) {
//   console.log(
//     `ef=${ef}, Recall = ${await benchAccuracy('index-search-10000.db', 'COSINE_SIMILARITY', 10000, queryEmbeddings, ef)}%`,
//   );
// }

// console.log('Testing recall of index GloVe (amntEmb=10000,amntQueries=100,M=10)');
// const queryEmbeddings = getVectorsFromCSV('glove_query.csv').map((vector) => createEmbedding(vector));
// for (const ef of [3, 5, 10, 20, 30, 100]) {
//   console.log(
//     `ef=${ef}, Recall = ${await benchAccuracy('index-search-GloVe-10000.db', 'COSINE_SIMILARITY', 10000, queryEmbeddings, ef)}%`,
//   );
// }
