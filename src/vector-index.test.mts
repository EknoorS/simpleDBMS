// @author Rik Robben, Ilias Deschuyter
// @date 2025-03-18

import { describe, expect, test } from 'vitest';
import { Layer, type NodeData, type Node, HNSWIndex } from './vector-index.mjs';
import { MockFile } from './file.mjs';
import { PageTableFile, type VirtualAddress } from './freeblockfile.mjs';
import { EMBEDDING_DIM, embeddingToBytes, type Embedding } from './ollama-api.mjs';

// Helper function to create an Embedding from an array of numbers.
function createEmbedding(values: number[]): Embedding {
  const buffer = Buffer.alloc(EMBEDDING_DIM * 4);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    const value = i < values.length ? values[i] : 0;
    buffer.writeFloatLE(value, i * 4);
  }
  return buffer as Embedding;
}

async function makeLayer(address?: VirtualAddress): Promise<[Layer, PageTableFile]> {
  const mockFile = new MockFile();
  await mockFile.open();
  const blockFile = await PageTableFile.open(mockFile);
  return [Layer.create(blockFile, address, 3), blockFile];
}

async function fillLayer(
  layer: Layer,
  blockFile: PageTableFile,
  amountEmbeddings: number,
  alwaysFirstThree = true,
): Promise<Node[]> {
  const embeddings = new Array<Embedding>();
  const nodesData = new Array<NodeData>();
  const nodes = new Array<Node>();
  const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
  const embeddingLength = EMBEDDING_DIM * 4;
  for (let i = 0; i < amountEmbeddings; i++) {
    const embedding = Buffer.alloc(EMBEDDING_DIM * 4) as Embedding;
    embedding.writeFloatLE(1 / Math.sqrt(2), i * 4);
    embedding.writeFloatLE(1 / Math.sqrt(2), (i + 1) * 4);
    embeddings.push(embedding);
    await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
    nodesData.push({ embeddingPointer: embeddingAddress + i * embeddingLength, dataPointer: 0 });
    if (alwaysFirstThree) {
      nodes.push(await layer.addNode(nodesData[i], new Set(nodes.slice(0, 3))));
    } else {
      nodes.push(await layer.addNode(nodesData[i], new Set(nodes.slice(Math.max(i - 3, 0), i))));
    }
  }
  return nodes;
}

/**
 * Generates a random normalized embedding buffer.
 * @returns {Embedding} A buffer of length 4 * EMBEDDING_DIM representing a normalized vector.
 */
function generateNormalizedEmbedding(): Embedding {
  const embedding = Buffer.alloc(4 * EMBEDDING_DIM) as Embedding;
  const values = new Float32Array(EMBEDDING_DIM);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    values[i] = Math.random();
  }
  const norm = Math.sqrt(values.reduce((sum, value) => sum + value * value, 0));
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    embedding.writeFloatLE(values[i] / norm, i * 4);
  }
  return embedding;
}

/**
 * Calculates the L2 norm of an embedding buffer.
 * @param embedding The embedding buffer of length 4 * EMBEDDING_DIM.
 * @returns {number} The L2 norm of the embedding.
 */
function getEmbeddingNorm(embedding: Embedding): number {
  let norm = 0;

  for (let i = 0; i < EMBEDDING_DIM; i++) {
    const value = embedding.readFloatLE(i * 4);
    norm += value * value;
  }

  return Math.sqrt(norm);
}

describe('Layer', () => {
  test('creating a layer', async () => {
    await makeLayer();
  });
  test('adding a node and getting neighbors', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings);

    const neighborsLast = await layer.getNeighbors(nodes[amountEmbeddings - 1]);

    // neighbors of last node equal the first 3 (nothing added since this one otherwise it could change)
    expect(new Set(nodes.slice(0, 3))).toEqual(neighborsLast);

    const neighborsSecond = await layer.getNeighbors(nodes[1]);
    // this should include the first and third since these are close to neighborsSecond (all others at 90°), and then the last one since it was added last
    // the other neighbors are removed as the next one is added
    expect(new Set([nodes[0], nodes[2], nodes[amountEmbeddings - 1]])).toEqual(neighborsSecond);
  });
  test('selecting closest neighbors', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings, false);
    const lastEmbedding = await layer.getEmbedding(
      (await layer.getNodeInfo(nodes[amountEmbeddings - 1]))[0].embeddingPointer,
    );
    const closestLast = await layer.selectNeighbors(lastEmbedding, new Set(nodes.slice(0, amountEmbeddings - 1)), 1);
    // second to last neighbor should be the closest
    expect(new Set([nodes[amountEmbeddings - 2]])).toEqual(closestLast);

    const secondEmbedding = await layer.getEmbedding((await layer.getNodeInfo(nodes[1]))[0].embeddingPointer);
    const neighborsSecond = await layer.selectNeighbors(secondEmbedding, new Set(nodes), 3);
    // first three should be the closest
    expect(new Set([nodes[0], nodes[1], nodes[2]])).toEqual(neighborsSecond);
  });
  test('cosine similarity', () => {
    const embedding1 = createEmbedding(new Array(EMBEDDING_DIM).fill(1) as number[]);
    const embedding2 = createEmbedding(new Array(EMBEDDING_DIM).fill(2) as number[]);
    const expected1 = 512;
    const result1 = Layer.calculateCosineSimilarity(embedding1, embedding2);
    expect(result1).toBeCloseTo(expected1);
    const values1 = Array.from({ length: EMBEDDING_DIM }, (_, i) => i);
    const values2 = Array.from({ length: EMBEDDING_DIM }, (_, i) => EMBEDDING_DIM - 1 - i);
    const embedding3 = createEmbedding(values1);
    const embedding4 = createEmbedding(values2);
    let expected2 = 0;
    for (let i = 0; i < EMBEDDING_DIM; i++) {
      expected2 += i * (EMBEDDING_DIM - 1 - i);
    }
    const result2 = Layer.calculateCosineSimilarity(embedding3, embedding4);
    expect(result2).toBeCloseTo(expected2);
  });
  test('save, load and clear test', async () => {
    const [layer, blockFile] = await makeLayer(0);
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings, false);

    const firstNeighbors = await layer.getNeighbors(nodes[0]);

    await layer.save();

    const loadedLayer = await Layer.load(blockFile, 0);
    expect(await loadedLayer.getNeighbors(nodes[0])).toEqual(firstNeighbors);

    await loadedLayer.clear();
  });
  test('searchLayer', async () => {
    const [layer, blockFile] = await makeLayer();
    // Fill the layer with 5 nodes.
    const nodes = await fillLayer(layer, blockFile, 5);

    // Create a query vector that is identical to node0's embedding.
    // Because all embeddings are normalized, node0 should have cosine similarity 1.
    const queryVector = createEmbedding([1 / Math.sqrt(2), 1 / Math.sqrt(2)]);

    // Start the search from node2.
    const enterPoint = new Set<Node>([nodes[2]]);

    // Request the top 2 nearest nodes.
    const k = 2;
    const nearestNodes = await layer.searchLayer(queryVector, enterPoint, k);

    // Compute cosine similarities for all nodes in the layer.
    const similarities = await Promise.all(
      nodes.map(async (node) => {
        const [nodeData] = await layer.getNodeInfo(node);
        const embedding = await layer.getEmbedding(nodeData.embeddingPointer);
        return { node, sim: Layer.calculateCosineSimilarity(queryVector, embedding) };
      }),
    );

    // Sort nodes descending by similarity.
    similarities.sort((a, b) => b.sim - a.sim);

    console.log(similarities);
    for (let i = 0; i < 5; i++) {
      console.log(nodes[i]);
      console.log(await layer.getNeighbors(nodes[i]));
    }

    // The expected top-k nodes (highest two cosine similarities).
    const expectedSet = new Set<Node>([similarities[0].node, similarities[1].node]);

    expect(nearestNodes).toEqual(expectedSet);
  });
});

describe('HNSWIndex', () => {
  test('creating and saving an index', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile);
    const index = HNSWIndex.create(blockFile, 0);
    await index.save();
  });
  test('inserting nodes in the index', async () => {
    for (let j = 0; j < 1; j++) {
      const amountEmbeddings = 20;

      const mockFile = new MockFile();
      await mockFile.open();
      const blockFile = await PageTableFile.open(mockFile);
      const index = HNSWIndex.create(blockFile, 0);
      const embeddings = new Array<Embedding>();
      const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
      const embeddingLength = EMBEDDING_DIM * 4;
      for (let i = 0; i < amountEmbeddings; i++) {
        const embedding = generateNormalizedEmbedding();
        embeddings.push(embedding);
        await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
        await index.insert(embeddingAddress + i * embeddingLength, 0);
      }
      console.log('maxlayer', index.maxLayer);
    }
  });
  // test('getting the nearest neighbor', async () => {
  //   const amountEmbeddings = 20;

  //   const mockFile = new MockFile();
  //   await mockFile.open();
  //   const blockFile = await PageTableFile.open(mockFile);
  //   const index = HNSWIndex.create(blockFile, 0);
  //   const embeddings = new Array<Embedding>();
  //   const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
  //   const embeddingLength = EMBEDDING_DIM * 4;
  //   const embeddingLowestLayerNodes = Array<Node>();
  //   for (let i = 0; i < amountEmbeddings; i++) {
  //     const embedding = generateNormalizedEmbedding();
  //     embeddings.push(embedding);
  //     await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
  //     embeddingLowestLayerNodes.push(await index.insert(embeddingAddress + i * embeddingLength, 0));
  //   }

  //   for (let i = 0; i < amountEmbeddings; i++) {
  //     // console.log(await index.layers[0].getNeighbors(embeddingLowestLayerNodes[i]));
  //   }

  //   const queryEmbedding = generateNormalizedEmbedding();
  //   const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
  //   expect(result[0].length).toBe(5);
  //   expect(result[1].length).toBe(5);
  //   // console.log(result[1]);
  // });
  // test('saving and loading an index', async () => {
  //   const amountEmbeddings = 10;

  //   const mockFile = new MockFile();
  //   await mockFile.open();
  //   const blockFile = await PageTableFile.open(mockFile);
  //   const index = HNSWIndex.create(blockFile, 0);
  //   const embeddings = new Array<Embedding>();
  //   const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amountEmbeddings);
  //   const embeddingLength = EMBEDDING_DIM * 4;
  //   for (let i = 0; i < amountEmbeddings; i++) {
  //     const embedding = generateNormalizedEmbedding();
  //     embeddings.push(embedding);
  //     await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
  //     await index.insert(embeddingAddress + i * embeddingLength, 0);
  //   }

  //   index.save();
  //   const loadedIndex = await HNSWIndex.load(blockFile, 0);
  // });
});
