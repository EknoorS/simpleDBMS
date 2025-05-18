// @author Rik Robben, Ilias Deschuyter
// @date 2025-5-17

import { describe, expect, test } from 'vitest';
import { Layer, type NodeData, type Node, HNSWIndex, type DistanceFunction } from './vector-index.mjs';
import { MockFile, type File } from './file.mjs';
import { PageTableFile, type VirtualAddress } from './freeblockfile.mjs';
import { EMBEDDING_DIM, embeddingToBytes, type Embedding } from './ollama-api.mjs';

// Helper function to create an Embedding from an array of numbers.
export function createEmbedding(values: number[]): Embedding {
  const buffer = Buffer.alloc(EMBEDDING_DIM * 4);
  for (let i = 0; i < EMBEDDING_DIM; i++) {
    const value = i < values.length ? values[i] : 0;
    buffer.writeFloatLE(value, i * 4);
  }
  return buffer as Embedding;
}

async function makeLayer(): Promise<[Layer, PageTableFile]> {
  const mockFile = new MockFile();
  await mockFile.open();
  const blockFile = await PageTableFile.open(mockFile);
  return [Layer.create(blockFile, 3, 8), blockFile];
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
    nodesData.push({ embeddingPointer: embeddingAddress + i * embeddingLength, dataBytes: Buffer.alloc(8) });
    if (alwaysFirstThree) {
      nodes.push(await layer.addNode(nodesData[i], nodes.slice(0, 3)));
    } else {
      nodes.push(await layer.addNode(nodesData[i], nodes.slice(Math.max(i - 3, 0), i)));
    }
  }
  return nodes;
}

/**
 * Generates a random normalized embedding buffer.
 * @returns {Embedding} A buffer of length 4 * EMBEDDING_DIM representing a normalized vector.
 */
export function generateNormalizedEmbedding(): Embedding {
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
    expect(new Set(nodes.slice(0, 3))).toEqual(new Set(neighborsLast));

    const neighborsSecond = await layer.getNeighbors(nodes[1]);
    // this should include the first and third since these are close to neighborsSecond (all others at 90°), and then the last one since it was added last
    // the other neighbors are removed as the next one is added
    expect(new Set([nodes[0], nodes[2], nodes[amountEmbeddings - 1]])).toEqual(new Set(neighborsSecond));
  });
  test('should throw when adding too many neighbors', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const embedding = Buffer.alloc(EMBEDDING_DIM * 4) as Embedding;
    embedding.writeFloatLE(1, 0);
    const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4);
    await blockFile.write(embeddingAddress, embeddingToBytes(embedding));
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings);
    const nodeData = { embeddingPointer: embeddingAddress, dataBytes: Buffer.alloc(8) } as NodeData;
    await expect(async () => await layer.addNode(nodeData, nodes)).rejects.toThrow();
  });
  test('selecting closest neighbors', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings, false);
    const lastEmbedding = await layer.getEmbedding(
      (await layer.getNodeInfo(nodes[amountEmbeddings - 1]))[0].embeddingPointer,
    );
    // if one is asked it should give the closest
    const closestLast = layer.selectNeighbors(
      await layer.getNearestHeap(lastEmbedding, nodes.slice(0, amountEmbeddings - 1)),
      1,
    );
    // second to last neighbor should be the closest
    expect([nodes[amountEmbeddings - 2]]).toEqual(closestLast);

    const secondEmbedding = await layer.getEmbedding((await layer.getNodeInfo(nodes[1]))[0].embeddingPointer);
    layer.selectNeighbors(await layer.getNearestHeap(secondEmbedding, nodes), 3);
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
  test('toBytes, fromBytes and clear test', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings, false);
    expect(layer.amountNodes).toEqual(amountEmbeddings);

    const firstNeighbors = await layer.getNeighbors(nodes[0]);

    const loadedLayer = await Layer.fromBytes(blockFile, 8, layer.toBytes());
    expect(new Set(await loadedLayer.getNeighbors(nodes[0]))).toEqual(new Set(firstNeighbors));

    await loadedLayer.clear();
  });
  test('searchLayer', async () => {
    const [layer, blockFile] = await makeLayer();
    // Fill the layer with 5 nodes.
    const nodes = await fillLayer(layer, blockFile, 5);
    expect(layer.amountNodes).toEqual(5);

    // Create a query vector that is identical to node0's embedding.
    // Because all embeddings are normalized, node0 should have cosine similarity 1.
    const queryVector = createEmbedding([1 / Math.sqrt(2), 1 / Math.sqrt(2)]);

    // Start the search from node2.
    const enterPoint = [nodes[2]];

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

    // The expected top-k nodes (highest two cosine similarities).
    const expectedArray = [similarities[0].node, similarities[1].node];

    const result = new Set<Node>();
    for (const nodeSimData of nearestNodes) {
      result.add(nodeSimData.node);
    }

    expect(result).toEqual(new Set(expectedArray));
  });
  test('deleting elements', async () => {
    const [layer, blockFile] = await makeLayer();
    const amountEmbeddings = 6;
    const nodes = await fillLayer(layer, blockFile, amountEmbeddings);

    await layer.deleteNode(nodes[0]);
    expect(layer.amountNodes).toEqual(amountEmbeddings - 1);

    // Create a query vector that is identical to node0's embedding.
    // Because all embeddings are normalized, node0 should have cosine similarity 1.
    const queryVector = createEmbedding([1 / Math.sqrt(2), 1 / Math.sqrt(2)]);

    // Start the search from node2.
    const enterPoint = [nodes[2]];

    // Request the top 1 nearest node.
    const k = 1;
    const nearestNode = await layer.searchLayer(queryVector, enterPoint, k);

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

    // The first node is deleted, shouldn't be returned
    const expectedArray = [similarities[1].node];
    const result = nearestNode.pop()?.node;
    expect(new Set([result])).toEqual(new Set(expectedArray));
  });
});

async function createIndex(
  distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
): Promise<[HNSWIndex, PageTableFile, File]> {
  const mockFile = new MockFile();
  await mockFile.open();
  const blockFile = await PageTableFile.open(mockFile);
  return [HNSWIndex.create(blockFile, 0, distanceFunction), blockFile, mockFile];
}

export async function fillIndexRandom(
  index: HNSWIndex,
  blockFile: PageTableFile,
  amount: number,
): Promise<
  {
    addressInIndex: VirtualAddress;
    layerNumber: number;
    bottomAddressInIndex: VirtualAddress;
  }[]
> {
  const embeddings = new Array<Embedding>();
  const embeddingAddress = await blockFile.alloc(EMBEDDING_DIM * 4 * amount);
  const embeddingLength = EMBEDDING_DIM * 4;
  const results = new Array<{
    addressInIndex: VirtualAddress;
    layerNumber: number;
    bottomAddressInIndex: VirtualAddress;
  }>();
  for (let i = 0; i < amount; i++) {
    const embedding = generateNormalizedEmbedding();
    embeddings.push(embedding);
    await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
    results.push(await index.insert(embeddingAddress + i * embeddingLength, i, i));
  }
  return results;
}

describe('HNSWIndex', () => {
  test('creating and saving an index', async () => {
    const [index, _] = await createIndex();
    await index.save();
  });
  test('inserting nodes in the index', async () => {
    const amountEmbeddings = 30;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);
  });
  test('getting the nearest neighbor', async () => {
    const amountEmbeddings = 20;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);

    const queryEmbedding = generateNormalizedEmbedding();
    const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
    expect(result[0].length).toBe(5);
    expect(result[1].length).toBe(5);
  });
  test('should throw on intermediate buffer smaller then k', async () => {
    const amountEmbeddings = 20;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);

    const queryEmbedding = generateNormalizedEmbedding();
    await expect(async () => await index.getNearestNeighbors(queryEmbedding, 5, 3)).rejects.toThrow();
  });
  test('saving and loading an index', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);

    const testQuery = generateNormalizedEmbedding();
    const resultBefore = await index.getNearestNeighbors(testQuery, 5, 10);

    await index.save();
    const loadedIndex = await HNSWIndex.load(blockFile, 0);
    const resultAfter = await loadedIndex.getNearestNeighbors(testQuery, 5, 10);

    expect(resultAfter).toEqual(resultBefore);
  });
  test('clearing an index', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);
    await index.save();

    await index.clear();
  });
  test('getLowestNode & addDocumentLength', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile] = await createIndex();
    const results = await fillIndexRandom(index, blockFile, amountEmbeddings);
    for (let i = 0; i < amountEmbeddings; i++) {
      const res = results[i];
      expect(await index.getLowestNode(res.addressInIndex, res.layerNumber)).toEqual(res.bottomAddressInIndex);
      await index.addDocumentLength(res.bottomAddressInIndex, 0, 0);
    }
  });
  test('clear and refill', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile] = await createIndex();
    await fillIndexRandom(index, blockFile, amountEmbeddings);
    await index.save();

    await index.clear();
    await fillIndexRandom(index, blockFile, amountEmbeddings);
  });
  test('deleting a document', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile] = await createIndex();
    const results = await fillIndexRandom(index, blockFile, amountEmbeddings);
    for (let i = 0; i < amountEmbeddings; i++) {
      await index.remove(results[i].addressInIndex, results[i].layerNumber);
      const queryEmbedding = generateNormalizedEmbedding();
      const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
      for (const res of result[0]) {
        expect(res.documentPointer).toBeGreaterThan(i);
      }
      // result length could be less then 5 due to isolated clusters
      expect(result[0].length).toBeLessThan(amountEmbeddings - i);
    }
  });
  test('bug (bug was for amountEmbeddings=500, but that takes too long)', async () => {
    const amountEmbeddings = 5;
    const [index, blockFile, mockFile] = await createIndex();
    const results = await fillIndexRandom(index, blockFile, amountEmbeddings);
    for (let i = 0; i < amountEmbeddings - amountEmbeddings / 10; i++) {
      await index.remove(results[i].addressInIndex, results[i].layerNumber);
      const queryEmbedding = generateNormalizedEmbedding();
      const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
      for (const res of result[0]) {
        expect(res.documentPointer).toBeGreaterThan(i);
      }
      // result length could be less then 5 due to isolated clusters
      expect(result[0].length).toBeLessThan(amountEmbeddings - i);
    }
    await index.save();
    await blockFile.commit();
    const newBlockFile = await PageTableFile.open(mockFile);
    const newIndex = await HNSWIndex.load(newBlockFile, 0);
    await newIndex.getNearestNeighbors(generateNormalizedEmbedding(), 5, 100);
  });
  test('loading with tombstones', async () => {
    const amountEmbeddings = 10;
    const [index, blockFile, mockFile] = await createIndex();
    const results = await fillIndexRandom(index, blockFile, amountEmbeddings);
    for (let i = 0; i < amountEmbeddings - amountEmbeddings / 2; i++) {
      await index.remove(results[i].addressInIndex, results[i].layerNumber);
      const queryEmbedding = generateNormalizedEmbedding();
      const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
      for (const res of result[0]) {
        expect(res.documentPointer).toBeGreaterThan(i);
      }
      // result length could be less then 5 due to isolated clusters
      expect(result[0].length).toBeLessThan(amountEmbeddings - i);
    }
    await index.save();
    await blockFile.commit();
    const newBlockFile = await PageTableFile.open(mockFile);
    const newIndex = await HNSWIndex.load(newBlockFile, 0);
    const result = await newIndex.getNearestNeighbors(generateNormalizedEmbedding(), 5, 100);
    expect(result[0].length).toBeLessThanOrEqual(amountEmbeddings - Math.floor(amountEmbeddings / 2));
  });
  test('euclidean distance', async () => {
    const amountEmbeddings = 5;
    const [index, blockFile] = await createIndex('EUCLIDIAN_DISTANCE');
    await fillIndexRandom(index, blockFile, amountEmbeddings);

    const queryEmbedding = generateNormalizedEmbedding();
    const result = await index.getNearestNeighbors(queryEmbedding, 5, 10);
    expect(result[0].length).toBe(5);
    expect(result[1].length).toBe(5);
  });
});
