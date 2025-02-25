// @author: Rik Robben
// @date: 2025-2-22

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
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

// node type is just a pointer to where the node is stored, as [NodeData, Edge0, Edge1, ...]
export type Node = VirtualAddress;

// dataPointer is either pointer to lower layer, or pointer to document data
type NodeData = { embeddingPointer: VirtualAddress; dataPointer: VirtualAddress };

/**
 * Double connected graph of fixed node size and max amount of edges per node, nodes and edges are virtual addresses
 */
class Layer {
  private static nodeDataSize = 16;
  private static edgeSize = 8;
  private static embeddingPointerOffset = 0;
  private static dataPointerOffset = 0;
  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;
  private nodeSize: number;

  private constructor(file: BlockFile, bucketList: LinkedBucketList, maxEdges: number) {
    this.file = file;
    this.bucketList = bucketList;
    this.maxEdges = maxEdges;
    this.nodeSize = Layer.nodeDataSize + Layer.edgeSize * maxEdges;
  }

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
    throw new Error('Method not implemented.');
  }

  public async save(): Promise<void> {
    throw new Error('Method not implemented.');
  }

  public async clear(): Promise<void> {
    throw new Error('Method not implemented.');
  }

  /**
   * @param node The node to get the neighbors for
   * @returns The neighbors of the node (max maxEdges in size)
   */
  public async getNeighbors(node: Node): Promise<Node[]> {
    const info = await this.getNodeInfo(node);
    return info[1];
  }

  private async getEmbedding(nodeData: NodeData): Promise<Embedding> {
    const embeddingPointer = nodeData.embeddingPointer;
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

  public async selectNeighbors(node: Node, amount: number): Promise<Node[]> {}

  /**
   * @param nodeData The data to save in the node
   * @param neighbors The neighbors of the node
   */
  public async addNode(nodeData: NodeData, neighbors: Node[]): Promise<Node> {
    const nodeAsBytes = Buffer.alloc(this.nodeSize);
    nodeAsBytes.writeDoubleLE(nodeData.embeddingPointer, Layer.embeddingPointerOffset);
    nodeAsBytes.writeDoubleLE(nodeData.dataPointer, Layer.dataPointerOffset);
    for (let i = 0; i < neighbors.length; i++) {
      nodeAsBytes.writeDoubleLE(neighbors[i], Layer.nodeDataSize + i * Layer.edgeSize);
    }
    const [node, _] = await this.bucketList.insert(nodeAsBytes);
    return node;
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
