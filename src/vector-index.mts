// @author: Rik Robben
// @date: 2025-2-25

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
import { bytesToEmbedding, EMBEDDING_DIM, type Embedding } from './ollama-api.mjs';

/**
 * Interface for vector search index
 */
export interface VectorIndex {
  /**
   * Inserts the pointer to the embedding to the search index
   *
   * @param embedding Pointer to the embedding to insert
   * @param document Pointer to the document data
   */
  insert(embedding: VirtualAddress, document: VirtualAddress): Promise<void>;

  /**
   * Returns (approximately) the k nearest neighbors to the embedding using cosine distance
   *
   * @param embedding The embedding to search on
   * @param k The amount of nearest neighbors to return
   * @returns Array of k virtualaddresses of the (approximate) nearest documents, and the cosine distance to these document embeddings
   */
  getNearestNeighbors(embedding: Embedding, k: number): Promise<[documents: VirtualAddress[], distance: number[]]>;

  /**
   * Saves the index (the add function also modifies the file)
   */
  save(): Promise<void>;
}

// node type is just a pointer to where the node is stored, as [NodeData, Edge0, Edge1, ...]
export type Node = VirtualAddress;

// dataPointer is either pointer to lower layer, or pointer to document data
export type NodeData = { embeddingPointer: VirtualAddress; dataPointer: VirtualAddress };

/**
 * Graph of fixed node size and max amount of edges per node, nodes and edges are virtual addresses
 */
export class Layer {
  private static nodeDataSize = 16;
  private static edgeSize = 8;
  private static embeddingPointerOffset = 0;
  private static dataPointerOffset = 0;
  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;
  private nodeSize: number;

  public static create(file: BlockFile, address: VirtualAddress | undefined, maxEdges: number): Layer {
    const elementSizeinBytes = Layer.nodeDataSize + Layer.edgeSize * maxEdges;
    const bucketList = LinkedBucketList.create(file, address, elementSizeinBytes);
    return new Layer(file, bucketList, maxEdges);
  }

  public static async load(
    file: BlockFile,
    address: VirtualAddress | undefined,
    buf?: ByteString,
    startInBuffer = 0,
  ): Promise<Layer> {
    const bucketList = await LinkedBucketList.fromBytes(file, address, buf, startInBuffer);
    // A bit ugly but don't want to write extra metadata for Layer
    const maxEdges = Math.round((bucketList.getElementSize() - Layer.nodeDataSize) / Layer.edgeSize);
    return new Layer(file, bucketList, maxEdges);
  }

  public save(): Promise<void> {
    return this.bucketList.save();
  }

  public clear(): Promise<void> {
    return this.bucketList.clear();
  }

  /**
   * @param node The node to get the neighbors for
   * @returns The neighbors of the node (max maxEdges in size)
   */
  public async getNeighbors(node: Node): Promise<Node[]> {
    const info = await this.getNodeInfo(node);
    return info[1];
  }

  /**
   * Selects the amount closest neighbors to the node, if the node doesn't have amount neighbors it returns all the neighbors
   *
   * @param node Node to select neighbors for
   * @param amount Amount of neighbors to select
   */
  public async selectNeighbors(node: Node, amount: number): Promise<Node[]> {
    const [nodeData, neighbors] = await this.getNodeInfo(node);
    if (neighbors.length <= amount) {
      return neighbors;
    }
    const nodeEmbedding = await this.getEmbedding(nodeData.embeddingPointer);
    const neighborsDistance = new Array<number>(neighbors.length);
    for (let i = 0; i < neighbors.length; i++) {
      const neighborEmbedding = await this.getEmbedding(await this.getEmbeddingPointer(neighbors[i]));
      neighborsDistance[i] = Layer.calculateCosineSimilarity(nodeEmbedding, neighborEmbedding);
    }
    const closestIndices = Layer.kLargestIndices(neighborsDistance, amount);
    const res = Array.from({ length: amount }, (_, i) => neighbors[closestIndices[i]]);
    return res;
  }

  /**
   * Adds node to the graph with given neighbors, checks all the neighbors and adds a connection back to this node,
   * if neighbor already has maxEdges neighbors then the furthest one gets deleted and this one gets added anyways.
   *
   * @param nodeData The data to save in the node
   * @param neighbors The neighbors of the node, must be max maxEdges in size
   */
  public async addNode(nodeData: NodeData, neighbors: Node[]): Promise<Node> {
    if (neighbors.length > this.maxEdges) {
      throw new Error(`Neighbors can be max ${this.maxEdges} in length`);
    }
    const nodeAsBytes = Buffer.alloc(this.nodeSize);
    nodeAsBytes.writeDoubleLE(nodeData.embeddingPointer, Layer.embeddingPointerOffset);
    nodeAsBytes.writeDoubleLE(nodeData.dataPointer, Layer.dataPointerOffset);
    for (let i = 0; i < neighbors.length; i++) {
      nodeAsBytes.writeDoubleLE(neighbors[i], Layer.nodeDataSize + i * Layer.edgeSize);
    }
    const [node, _] = await this.bucketList.insert(nodeAsBytes);

    for (let i = 0; i < neighbors.length; i++) {
      const neighborsToKeep = await this.selectNeighbors(neighbors[i], this.maxEdges - 1);
      const newEdges = Buffer.alloc(neighborsToKeep.length * 8 + 8);
      for (let j = 0; j < neighborsToKeep.length; j++) {
        newEdges.writeDoubleLE(neighborsToKeep[j], j * 8);
      }
      newEdges.writeDoubleLE(node, neighborsToKeep.length * 8);
      await this.file.write(neighbors[i] + Layer.nodeDataSize, newEdges); // overwrite old edges with closest neighbors and this one
    }
    return node;
  }

  private constructor(file: BlockFile, bucketList: LinkedBucketList, maxEdges: number) {
    this.file = file;
    this.bucketList = bucketList;
    this.maxEdges = maxEdges;
    this.nodeSize = Layer.nodeDataSize + Layer.edgeSize * maxEdges;
  }

  private async getEmbedding(embeddingPointer: VirtualAddress): Promise<Embedding> {
    const embeddingBytes = await this.file.read(embeddingPointer, EMBEDDING_DIM * 4);
    return bytesToEmbedding(embeddingBytes);
  }

  private async getNodeInfo(node: Node): Promise<[nodeData: NodeData, neighbors: Node[]]> {
    const nodeBytes = await this.file.read(node, this.nodeSize);
    const embeddingPointer = nodeBytes.readDoubleLE(Layer.embeddingPointerOffset);
    const dataPointer = nodeBytes.readDoubleLE(Layer.dataPointerOffset);
    const nodeData = { embeddingPointer: embeddingPointer, dataPointer: dataPointer } as NodeData;
    const neighbors = new Array<Node>();
    for (let i = 0; i < this.maxEdges; i++) {
      const neighbor = nodeBytes.readDoubleLE(Layer.nodeDataSize + i * Layer.edgeSize);
      if (neighbor !== 0) {
        neighbors.push(neighbor);
      }
    }
    return [nodeData, neighbors];
  }

  private async getEmbeddingPointer(node: Node): Promise<VirtualAddress> {
    const embeddingPointerBytes = await this.file.read(node + Layer.embeddingPointerOffset, 8);
    const embeddingPointer = embeddingPointerBytes.readDoubleLE(0);
    return embeddingPointer;
  }

  private static kLargestIndices(arr: number[], k: number): number[] {
    return arr
      .map((value, index) => ({ value, index })) // Pair values with indices
      .sort((a, b) => b.value - a.value) // Sort by value descending
      .slice(0, k) // Take the top k elements
      .map(({ index }) => index); // Extract indices
  }

  /**
   * @param embedding1 First embedding
   * @param embedding2 Second embedding
   * @returns Cosine similarity
   */
  private static calculateCosineSimilarity(embedding1: Embedding, embedding2: Embedding): number {
    return embedding1.reduce((sum, val, i) => sum + val * embedding2[i], 0);
  }
}

export class HNSWIndex implements VectorIndex {
  private constructor(file: BlockFile, address: VirtualAddress) {
    throw new Error('Method not implemented.');
  }

  async insert(embedding: VirtualAddress, document: VirtualAddress): Promise<void> {
    throw new Error('Method not implemented.');
  }
  async getNearestNeighbors(
    embedding: Embedding,
    k: number,
  ): Promise<[documents: VirtualAddress[], distance: number[]]> {
    throw new Error('Method not implemented.');
  }
  async save(): Promise<void> {
    throw new Error('Method not implemented.');
  }

  /**
   * Creates the search index (only do this once per index)
   *
   * @param file File to store the index in
   * @param address Address to store the zero block of the index in
   * @param approxAmount Approximate amount of embeddings that will be in the index (needed for HNSW layer amount)
   */
  public static create(
    file: BlockFile,
    address: VirtualAddress | undefined,
    approxAmount: number,
  ): Promise<VectorIndex> {
    throw new Error('Method not implemented.');
  }

  /**
   * Loads the search index from the file
   *
   * @param file File where the index is stored
   * @param address Address of the index zero block
   */
  public static load(file: BlockFile, address: VirtualAddress): Promise<VectorIndex> {
    throw new Error('Method not implemented.');
  }

  private async readEmbedding(address: VirtualAddress): Promise<Embedding> {
    throw new Error('Method not implemented.');
  }
}
