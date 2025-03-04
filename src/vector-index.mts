// @author: Rik Robben, Ilias Deschuyter
// @date: 2025-2-25

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import type { LinkedBucketList } from './linked-bucket-list.mjs';
import { EMBEDDING_DIM, type Embedding } from './ollama-api.mjs';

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
class Layer {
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
  private layers: Layer[];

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
   * @param n amount of intermediate vectors to find (algorithm parameter) (>=k)
   * @returns approx. of k nearest nodes to queryVector in HNSWIndex and their corresponding cosine distances to queryVector
   */
  async getNearestNeighbors(
    queryVector: Embedding,
    k: number,
    n: number,
  ): Promise<[documents: VirtualAddress[], distance: number[]]> {
    let currentNearest: Set<Node> = new Set();
    let entryPoint: Node = 0; //TO DO: GET ENTRY POINT
    let L: number = this.layers.length - 1;
    let cosine = 0;
    let cosineStoreN = -2;
    for (; L > 0; L--) {
      currentNearest = await this.searchLayer(queryVector, entryPoint, 1, this.layers[L]);
      for (const n of currentNearest) {
        cosine = this.calculateCosineSimilarity(queryVector, await this.readEmbedding(n));
        if (cosine > cosineStoreN) {
          cosineStoreN = cosine;
          entryPoint = n;
        }
      }
    }
    currentNearest = await this.searchLayer(queryVector, entryPoint, n, this.layers[0]);

    const neighborArray = Array.from(currentNearest);

    const scoredNeighbors = await Promise.all(
      neighborArray.map(async (node) => {
        const embedding = await this.readEmbedding(node);
        const sim = this.calculateCosineSimilarity(queryVector, embedding);
        return { node, sim };
      }),
    );

    scoredNeighbors.sort((a, b) => b.sim - a.sim);

    const topK = scoredNeighbors.slice(0, k);

    const documents: VirtualAddress[] = topK.map(({ node }) => layers[0].getNodeInfo(node)[0]);
    const distances: number[] = topK.map(({ sim }) => 1 - sim);

    return [documents, distances];
  }

  /**
   * @param queryVector vector to find the approx. nearest neighbor nodes of in this layer
   * @param enterPoint node to start searching in the layer
   * @param k amount of nodes to return
   * @param layer the layer to search in
   * @returns approx. of k nearest nodes to queryVector in layer
   */
  async searchLayer(queryVector: Embedding, enterPoint: Node, k: number, layer: Layer): Promise<Set<Node>> {
    const visitedElements: Set<Node> = new Set([enterPoint]);
    const candidates: Set<Node> = new Set([enterPoint]);
    const currentNearest: Set<Node> = new Set([enterPoint]);
    let nearestElementC; //Nearest element in candidates
    let furthestElementN; //Furthest element in currentNearest
    let cosine = 0;
    let cosineStoreC = -2;
    let cosineStoreN = 2;
    while (candidates.size !== 0) {
      //Nearest element in candidates
      for (const c of candidates) {
        cosine = this.calculateCosineSimilarity(queryVector, await this.readEmbedding(c));
        if (cosine > cosineStoreC) {
          cosineStoreC = cosine;
          nearestElementC = c;
        }
      }
      //Furthest element in currentNearest
      for (const n of currentNearest) {
        cosine = this.calculateCosineSimilarity(queryVector, await this.readEmbedding(n));
        if (cosine < cosineStoreN) {
          cosineStoreN = cosine;
        }
      }
      if (cosineStoreC > cosineStoreN) {
        break;
      }
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      for (const e of await layer.getNeighbors(nearestElementC!)) {
        if (!visitedElements.has(e)) {
          visitedElements.add(e);
          //Furthest element in currentNearest
          for (const n of currentNearest) {
            cosine = this.calculateCosineSimilarity(queryVector, await this.readEmbedding(n));
            if (cosine < cosineStoreN) {
              cosineStoreN = cosine;
              furthestElementN = n;
            }
          }
          cosine = this.calculateCosineSimilarity(queryVector, await this.readEmbedding(e));
          if (cosine < cosineStoreN || currentNearest.size < k) {
            candidates.add(e);
            currentNearest.add(e);
            if (currentNearest.size > k) {
              // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
              currentNearest.delete(furthestElementN!);
            }
          }
        }
      }
    }
    return currentNearest;
  }

  /**
   * @param embedding1 First embedding
   * @param embedding2 Second embedding
   * @returns Cosine similarity
   */
  public calculateCosineSimilarity(embedding1: Embedding, embedding2: Embedding): number {
    let cosine = 0;
    for (let i = 0; i < EMBEDDING_DIM; i++) {
      cosine += embedding1[i] * embedding2[i];
    }
    return cosine;
  }

  /**
   * Reads the embedding associated with a give node
   *
   * @param node node to read the embedding of
   * @returns embedding associated with node
   */
  private async readEmbedding(node: Node): Promise<Embedding> {
    throw new Error('Method not implemented.');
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
}
