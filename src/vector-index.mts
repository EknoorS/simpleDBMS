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
  public async getNeighbors(node: Node): Promise<Set<Node>> {
    const info = await this.getNodeInfo(node);
    return info[1];
  }

  public async selectKClosest(
    queryVector: Embedding,
    candidates: Set<Node>,
    k: number,
  ): Promise<{ node: Node; sim: number }[]> {
    const neighborArray = Array.from(candidates);

    const scoredNeighbors = await Promise.all(
      neighborArray.map(async (node) => {
        const embedding = await this.getEmbedding((await this.getNodeInfo(node))[0].embeddingPointer);
        const sim = Layer.calculateCosineSimilarity(queryVector, embedding);
        return { node, sim };
      }),
    );

    scoredNeighbors.sort((a, b) => b.sim - a.sim);

    const topK = scoredNeighbors.slice(0, k);
    return topK;
  }

  /**
   * Selects the amount closest Nodes to embedding from the candidates list
   * TODO: change this to algorithm 4 with heuristic later
   *
   * @param embedding The embedding to select the neighbors for
   * @param candidates Set of candidate neighbor nodes
   * @param amount The amount of neighbors to select
   * @returns A Set of selected neighbors
   */
  public async selectNeighbors(embedding: Embedding, candidates: Set<Node>, amount: number): Promise<Set<Node>> {
    const closests = await this.selectKClosest(embedding, candidates, amount);
    const res = new Set<Node>();
    for (const elem of closests) {
      res.add(elem.node);
    }
    return res;
  }

  /**
   * Selects the amount closest neighbors to the node, if the node doesn't have amount neighbors it returns all the neighbors
   *
   * @param node Node to select neighbors for
   * @param amount Amount of neighbors to select
   */
  private async selectNeighborsNode(node: Node, amount: number): Promise<Set<Node>> {
    const [nodeData, neighbors] = await this.getNodeInfo(node);
    if (neighbors.size <= amount) {
      return neighbors;
    }
    const nodeEmbedding = await this.getEmbedding(nodeData.embeddingPointer);
    return this.selectNeighbors(nodeEmbedding, neighbors, amount);
  }

  /**
   * Adds node to the graph with given neighbors, checks all the neighbors and adds a connection back to this node,
   * if neighbor already has maxEdges neighbors then the furthest one gets deleted and this one gets added anyways.
   *
   * @param nodeData The data to save in the node
   * @param neighbors The neighbors of the node, must be max maxEdges in size
   */
  public async addNode(nodeData: NodeData, neighbors: Set<Node>): Promise<Node> {
    if (neighbors.size > this.maxEdges) {
      throw new Error(`Neighbors can be max ${this.maxEdges} in length`);
    }
    const nodeAsBytes = Buffer.alloc(this.nodeSize);
    nodeAsBytes.writeDoubleLE(nodeData.embeddingPointer, Layer.embeddingPointerOffset);
    nodeAsBytes.writeDoubleLE(nodeData.dataPointer, Layer.dataPointerOffset);
    let i = 0;
    for (const neighbor of neighbors) {
      nodeAsBytes.writeDoubleLE(neighbor, Layer.nodeDataSize + i * Layer.edgeSize);
      i++;
    }
    const [node, _] = await this.bucketList.insert(nodeAsBytes);

    for (const neighbor of neighbors) {
      const neighborsToKeep = await this.selectNeighborsNode(neighbor, this.maxEdges - 1);
      const newEdges = Buffer.alloc(neighborsToKeep.size * 8 + 8);
      let j = 0;
      for (const neighbor of neighborsToKeep) {
        newEdges.writeDoubleLE(neighbor, j * 8);
        j++;
      }
      newEdges.writeDoubleLE(node, neighborsToKeep.size * 8);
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

  public async getNodeInfo(node: Node): Promise<[nodeData: NodeData, neighbors: Set<Node>]> {
    const nodeBytes = await this.file.read(node, this.nodeSize);
    const embeddingPointer = nodeBytes.readDoubleLE(Layer.embeddingPointerOffset);
    const dataPointer = nodeBytes.readDoubleLE(Layer.dataPointerOffset);
    const nodeData = { embeddingPointer: embeddingPointer, dataPointer: dataPointer } as NodeData;
    const neighbors = new Set<Node>();
    for (let i = 0; i < this.maxEdges; i++) {
      const neighbor = nodeBytes.readDoubleLE(Layer.nodeDataSize + i * Layer.edgeSize);
      if (neighbor !== 0) {
        neighbors.add(neighbor);
      }
    }
    return [nodeData, neighbors];
  }

  /**
   * @param queryVector vector to find the approx. nearest neighbor nodes of in this layer
   * @param enterPoint node to start searching in the layer
   * @param k amount of nodes to return
   * @param layer the layer to search in
   * @returns approx. of k nearest nodes to queryVector in layer
   */
  public async searchLayer(queryVector: Embedding, enterPoint: Set<Node>, k: number): Promise<Set<Node>> {
    // Maybe better to make some of these arrays
    const visitedElements: Set<Node> = new Set(enterPoint);
    const candidates: Set<Node> = new Set(enterPoint);
    const currentNearest: Set<Node> = new Set(enterPoint);
    let nearestElementC; //Nearest element in candidates
    let furthestElementN; //Furthest element in currentNearest
    let cosine = 0;
    let cosineStoreC = -2;
    let cosineStoreN = 2;
    while (candidates.size !== 0) {
      //Nearest element in candidates
      for (const c of candidates) {
        cosine = Layer.calculateCosineSimilarity(
          queryVector,
          await this.getEmbedding((await this.getNodeInfo(c))[0].embeddingPointer),
        );
        if (cosine > cosineStoreC) {
          cosineStoreC = cosine;
          nearestElementC = c;
        }
      }
      //Furthest element in currentNearest
      for (const n of currentNearest) {
        cosine = Layer.calculateCosineSimilarity(
          queryVector,
          await this.getEmbedding((await this.getNodeInfo(n))[0].embeddingPointer),
        );
        if (cosine < cosineStoreN) {
          cosineStoreN = cosine;
        }
      }
      if (cosineStoreC > cosineStoreN) {
        break;
      }
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion
      for (const e of await this.getNeighbors(nearestElementC!)) {
        if (!visitedElements.has(e)) {
          visitedElements.add(e);
          //Furthest element in currentNearest
          for (const n of currentNearest) {
            cosine = Layer.calculateCosineSimilarity(
              queryVector,
              await this.getEmbedding((await this.getNodeInfo(n))[0].embeddingPointer),
            );
            if (cosine < cosineStoreN) {
              cosineStoreN = cosine;
              furthestElementN = n;
            }
          }
          cosine = Layer.calculateCosineSimilarity(
            queryVector,
            await this.getEmbedding((await this.getNodeInfo(e))[0].embeddingPointer),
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
  public static calculateCosineSimilarity(embedding1: Embedding, embedding2: Embedding): number {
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

  private static maxLayerOffset = 0;
  private static entryPointOffset = 8;
  private static layersOffset = 16;
  private maxLayer: number;
  private address: number;
  private file: BlockFile;
  private entryPoint: Node;
  private layers: Layer[];

  public static lengthInBytes = this.layersOffset + this.maxAmountLayers * Layer.lengthInBytes;

  private constructor(file: BlockFile, address: VirtualAddress, maxLayer: number, layers: Layer[], entryPoint: Node) {
    this.file = file;
    this.address = address;
    this.maxLayer = maxLayer;
    this.layers = layers;
    this.entryPoint = entryPoint;
  }

  async insert(embeddingPointer: VirtualAddress, documentPointer: VirtualAddress): Promise<void> {
    if (this.maxLayer === -1) {
      // no entryPoint yet, make this node the entrypoint and set layer to 0
      const nodeData = { embeddingPointer: embeddingPointer, dataPointer: documentPointer } as NodeData;
      this.entryPoint = await this.layers[0].addNode(nodeData, new Set<Node>());
      this.maxLayer = 0;
      return;
    }
    let entryPoints = new Set([this.entryPoint]);
    const embedding = await this.layers[0].getEmbedding(embeddingPointer);
    const level = Math.floor(-Math.log(Math.random()) * HNSWIndex.mL);
    for (let lc = this.maxLayer; lc > level; lc--) {
      entryPoints = await this.layers[lc].searchLayer(embedding, entryPoints, 1);
    }

    const neighborsPerLayer = new Array<Set<Node>>(level);
    // Search has to be top down
    for (let lc = Math.min(level, this.maxLayer); lc >= 0; lc--) {
      entryPoints = await this.layers[lc].searchLayer(embedding, entryPoints, HNSWIndex.efConstruction);
      let neighbors;
      if (lc === 0) {
        neighbors = await this.layers[lc].selectNeighbors(embedding, entryPoints, HNSWIndex.M0);
      } else {
        neighbors = await this.layers[lc].selectNeighbors(embedding, entryPoints, HNSWIndex.M);
      }
      neighborsPerLayer[lc] = neighbors;
    }
    // Insertion is bottom up
    let dataPointer = documentPointer;
    for (let lc = 0; lc <= Math.min(level, this.maxLayer); lc++) {
      const nodeData = { embeddingPointer: embeddingPointer, dataPointer: dataPointer } as NodeData;
      dataPointer = await this.layers[lc].addNode(nodeData, neighborsPerLayer[lc]);
    }
    if (level > this.maxLayer && this.maxLayer < HNSWIndex.maxAmountLayers) {
      // Set as new entry point
      this.maxLayer++;
      const nodeData = { embeddingPointer: embeddingPointer, dataPointer: dataPointer } as NodeData;
      this.entryPoint = await this.layers[this.maxLayer].addNode(nodeData, new Set<Node>());
    }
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
    let currentNearest = new Set<Node>();
    let entryPoints = new Set([this.entryPoint]);
    let L = this.maxLayer;
    let cosine = 0;
    let cosineStoreN = -2;
    for (; L > 0; L--) {
      currentNearest = await this.layers[L].searchLayer(queryVector, entryPoints, 1);
      for (const n of currentNearest) {
        cosine = Layer.calculateCosineSimilarity(
          queryVector,
          await this.layers[L].getEmbedding((await this.layers[L].getNodeInfo(n))[0].embeddingPointer),
        );
        if (cosine > cosineStoreN) {
          cosineStoreN = cosine;
          entryPoints = new Set([n]);
        }
      }
    }
    currentNearest = await this.layers[0].searchLayer(queryVector, entryPoints, n);

    const topK = await this.layers[0].selectKClosest(queryVector, currentNearest, k);

    const documents: VirtualAddress[] = await Promise.all(
      topK.map(async ({ node }) => {
        const info = await this.layers[0].getNodeInfo(node);
        return info[0].dataPointer;
      }),
    );

    const distances: number[] = topK.map(({ sim }) => 1 - sim);

    return [documents, distances];
  }

  ////

  async save(): Promise<void> {
    const zeroBlockBuffer = Buffer.alloc(HNSWIndex.lengthInBytes);
    zeroBlockBuffer.writeDoubleLE(this.maxLayer, HNSWIndex.maxLayerOffset);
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
   */
  public static create(file: BlockFile, address: VirtualAddress): VectorIndex {
    const layers = new Array<Layer>(this.maxAmountLayers);
    layers[0] = Layer.create(file, address + this.layersOffset, this.M0);
    for (let i = 1; i < this.maxAmountLayers; i++) {
      layers[i] = Layer.create(file, address + this.layersOffset + i * Layer.lengthInBytes, this.M);
    }
    const index = new HNSWIndex(file, address, -1, layers, 0);
    return index;
  }

  /**
   * Loads the search index from the file
   *
   * @param file File where the index is stored
   * @param address Address of the index zero block
   */
  public static async load(file: BlockFile, address: VirtualAddress): Promise<VectorIndex> {
    const zeroBlock = await file.read(address, this.lengthInBytes);
    const maxLayer = zeroBlock.readDoubleLE(this.maxLayerOffset);
    const entryPoint = zeroBlock.readDoubleLE(this.entryPointOffset);

    const layers = new Array<Layer>(this.maxAmountLayers);

    for (let i = 0; i < this.maxAmountLayers; i++) {
      layers[i] = await Layer.load(file, undefined, zeroBlock, this.layersOffset + i * Layer.lengthInBytes);
    }

    return new HNSWIndex(file, address, maxLayer, layers, entryPoint);
  }
}
