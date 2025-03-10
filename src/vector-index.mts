// @author: Rik Robben, Ilias Deschuyter
// @date: 2025-3-4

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
   * @param n The amount of intermediate vectors to find (algorithm parameter) (>=k)
   * @returns Array of k virtualaddresses of the (approximate) nearest documents, and the cosine distance to these document embeddings
   */
  getNearestNeighbors(
    embedding: Embedding,
    k: number,
    n: number,
  ): Promise<[documents: VirtualAddress[], distance: number[]]>;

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
  public static lengthInBytes = LinkedBucketList.lengthInBytes;

  private static nodeDataSize = 16;
  private static edgeSize = 8;
  private static embeddingPointerOffset = 0;
  private static dataPointerOffset = 8;
  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;
  private nodeSize: number;

  public static create(file: BlockFile, address: VirtualAddress | undefined, maxEdges: number): Layer {
    const elementSizeinBytes = Layer.nodeDataSize + Layer.edgeSize * maxEdges;
    const bucketList = LinkedBucketList.create(file, address, elementSizeinBytes, 32); // TODO how many?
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

  public toBytes(): ByteString {
    return this.bucketList.toBytes();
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

    for (const neighbor of neighbors) {
      const neighborsToKeep = await this.selectNeighbors(neighbor, this.maxEdges - 1);
      const newEdges = Buffer.alloc(neighborsToKeep.length * 8 + 8);
      for (let j = 0; j < neighborsToKeep.length; j++) {
        newEdges.writeDoubleLE(neighborsToKeep[j], j * 8);
      }
      newEdges.writeDoubleLE(node, neighborsToKeep.length * 8);
      await this.file.write(neighbor + Layer.nodeDataSize, newEdges); // overwrite old edges with closest neighbors and this one
    }
    return node;
  }

  private constructor(file: BlockFile, bucketList: LinkedBucketList, maxEdges: number) {
    this.file = file;
    this.bucketList = bucketList;
    this.maxEdges = maxEdges;
    this.nodeSize = Layer.nodeDataSize + Layer.edgeSize * maxEdges;
  }

  public async getEmbedding(embeddingPointer: VirtualAddress): Promise<Embedding> {
    const embeddingBytes = await this.file.read(embeddingPointer, EMBEDDING_DIM * 4);
    return bytesToEmbedding(embeddingBytes);
  }

  public async getNodeInfo(node: Node): Promise<[nodeData: NodeData, neighbors: Node[]]> {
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
  // Parameter choices, as suggested in paper https://arxiv.org/pdf/1603.09320

  // Amount of neighbors in the layers (which aren't layer zero), should be between 5 and 48, with higher for higher dimensional data and better recall
  private static M = 10;
  // Amount of neighbors in zero layer
  private static M0 = 2 * this.M;
  // Determines chance of being inserted into certain layer: l = ⌊-ln(unif(0..1))∙mL⌋, thus P(l>=K) = exp(-K/mL)
  private static mL = 1 / Math.log(this.M);
  // Amount of Nearest Neighbors returned for graph construction, then M of these are used for the neighbors of the node
  private static efConstruction = 100;

  // Max about 10^12 elements
  private static maxAmountLayers = 12;

  private static amountElementsOffset = 0;
  private static entryPointOffset = 8;
  private static amountLayersOffset = 16;
  private static layersOffset = 24;
  private amountElements: number;
  private address: number;
  private file: BlockFile;
  private entryPoint: Node;
  private amountLayers: number;
  private layers: Layer[];

  public static lengthInBytes = this.layersOffset + this.maxAmountLayers * Layer.lengthInBytes;

  private constructor(
    file: BlockFile,
    address: VirtualAddress,
    amountElements: number,
    layers: Layer[],
    entryPoint: Node,
  ) {
    this.file = file;
    this.address = address;
    this.amountElements = amountElements;
    this.layers = layers;
    this.entryPoint = entryPoint;
    this.amountLayers = layers.length;
  }

  // eslint-disable-next-line @typescript-eslint/require-await
  async insert(_embedding: VirtualAddress, _document: VirtualAddress): Promise<void> {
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
        cosine = this.calculateCosineSimilarity(
          queryVector,
          await this.layers[L].getEmbedding((await this.layers[L].getNodeInfo(n))[0].embeddingPointer),
        );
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
        const embedding = await this.layers[L].getEmbedding(
          (await this.layers[0].getNodeInfo(node))[0].embeddingPointer,
        );
        const sim = this.calculateCosineSimilarity(queryVector, embedding);
        return { node, sim };
      }),
    );

    scoredNeighbors.sort((a, b) => b.sim - a.sim);

    const topK = scoredNeighbors.slice(0, k);

    const documents: VirtualAddress[] = await Promise.all(
      topK.map(async ({ node }) => {
        const info = await this.layers[0].getNodeInfo(node);
        return info[0].dataPointer;
      }),
    );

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
        cosine = this.calculateCosineSimilarity(
          queryVector,
          await layer.getEmbedding((await layer.getNodeInfo(c))[0].embeddingPointer),
        );
        if (cosine > cosineStoreC) {
          cosineStoreC = cosine;
          nearestElementC = c;
        }
      }
      //Furthest element in currentNearest
      for (const n of currentNearest) {
        cosine = this.calculateCosineSimilarity(
          queryVector,
          await layer.getEmbedding((await layer.getNodeInfo(n))[0].embeddingPointer),
        );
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
            cosine = this.calculateCosineSimilarity(
              queryVector,
              await layer.getEmbedding((await layer.getNodeInfo(n))[0].embeddingPointer),
            );
            if (cosine < cosineStoreN) {
              cosineStoreN = cosine;
              furthestElementN = n;
            }
          }
          cosine = this.calculateCosineSimilarity(
            queryVector,
            await layer.getEmbedding((await layer.getNodeInfo(e))[0].embeddingPointer),
          );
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

  ////

  async save(): Promise<void> {
    const zeroBlockBuffer = Buffer.alloc(HNSWIndex.layersOffset + this.layers.length * Layer.lengthInBytes);
    zeroBlockBuffer.writeDoubleLE(this.amountElements, HNSWIndex.amountElementsOffset);
    zeroBlockBuffer.writeDoubleLE(this.entryPoint, HNSWIndex.entryPointOffset);
    for (let i = 0; i < this.layers.length; i++) {
      this.layers[i].toBytes().copy(zeroBlockBuffer, HNSWIndex.layersOffset + i * Layer.lengthInBytes);
    }
    await this.file.write(this.address, zeroBlockBuffer);
  }

  /**
   * Creates the search index (only do this once per index)
   *
   * @param file File to store the index in
   * @param address Address to store the zero block of the index in
   * @param approxAmount Approximate amount of embeddings that will be in the index (needed for HNSW layer amount), please tend to overestimate, shouldn't be very accurate, only to about factor 10^3.
   */
  public static create(file: BlockFile, address: VirtualAddress, approxAmount: number): VectorIndex {
    // we want approx 1 element in the top layer
    const amountLayers = Math.round(this.mL * Math.log(approxAmount));
    const layers = new Array<Layer>(amountLayers);
    layers[0] = Layer.create(file, address + this.layersOffset, this.M0);
    for (let i = 1; i < amountLayers; i++) {
      layers[i] = Layer.create(file, address + this.layersOffset + i * Layer.lengthInBytes, this.M);
    }
    const index = new HNSWIndex(file, address, 0, layers, 0);
    return index;
  }

  /**
   * Loads the search index from the file
   *
   * @param file File where the index is stored
   * @param address Address of the index zero block
   */
  public static load(file: BlockFile, address: VirtualAddress): Promise<VectorIndex> {}
}
