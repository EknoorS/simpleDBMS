// @author: Rik Robben, Ilias Deschuyter
// @date: 2025-4-12

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
import { bytesToEmbedding, EMBEDDING_DIM, type Embedding } from './ollama-api.mjs';
import { Heap } from 'heap-js';

export type DistanceFunction = 'COSINE_SIMILARITY' | 'EUCLIDIAN_DISTANCE';

// node type is just a pointer to where the node is stored, as [NodeData, Edge0, Edge1, ...]
export type Node = VirtualAddress;

// dataPointer is either pointer to lower layer, or pointer to document data
export type NodeData = { embeddingPointer: VirtualAddress; dataBytes: ByteString };

/**
 * Graph of fixed node size and max amount of edges per node, nodes and edges are virtual addresses
 */
export class Layer {
  public static lengthInBytes = LinkedBucketList.lengthInBytes;

  private static edgeSize = 8;
  private static embeddingPointerOffset = 0;
  private static dataOffset = 8;
  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;
  private nodeSize: number;
  private dataSize: number;
  private totalDataSize: number;
  private calculateSimilarity: (e1: Embedding, e2: Embedding) => number;

  public static create(
    file: BlockFile,
    address: VirtualAddress | undefined,
    maxEdges: number,
    dataSize: number,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): Layer {
    const elementSizeinBytes = 8 + dataSize + Layer.edgeSize * maxEdges;
    const bucketList = LinkedBucketList.create(file, address, elementSizeinBytes, 32); // TODO how many?
    return new Layer(file, bucketList, maxEdges, dataSize, distanceFunction);
  }

  public static async load(
    file: BlockFile,
    address: VirtualAddress | undefined,
    dataSize: number,
    buf?: ByteString,
    startInBuffer = 0,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): Promise<Layer> {
    const bucketList = await LinkedBucketList.fromBytes(file, address, buf, startInBuffer);
    const maxEdges = Math.round((bucketList.getElementSize() - (8 + dataSize)) / Layer.edgeSize);
    return new Layer(file, bucketList, maxEdges, dataSize, distanceFunction);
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

  public async selectKClosest(
    queryVector: Embedding,
    candidates: Node[],
    k: number,
  ): Promise<{ node: Node; sim: number }[]> {
    const scoredNeighbors = await Promise.all(
      candidates.map(async (node) => {
        const embedding = await this.getEmbedding((await this.getNodeInfo(node))[0].embeddingPointer);
        const sim = this.calculateSimilarity(queryVector, embedding);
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
  public async selectNeighbors(embedding: Embedding, candidates: Node[], amount: number): Promise<Node[]> {
    const closests = await this.selectKClosest(embedding, candidates, amount);
    const res = new Array<Node>();
    for (const elem of closests) {
      res.push(elem.node);
    }
    return res;
  }

  /**
   * Selects the amount closest neighbors to the node, if the node doesn't have amount neighbors it returns all the neighbors
   *
   * @param node Node to select neighbors for
   * @param amount Amount of neighbors to select
   */
  private async selectNeighborsNode(node: Node, amount: number): Promise<Node[]> {
    const [nodeData, neighbors] = await this.getNodeInfo(node);
    if (neighbors.length <= amount) {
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
  public async addNode(nodeData: NodeData, neighbors: Node[]): Promise<Node> {
    if (neighbors.length > this.maxEdges) {
      throw new Error(`Neighbors can be max ${this.maxEdges} in length`);
    }
    const nodeAsBytes = Buffer.alloc(this.nodeSize);
    nodeAsBytes.writeDoubleLE(nodeData.embeddingPointer, Layer.embeddingPointerOffset);
    nodeData.dataBytes.copy(nodeAsBytes, Layer.dataOffset);
    for (let i = 0; i < neighbors.length; i++) {
      nodeAsBytes.writeDoubleLE(neighbors[i], this.totalDataSize + i * Layer.edgeSize);
    }
    const [node, _] = await this.bucketList.insert(nodeAsBytes);

    for (const neighbor of neighbors) {
      const neighborsToKeep = await this.selectNeighborsNode(neighbor, this.maxEdges - 1);
      const newEdges = Buffer.alloc((neighborsToKeep.length + 1) * 8);
      for (let i = 0; i < neighborsToKeep.length; i++) {
        newEdges.writeDoubleLE(neighborsToKeep[i], i * 8);
      }
      newEdges.writeDoubleLE(node, neighborsToKeep.length * 8);
      await this.file.write(neighbor + this.totalDataSize, newEdges); // overwrite old edges with closest neighbors and this one
    }
    return node;
  }

  private constructor(
    file: BlockFile,
    bucketList: LinkedBucketList,
    maxEdges: number,
    dataSize: number,
    distanceFunction: DistanceFunction,
  ) {
    this.file = file;
    this.bucketList = bucketList;
    this.maxEdges = maxEdges;
    this.dataSize = dataSize;
    this.totalDataSize = dataSize + 8;
    this.nodeSize = this.totalDataSize + Layer.edgeSize * maxEdges;
    this.calculateSimilarity = Layer.getDistanceFunction(distanceFunction);
  }

  public async getEmbedding(embeddingPointer: VirtualAddress): Promise<Embedding> {
    const embeddingBytes = await this.file.read(embeddingPointer, EMBEDDING_DIM * 4);
    return bytesToEmbedding(embeddingBytes);
  }

  public async getNodeInfo(node: Node): Promise<[nodeData: NodeData, neighbors: Node[]]> {
    const nodeBytes = await this.file.read(node, this.nodeSize);
    const embeddingPointer = nodeBytes.readDoubleLE(Layer.embeddingPointerOffset);
    const nodeData = {
      embeddingPointer: embeddingPointer,
      dataBytes: nodeBytes.subarray(Layer.dataOffset, Layer.dataOffset + this.dataSize),
    } as NodeData;
    const neighbors = new Array<Node>();
    for (let i = 0; i < this.maxEdges; i++) {
      const neighbor = nodeBytes.readDoubleLE(this.totalDataSize + i * Layer.edgeSize);
      if (neighbor !== 0) {
        neighbors.push(neighbor);
      }
    }
    return [nodeData, neighbors];
  }

  /**
   * @param queryVector vector to find the approx. nearest neighbor nodes of in this layer
   * @param enterPoints node to start searching in the layer
   * @param k amount of nodes to return
   * @returns approx. of k nearest nodes to queryVector in layer
   */
  public async searchLayer(queryVector: Embedding, enterPoints: Node[], k: number): Promise<Node[]> {
    // Maybe better to make some of these arrays

    // type for node and similarity to query vector
    type NodeSim = { node: Node; similarity: number };

    const enterPointsSim = await Promise.all(
      enterPoints.map(async (node) => {
        const embedding = await this.getEmbedding((await this.getNodeInfo(node))[0].embeddingPointer);
        const similarity = this.calculateSimilarity(queryVector, embedding);
        return { node, similarity };
      }),
    );

    const visitedElements: Set<Node> = new Set(enterPoints);
    // Peek and pop return the closest node
    const candidatesHeap = new Heap<NodeSim>((a, b) => b.similarity - a.similarity);
    candidatesHeap.init(enterPointsSim);
    // Peek and pop return the furthest node
    const nearestHeap = new Heap<NodeSim>((a, b) => a.similarity - b.similarity);
    nearestHeap.init(enterPointsSim);

    while (candidatesHeap.length !== 0) {
      const nearestC = candidatesHeap.pop()!;
      const furthestN = nearestHeap.peek()!;
      if (nearestC.similarity < furthestN.similarity) {
        break;
      }
      for (const e of await this.getNeighbors(nearestC.node)) {
        if (!visitedElements.has(e)) {
          visitedElements.add(e);
          const similarityE = this.calculateSimilarity(
            queryVector,
            await this.getEmbedding((await this.getNodeInfo(e))[0].embeddingPointer),
          );
          if (nearestHeap.length < k || similarityE > nearestHeap.peek()!.similarity) {
            candidatesHeap.add({ node: e, similarity: similarityE });
            nearestHeap.add({ node: e, similarity: similarityE });
            if (nearestHeap.length > k) {
              nearestHeap.pop();
            }
          }
        }
      }
    }
    const res = new Array<Node>();
    for (const nodeSim of nearestHeap) {
      res.push(nodeSim.node);
    }
    return res;
  }

  /**
   * @param embedding1 First embedding as a Buffer
   * @param embedding2 Second embedding as a Buffer
   * @returns Cosine similarity
   */
  public static calculateCosineSimilarity(embedding1: Embedding, embedding2: Embedding): number {
    let dotProduct = 0;

    for (let i = 0; i < EMBEDDING_DIM; i++) {
      dotProduct += embedding1.readFloatLE(i * 4) * embedding2.readFloatLE(i * 4);
    }
    return dotProduct;
  }

  /**
   * @param embedding1 First embedding as a Buffer
   * @param embedding2 Second embedding as a Buffer
   * @returns Euclidian distance
   */
  public static calculateEuclidianSimilarity(embedding1: Embedding, embedding2: Embedding): number {
    let euclidianDistance = 0;

    for (let i = 0; i < EMBEDDING_DIM; i++) {
      euclidianDistance += Math.pow(embedding1.readFloatLE(i * 4) - embedding2.readFloatLE(i * 4), 2);
    }
    return 1 / (1 + Math.sqrt(euclidianDistance));
  }

  /* c8 ignore start debug */
  public async printLayer() {
    await this.bucketList.printDiagram();
  }
  /* c8 ignore end */

  public static getDistanceFunction(distanceFunction: DistanceFunction): (e1: Embedding, e2: Embedding) => number {
    let calculateSimilarity: (e1: Embedding, e2: Embedding) => number;
    if (distanceFunction === 'COSINE_SIMILARITY') {
      calculateSimilarity = (e1: Embedding, e2: Embedding) => Layer.calculateCosineSimilarity(e1, e2);
    } else if (distanceFunction === 'EUCLIDIAN_DISTANCE') {
      calculateSimilarity = (e1: Embedding, e2: Embedding) => Layer.calculateEuclidianSimilarity(e1, e2);
    } else {
      throw new Error('distance function is either COSINE_SIMILARITY or EUCLIDIAN_DISTANCE');
    }
    return calculateSimilarity;
  }
}

export type DocumentLength = { documentPointer: VirtualAddress; documentLength: number };

/**
 * No deletion supported yet, to implement this we need to have a pointer from the document to the highest layer where the embedding is present.
 * We would also need to ensure Layer graphs are bidirectional (currently not the case).
 * To delete then we do for every Layer where the node was present: remove node from graph, and remove all connections from neighbors, for each neighbor if it now has less then M_min connections, search in the layer for this neighbors embedding and add bidirectional connections to not full neigbors with the regular selection algorithm, (this could get tricky if many close nodes are full) (this would likely just connect many second neighbors). This should result in low chance of ending up with partitioned graphs and ensure that all nodes keep being connected, if it gets too bad (i.e. a certain percentage of the graph is deleted) we could opt to rebuild.
 * This is a very significant change and would take a lot of time and introduce a lot of possibly inevitable edge cases where it doesn't work, but statistically for normal operation I think this approach could suffice.
 */
export class HNSWIndex {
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

  /**
   * Inserts the pointer to the embedding in the search index with given dataPointer
   *
   * @param embedding Pointer to the embedding to insert
   * @param document Pointer to the document data
   */
  async insert(
    embeddingPointer: VirtualAddress,
    documentPointer: VirtualAddress,
    documentLength: number,
  ): Promise<void> {
    const data = Buffer.allocUnsafe(16);
    data.writeDoubleLE(documentPointer, 0);
    data.writeDoubleLE(documentLength, 8);
    const nodeData = { embeddingPointer: embeddingPointer, dataBytes: data } as NodeData;
    if (this.maxLayer === -1) {
      // no entryPoint yet, make this node the entrypoint and set layer to 0
      this.entryPoint = await this.layers[0].addNode(nodeData, new Array<Node>());
      this.maxLayer = 0;
      return;
    }
    let entryPoints = [this.entryPoint];
    const embedding = await this.layers[0].getEmbedding(embeddingPointer);
    const level = Math.floor(-Math.log(Math.random()) * HNSWIndex.mL);
    for (let lc = this.maxLayer; lc > level; lc--) {
      const nearestNeighbor = await this.layers[lc].searchLayer(embedding, entryPoints, 1);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbor) {
        entryPoints.push((await this.layers[lc].getNodeInfo(neighbor))[0].dataBytes.readDoubleLE(0));
      }
    }

    const neighborsPerLayer = new Array<Array<Node>>();
    // Search has to be top down
    for (let lc = Math.min(level, this.maxLayer); lc >= 0; lc--) {
      const nearestNeighbors = await this.layers[lc].searchLayer(embedding, entryPoints, HNSWIndex.efConstruction);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbors) {
        entryPoints.push((await this.layers[lc].getNodeInfo(neighbor))[0].dataBytes.readDoubleLE(0));
      }
      let neighbors;
      if (lc === 0) {
        neighbors = await this.layers[lc].selectNeighbors(embedding, nearestNeighbors, HNSWIndex.M0);
      } else {
        neighbors = await this.layers[lc].selectNeighbors(embedding, nearestNeighbors, HNSWIndex.M);
      }
      neighborsPerLayer[lc] = neighbors;
    }
    // Insertion is bottom up
    let nodePointer = await this.layers[0].addNode(nodeData, neighborsPerLayer[0]);
    let dataBytes = Buffer.allocUnsafe(8);
    dataBytes.writeDoubleLE(nodePointer);
    for (let lc = 1; lc <= Math.min(level, this.maxLayer); lc++) {
      const nodeData = { embeddingPointer: embeddingPointer, dataBytes: dataBytes } as NodeData;
      nodePointer = await this.layers[lc].addNode(nodeData, neighborsPerLayer[lc]);
      dataBytes = Buffer.allocUnsafe(8);
      dataBytes.writeDoubleLE(nodePointer);
    }
    if (level > this.maxLayer && this.maxLayer < HNSWIndex.maxAmountLayers) {
      // Set as new entry point
      this.maxLayer++;
      const nodeData = { embeddingPointer: embeddingPointer, dataBytes: dataBytes } as NodeData;
      this.entryPoint = await this.layers[this.maxLayer].addNode(nodeData, new Array<Node>());
    }
  }

  ////

  /**
   * @param queryVector vector to find the approx. nearest neighbor vectors of
   * @param k amount of vectors to return
   * @param ef amount of intermediate vectors to find (algorithm parameter) (>=k)
   * @returns approx. of k nearest nodes to queryVector in HNSWIndex and their corresponding cosine distances to queryVector
   */
  async getNearestNeighbors(
    queryVector: Embedding,
    k: number,
    ef: number,
  ): Promise<[documents: DocumentLength[], distance: number[]]> {
    if (ef < k) {
      throw new Error('The intermediate count must be at least as high as k.');
    }
    let currentNearest = new Array<Node>();
    let entryPoints = [this.entryPoint];
    let L = this.maxLayer;
    for (; L > 0; L--) {
      const nearestNeighbor = await this.layers[L].searchLayer(queryVector, entryPoints, 1);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbor) {
        entryPoints.push((await this.layers[L].getNodeInfo(neighbor))[0].dataBytes.readDoubleLE(0));
      }
    }
    currentNearest = await this.layers[0].searchLayer(queryVector, entryPoints, ef);
    const topK = await this.layers[0].selectKClosest(queryVector, currentNearest, k);
    const documentBytes: ByteString[] = await Promise.all(
      topK.map(async ({ node }) => {
        const info = await this.layers[0].getNodeInfo(node);
        return info[0].dataBytes;
      }),
    );

    const distances: number[] = topK.map(({ sim }) => 1 - sim);
    const result = new Array<DocumentLength>(documentBytes.length);
    for (let i = 0; i < documentBytes.length; i++) {
      result[i] = {
        documentPointer: documentBytes[i].readDoubleLE(0),
        documentLength: documentBytes[i].readDoubleLE(8),
      };
    }
    return [result, distances];
  }

  ////

  /**
   * Saves the index (the insert function also modifies the file)
   */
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
   * Clears the index
   */
  async clear(): Promise<void> {
    for (const layer of this.layers) {
      await layer.clear();
    }
    this.maxLayer = -1;
    this.entryPoint = 0;
    await this.save();
  }

  /**
   * Creates the search index (only do this once per index)
   *
   * @param file File to store the index in
   * @param address Address to store the zero block of the index in
   */
  public static create(
    file: BlockFile,
    address: VirtualAddress,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): HNSWIndex {
    const layers = new Array<Layer>(this.maxAmountLayers);
    layers[0] = Layer.create(file, address + this.layersOffset, this.M0, 16, distanceFunction);
    for (let i = 1; i < this.maxAmountLayers; i++) {
      layers[i] = Layer.create(
        file,
        address + this.layersOffset + i * Layer.lengthInBytes,
        this.M,
        8,
        distanceFunction,
      );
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
  public static async load(
    file: BlockFile,
    address: VirtualAddress,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): Promise<HNSWIndex> {
    const zeroBlock = await file.read(address, this.lengthInBytes);
    const maxLayer = zeroBlock.readDoubleLE(this.maxLayerOffset);
    const entryPoint = zeroBlock.readDoubleLE(this.entryPointOffset);

    const layers = new Array<Layer>(this.maxAmountLayers);

    layers[0] = await Layer.load(file, undefined, 16, zeroBlock, this.layersOffset, distanceFunction);
    for (let i = 1; i < this.maxAmountLayers; i++) {
      layers[i] = await Layer.load(
        file,
        undefined,
        8,
        zeroBlock,
        this.layersOffset + i * Layer.lengthInBytes,
        distanceFunction,
      );
    }

    return new HNSWIndex(file, address, maxLayer, layers, entryPoint);
  }

  /* c8 ignore start debug */
  public async printLayers() {
    for (let i = 0; i < this.layers.length; i++) {
      process.stdout.write(`Layer ${i}:\n`);
      await this.layers[i].printLayer();
    }
  }
  /* c8 ignore end */
}
