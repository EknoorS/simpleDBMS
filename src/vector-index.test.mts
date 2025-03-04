// @author Rik Robben
// @date 2025-03-04

import { describe, expect, test } from 'vitest';
import { Layer, type NodeData, type Node } from './vector-index.mjs';
import { MockFile } from './file.mjs';
import { PageTableFile } from './freeblockfile.mjs';
import {
  bytesToEmbedding,
  embed1,
  EMBEDDING_DIM,
  embeddingToBytes,
  makeRawDBChunk,
  type Embedding,
} from './ollama-api.mjs';

describe('Layer', () => {
  test('creating a layer', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile);
    const layer = Layer.create(blockFile, undefined, 3);
  });
  test('adding a node and getting neighbors', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile);
    const layer = Layer.create(blockFile, undefined, 3);
    const embeddings = new Array<Embedding>();
    const nodesData = new Array<NodeData>();
    const nodes = new Array<Node>();
    const amountEmbeddings = 6;
    const embeddingAddress = await blockFile.alloc(1024);
    const embeddingLength = EMBEDDING_DIM * 4;
    for (let i = 0; i < amountEmbeddings; i++) {
      const embedding = new Float32Array(EMBEDDING_DIM) as Embedding;
      embedding[i] = 1 / Math.sqrt(2);
      embedding[i + 1] = 1 / Math.sqrt(2);
      embeddings.push(embedding);
      await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
      nodesData.push({ embeddingPointer: embeddingAddress + i * embeddingLength, dataPointer: 0 });
      nodes.push(await layer.addNode(nodesData[i], nodes.slice(0, 3)));
    }
    expect(embeddingLength).toEqual(embeddingToBytes(embeddings[0]).length);

    const neighborsLast = await layer.getNeighbors(nodes[amountEmbeddings - 1]);
    // neighbors of last node equal the first 3 (nothing added since this one otherwise it could change)
    expect(nodes.slice(0, 3)).toEqual(neighborsLast);

    const neighborsSecond = await layer.getNeighbors(nodes[1]);
    // this should include the first and third since these are close to neighborsSecond (all others at 90°), and then the last one since it was added last
    // the other neighbors are removed as the next one is added
    expect([nodes[0], nodes[2], nodes[amountEmbeddings - 1]]).toEqual(neighborsSecond);
  });
  test('selecting closest neighbors', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile);
    const layer = Layer.create(blockFile, undefined, 3);
    const embeddings = new Array<Embedding>();
    const nodesData = new Array<NodeData>();
    const nodes = new Array<Node>();
    const amountEmbeddings = 6;
    const embeddingAddress = await blockFile.alloc(1024);
    const embeddingLength = EMBEDDING_DIM * 4;
    for (let i = 0; i < amountEmbeddings; i++) {
      const embedding = new Float32Array(EMBEDDING_DIM) as Embedding;
      embedding[i] = 1 / Math.sqrt(2);
      embedding[i + 1] = 1 / Math.sqrt(2);
      embeddings.push(embedding);
      await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
      const test = await blockFile.read(embeddingAddress + i * embeddingLength, EMBEDDING_DIM * 4);
      console.log(bytesToEmbedding(test));
      nodesData.push({ embeddingPointer: embeddingAddress + i * embeddingLength, dataPointer: 0 });
      nodes.push(await layer.addNode(nodesData[i], nodes.slice(i - 3, i)));
    }
    expect(embeddingLength).toEqual(embeddingToBytes(embeddings[0]).length);

    // console.log(nodes);
    // console.log(await layer.getNeighbors(nodes[amountEmbeddings - 1]));
    const closestLast = await layer.selectNeighbors(nodes[amountEmbeddings - 1], 1);
    // second to last neighbor should be the closest
    expect([nodes[amountEmbeddings - 2]]).toEqual(closestLast);

    const neighborsSecond = await layer.selectNeighbors(nodes[1], 2);
    // first and third neighbors should be the closest
    expect([nodes[0], nodes[2]]).toEqual(neighborsSecond);
  });
  test('save and load test', async () => {
    const mockFile = new MockFile();
    await mockFile.open();
    const blockFile = await PageTableFile.open(mockFile);
    const layer = Layer.create(blockFile, 0, 3);
    const embeddings = new Array<Embedding>();
    const nodesData = new Array<NodeData>();
    const nodes = new Array<Node>();
    const amountEmbeddings = 6;
    const embeddingAddress = await blockFile.alloc(4096);
    const embeddingLength = EMBEDDING_DIM * 4;
    for (let i = 0; i < amountEmbeddings; i++) {
      const embedding = new Float32Array(EMBEDDING_DIM) as Embedding;
      embedding[i] = 1 / Math.sqrt(2);
      embedding[i + 1] = 1 / Math.sqrt(2);
      embeddings.push(embedding);
      await blockFile.write(embeddingAddress + i * embeddingLength, embeddingToBytes(embeddings[i]));
      nodesData.push({ embeddingPointer: embeddingAddress + i * embeddingLength, dataPointer: 0 });
      nodes.push(await layer.addNode(nodesData[i], nodes.slice(i - 3, i)));
    }
    expect(embeddingLength).toEqual(embeddingToBytes(embeddings[0]).length);
    const firstNeighbors = await layer.getNeighbors(nodes[0]);

    await layer.save();

    const loadedLayer = await Layer.load(blockFile, 0);
    expect(await loadedLayer.getNeighbors(nodes[0])).toEqual(firstNeighbors);
  });
});
