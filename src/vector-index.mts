// @author: Rik Robben, Ilias Deschuyter
// @date: 2025-2-25

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import type { LinkedBucketList } from './linked-bucket-list.mjs';
import type { Embedding } from './ollama-api.mjs';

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
   * Returns (approximately) the k nearest neigbors to the embedding using cosine distance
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

export type Node = VirtualAddress;

/**
 * Graph of fixed node size and max amount of edges per node, nodes and edges are virtual addresses
 */
class Graph {
  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;

  private constructor(file: BlockFile, address: VirtualAddress | undefined, maxEdges: number) {
    this.file = file;
    this.maxEdges = maxEdges;
  }

  public static async create(file: BlockFile, address: VirtualAddress | undefined, maxEdges: number): Promise<Graph> {
    throw new Error('Method not implemented.');
  }

  public static async load(
    file: BlockFile,
    address: VirtualAddress | undefined,
    buf?: ByteString,
    startInBuffer = 0,
  ): Promise<Graph> {
    throw new Error('Method not implemented.');
  }

  public async save(): Promise<void> {
    throw new Error('Method not implemented.');
  }

  public async clear(): Promise<void> {
    throw new Error('Method not implemented.');
  }

  public async getNeighbors(node: Node): Promise<Node[]> {
    throw new Error('Method not implemented.');
  }

  public async addNode(nodeData: Node | VirtualAddress, neigbors: Node[]): Promise<void> {
    throw new Error('Method not implemented.');
  }
}

export class HNSWIndex implements VectorIndex {
  private constructor(file: BlockFile, address: VirtualAddress) {
    throw new Error('Method not implemented.');
  }

  async insert(embedding: VirtualAddress, document: VirtualAddress): Promise<void> {
    throw new Error('Method not implemented.');
  }

  ////

  /**
   * @param queryVector vector to find the approx. nearest neighbor vectors of
   * @param k amount of vectors to return
   * @returns approx. of k nearest nodes to queryVector in HNSWIndex and their corresponding cosine distances to queryVector
   */
  async getNearestNeighbors(
    queryVector: Embedding,
    k: number,
  ): Promise<[documents: VirtualAddress[], distance: number[]]> {
    throw new Error('Method not implemented.');
  }

  /**
   * @param queryVector vector to find the approx. nearest neighbor nodes of in this layer
   * @param enterPoint node to start searching in the layer
   * @param k amount of nodes to return
   * @param layer the graph to search in
   * @returns approx. of k nearest nodes to queryVector in layer
   */
  async searchLayer(queryVector: Embedding, enterPoint: Node, k: number, layer: Graph): Promise<Node[]> {
    return [0];
  }

  ////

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
