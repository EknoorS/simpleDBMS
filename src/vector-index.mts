// @author: Rik Robben, Ilias Deschuyter
// @date: 2025-5-17

import type { ByteString } from './bytestring.mjs';
import type { BlockFile, VirtualAddress } from './freeblockfile.mjs';
import { LinkedBucketList } from './linked-bucket-list.mjs';
import { bytesToEmbedding, EMBEDDING_DIM, type Embedding } from './ollama-api.mjs';
import { Heap } from 'heap-js';

// node type is just a pointer to where the node is stored, as [NodeData, bucketAddress, Edge0, Edge1, ...]
export type Node = VirtualAddress;

// dataPointer is either pointer to lower layer, or pointer to document data
export type NodeData = { embeddingPointer: VirtualAddress; dataBytes: ByteString };

// Amount of Nearest Neighbors returned for graph construction, then M of these are used for the neighbors of the node
const efConstruction = 100;

type NodeSimData = { node: Node; similarity: number; embedding: Embedding; dataBytes: ByteString };

export type DistanceFunction = 'COSINE_SIMILARITY' | 'EUCLIDIAN_DISTANCE';

/**
 * Graph of fixed node size and max amount of edges per node, nodes and edges are virtual addresses
 */
export class Layer {
  public static lengthInBytes = LinkedBucketList.lengthInBytes * 2 + 8;

  private static edgeSize = 8;
  private static embeddingPointerOffset = 0;
  private static dataOffset = 8;

  private static bucketListOffset = 0;
  private static tombstonesOffset = LinkedBucketList.lengthInBytes;
  private static amountNodesOffset = 2 * LinkedBucketList.lengthInBytes;

  private file: BlockFile;
  private bucketList: LinkedBucketList;
  private maxEdges: number;
  private minEdges: number; // initialized to maxEdges / 2
  private nodeSize: number;
  private dataSize: number;
  private totalDataSize: number;

  private tombstonesBucketList: LinkedBucketList;
  public tombstones: Set<Node>;
  public amountNodes;

  private calculateSimilarity: (e1: Embedding, e2: Embedding) => number;

  public static create(
    file: BlockFile,
    maxEdges: number,
    dataSize: number,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): Layer {
    const elementSizeinBytes = 8 + dataSize + 8 + Layer.edgeSize * maxEdges;
    const bucketList = LinkedBucketList.create(file, undefined, elementSizeinBytes, 32);
    const tombstonesBucketList = LinkedBucketList.create(file, undefined, 8, 444);
    return new Layer(file, bucketList, maxEdges, dataSize, tombstonesBucketList, 0, new Set<Node>(), distanceFunction);
  }

  public static async fromBytes(
    file: BlockFile,
    dataSize: number,
    buf: ByteString,
    startInBuffer = 0,
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ): Promise<Layer> {
    const bucketList = await LinkedBucketList.fromBytes(file, undefined, buf, startInBuffer + Layer.bucketListOffset);
    const maxEdges = Math.round((bucketList.getElementSize() - (8 + dataSize + 8)) / Layer.edgeSize);
    const tombstonesBucketList = await LinkedBucketList.fromBytes(
      file,
      undefined,
      buf,
      startInBuffer + Layer.tombstonesOffset,
    );
    const amountNodes = buf.readDoubleLE(Layer.amountNodesOffset);
    const tombstones = new Set<Node>();
    for await (const lbl of tombstonesBucketList) {
      const bytes = await file.read(lbl[0], 8); // could be more efficient
      tombstones.add(bytes.readDoubleLE());
    }
    return new Layer(
      file,
      bucketList,
      maxEdges,
      dataSize,
      tombstonesBucketList,
      amountNodes,
      tombstones,
      distanceFunction,
    );
  }

  public async clear(): Promise<void> {
    this.tombstones.clear();
    this.amountNodes = 0;
    await this.tombstonesBucketList.clear();
    return this.bucketList.clear();
  }

  public toBytes(): ByteString {
    const res = Buffer.allocUnsafe(Layer.lengthInBytes);
    this.bucketList.toBytes().copy(res, Layer.bucketListOffset);
    this.tombstonesBucketList.toBytes().copy(res, Layer.tombstonesOffset);
    res.writeDoubleLE(this.amountNodes, Layer.amountNodesOffset);
    return res;
  }

  /**
   * @param node The node to get the neighbors for
   * @returns The neighbors of the node (max maxEdges in size)
   */
  public async getNeighbors(node: Node): Promise<Node[]> {
    const info = await this.getNodeInfo(node);
    return info[1];
  }

  public selectKClosest(candidates: Heap<NodeSimData>, k: number): NodeSimData[] {
    const scoredNeighbors = candidates.toArray();
    scoredNeighbors.sort((a, b) => b.similarity - a.similarity);

    const topK = scoredNeighbors.slice(0, k);
    return topK;
  }

  /**
   * Select neighbors with heuristic, algorithm 4 from https://arxiv.org/pdf/1603.09320.
   *
   * @param embedding The embedding to select the neighbors for
   * @param candidates Set of candidate neighbor nodes
   * @param amount The amount of neighbors to select
   * @returns A Set of selected neighbors
   */
  public selectNeighbors(candidates: Heap<NodeSimData>, amount: number): Node[] {
    // Peek and pop return the closest node (candidates heap returns furthest)
    const W = new Heap<NodeSimData>((a, b) => b.similarity - a.similarity);
    W.init(candidates.toArray());
    const R = new Array<Node>();
    const embeddingsR = new Array<Embedding>();
    const Wd = new Heap<NodeSimData>((a, b) => b.similarity - a.similarity);
    while (W.size() > 0 && R.length < amount) {
      const e = W.pop()!;
      let eClosestQ = true;
      for (const embeddingR of embeddingsR) {
        // is R closer to e then q
        if (this.calculateSimilarity(embeddingR, e.embedding) > e.similarity) {
          eClosestQ = false;
        }
      }
      if (eClosestQ) {
        R.push(e.node);
        embeddingsR.push(e.embedding);
      } else {
        Wd.add(e);
      }
    }
    while (Wd.size() > 0 && R.length < amount) {
      R.push(Wd.pop()!.node);
    }
    return R;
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
    return this.selectNeighbors(await this.getNearestHeap(nodeEmbedding, neighbors), amount);
  }

  public async getNearestHeap(queryVector: Embedding, nodes: Node[]): Promise<Heap<NodeSimData>> {
    const nearestHeap = new Heap<NodeSimData>((a, b) => a.similarity - b.similarity);
    for (const node of nodes) {
      const nodeInfo = await this.getNodeInfo(node);
      const dataBytes = nodeInfo[0].dataBytes;
      const embedding = await this.getEmbedding(nodeInfo[0].embeddingPointer);
      const similarity = this.calculateSimilarity(queryVector, embedding);
      nearestHeap.add({ node: node, similarity: similarity, embedding: embedding, dataBytes: dataBytes });
    }
    return nearestHeap;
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
    const [node, bucketAddress] = await this.bucketList.insert(nodeAsBytes);
    const bucketAddressBuffer = Buffer.alloc(8);
    bucketAddressBuffer.writeDoubleLE(bucketAddress);
    await this.file.write(node + this.totalDataSize - 8, bucketAddressBuffer);

    for (const neighbor of neighbors) {
      const neighborsToKeep = await this.selectNeighborsNode(neighbor, this.maxEdges - 1);
      const newEdges = Buffer.alloc(this.maxEdges * 8);
      for (let i = 0; i < neighborsToKeep.length; i++) {
        newEdges.writeDoubleLE(neighborsToKeep[i], i * 8);
      }
      newEdges.writeDoubleLE(node, neighborsToKeep.length * 8);
      await this.file.write(neighbor + this.totalDataSize, newEdges); // overwrite old edges with closest neighbors and this one
    }
    this.amountNodes++;
    return node;
  }

  /**
   * Marks the node for deletion, doesn't free the space yet, it will be added as a tombstone and skipped on search and deleted on
   * the next reconfigure.
   *
   * @param node The node to delete
   */
  public async deleteNode(node: Node): Promise<NodeData> {
    const buf = Buffer.allocUnsafe(8);
    buf.writeDoubleLE(node);
    await this.tombstonesBucketList.insert(buf);
    this.amountNodes--;
    this.tombstones.add(node);
    const nodeData = (await this.getNodeInfo(node))[0];
    if (this.checkReconfigure()) {
      await this.reconfigure();
    }
    return nodeData;
  }

  private constructor(
    file: BlockFile,
    bucketList: LinkedBucketList,
    maxEdges: number,
    dataSize: number,
    tombstonesBucketList: LinkedBucketList,
    amountNodes = 0,
    tombstones = new Set<Node>(),
    distanceFunction: DistanceFunction = 'COSINE_SIMILARITY',
  ) {
    this.file = file;
    this.bucketList = bucketList;
    this.maxEdges = maxEdges;
    this.minEdges = Math.floor(maxEdges / 2);
    this.dataSize = dataSize;
    this.totalDataSize = dataSize + 16; // embeddingPointer and bucketAddress
    this.nodeSize = this.totalDataSize + Layer.edgeSize * maxEdges;
    this.tombstonesBucketList = tombstonesBucketList;
    this.amountNodes = amountNodes;
    this.tombstones = tombstones;
    this.calculateSimilarity = Layer.getDistanceFunction(distanceFunction);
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

  public static getDistanceFunction(distanceFunction: DistanceFunction): (e1: Embedding, e2: Embedding) => number {
    let calculateSimilarity: (e1: Embedding, e2: Embedding) => number;
    if (distanceFunction === 'COSINE_SIMILARITY') {
      calculateSimilarity = (e1: Embedding, e2: Embedding) => Layer.calculateCosineSimilarity(e1, e2);
    } else if (distanceFunction === 'EUCLIDIAN_DISTANCE') {
      calculateSimilarity = (e1: Embedding, e2: Embedding) => Layer.calculateEuclidianSimilarity(e1, e2);
    } /* c8 ignore start unreachable */ else {
      throw new Error('distance function is either COSINE_SIMILARITY or EUCLIDIAN_DISTANCE');
    }
    /* c8 ignore end */
    return calculateSimilarity;
  }

  public async getEmbedding(embeddingPointer: VirtualAddress): Promise<Embedding> {
    const embeddingBytes = await this.file.read(embeddingPointer, EMBEDDING_DIM * 4);
    return bytesToEmbedding(embeddingBytes);
  }

  public async getNodeInfo(
    node: Node,
  ): Promise<[nodeData: NodeData, neighbors: Node[], hasTombstonedNeighbor: boolean, allNeighbors: Node[]]> {
    const nodeBytes = await this.file.read(node, this.nodeSize);
    const embeddingPointer = nodeBytes.readDoubleLE(Layer.embeddingPointerOffset);
    let hasTombstonedNeighbor = false;
    const nodeData = {
      embeddingPointer: embeddingPointer,
      dataBytes: nodeBytes.subarray(Layer.dataOffset, Layer.dataOffset + this.dataSize),
    } as NodeData;
    const neighbors = new Array<Node>();
    const allNeighbors = new Array<Node>();
    for (let i = 0; i < this.maxEdges; i++) {
      const neighbor = nodeBytes.readDoubleLE(this.totalDataSize + i * Layer.edgeSize);
      if (neighbor !== 0) {
        allNeighbors.push(neighbor);
        if (this.tombstones.has(neighbor)) {
          hasTombstonedNeighbor = true;
        } else {
          neighbors.push(neighbor);
        }
      }
    }
    return [nodeData, neighbors, hasTombstonedNeighbor, allNeighbors];
  }

  /**
   * @param queryVector vector to find the approx. nearest neighbor nodes of in this layer
   * @param enterPoints node to start searching in the layer
   * @param k amount of nodes to return
   * @returns approx. of k nearest nodes to queryVector in layer
   */
  public async searchLayer(queryVector: Embedding, enterPoints: Node[], k: number): Promise<Heap<NodeSimData>> {
    // type for node and similarity to query vector

    const enterPointsSim = await Promise.all(
      enterPoints.map(async (node) => {
        const nodeInfo = await this.getNodeInfo(node);
        const dataBytes = nodeInfo[0].dataBytes;
        const embedding = await this.getEmbedding(nodeInfo[0].embeddingPointer);
        const similarity = this.calculateSimilarity(queryVector, embedding);
        return { node, similarity, embedding, dataBytes };
      }),
    );

    const visitedElements: Set<Node> = new Set(enterPoints);
    // Peek and pop return the closest node
    const candidatesHeap = new Heap<NodeSimData>((a, b) => b.similarity - a.similarity);
    candidatesHeap.init(enterPointsSim);
    // Peek and pop return the furthest node
    const nearestHeap = new Heap<NodeSimData>((a, b) => a.similarity - b.similarity);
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
          const nodeInfo = await this.getNodeInfo(e);
          const dataBytesE = nodeInfo[0].dataBytes;
          const embeddingE = await this.getEmbedding(nodeInfo[0].embeddingPointer);
          const similarityE = this.calculateSimilarity(queryVector, embeddingE);
          if (nearestHeap.length < k || similarityE > nearestHeap.peek()!.similarity) {
            candidatesHeap.add({ node: e, similarity: similarityE, embedding: embeddingE, dataBytes: dataBytesE });
            nearestHeap.add({ node: e, similarity: similarityE, embedding: embeddingE, dataBytes: dataBytesE });
            if (nearestHeap.length > k) {
              nearestHeap.pop();
            }
          }
        }
      }
    }
    return nearestHeap;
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
   * Overrides data bytes of the node
   *
   * @param node Node to update data for
   * @param newData The bytestring with the new data assiociated with the node
   */
  public updateNodeData(node: Node, newData: ByteString): Promise<void> {
    return this.file.write(node + Layer.dataOffset, newData, 0, this.dataSize);
  }

  public async *[Symbol.asyncIterator](): AsyncIterator<Node, void, Node | undefined> {
    for await (const lbl of this.bucketList) {
      if (!this.tombstones.has(lbl[0])) {
        yield lbl[0];
      }
    }
  }

  /**
   * Check if a reconfigure is recommended (if more then 20% of nodes are tombstoned, or if tombstone size is bigger then 2000, because then Layer initialization will become slow)
   */
  public checkReconfigure(): boolean {
    return this.tombstones.size > this.amountNodes * 0.2 || this.tombstones.size > 2000;
  }

  /**
   * Traverse whole collection if a node has too few neighbors then reconnect it by finding neighbors from 2nd, 3th etc. neighbors until enough are found and then select with selectNeighbors, free the tombstoned nodes from the list and empty tombstones
   * (This function expects corresponding nodes in upper layers to be tombstoned as well, otherwise you get undefined behaviour.)
   */
  public async reconfigure(): Promise<void> {
    for await (const node of this) {
      const info = await this.getNodeInfo(node);
      const neighbors = info[1];
      const hasTombstonedNeighbor = info[2];
      if (neighbors.length < this.minEdges) {
        let oldCandidates = new Set(info[3]);
        const candidates = new Set(oldCandidates);
        const candidatesWithoutTombstones = new Set(neighbors);
        // too few neighbors, should reconfigure
        while (true) {
          const lengthBefore = oldCandidates.size;
          for (const oldCandidate of oldCandidates) {
            const oldCandidateInfo = await this.getNodeInfo(oldCandidate);
            for (const newCandidate of oldCandidateInfo[3]) {
              candidates.add(newCandidate);
            }
            for (const candidate of oldCandidateInfo[1]) {
              candidatesWithoutTombstones.add(candidate);
            }
            if (candidatesWithoutTombstones.size > efConstruction) {
              break;
            }
          }
          if (candidatesWithoutTombstones.size > efConstruction || candidates.size === lengthBefore) {
            break;
          }
          oldCandidates = new Set(candidates);
        }
        const embedding = await this.getEmbedding((await this.getNodeInfo(node))[0].embeddingPointer);
        candidatesWithoutTombstones.delete(node);
        const newNeighbors = this.selectNeighbors(
          await this.getNearestHeap(embedding, Array.from(candidatesWithoutTombstones.values())),
          this.maxEdges, // we assume we always want max amount of neighbors
        );
        const toWrite = Buffer.alloc(Layer.edgeSize * this.maxEdges);
        for (let i = 0; i < newNeighbors.length; i++) {
          toWrite.writeDoubleLE(newNeighbors[i], i * Layer.edgeSize);
        }
        await this.file.write(node + this.totalDataSize, toWrite); // overwrite the old neighbors with the new ones
      } else if (hasTombstonedNeighbor) {
        const toWrite = Buffer.alloc(Layer.edgeSize * this.maxEdges);
        for (let i = 0; i < neighbors.length; i++) {
          toWrite.writeDoubleLE(neighbors[i], i * Layer.edgeSize);
        }
        await this.file.write(node + this.totalDataSize, toWrite); // overwrite the tombstoned neighbors
      }
    }

    for (const tombstone of this.tombstones) {
      const bucketAddressTombstone = (await this.file.read(tombstone + this.totalDataSize - 8, 8)).readDoubleLE(0);
      await this.bucketList.remove([tombstone, bucketAddressTombstone]);
    }
    await this.tombstonesBucketList.clear();
    this.tombstones.clear();
  }

  /* c8 ignore start debug */
  public async printLayer() {
    await this.bucketList.printDiagram();
  }
  /* c8 ignore end */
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
    documentPointer?: VirtualAddress,
    documentLength?: number,
  ): Promise<{ addressInIndex: VirtualAddress; layerNumber: number; bottomAddressInIndex: VirtualAddress }> {
    const data = Buffer.alloc(16);
    if (documentPointer !== undefined && documentLength !== undefined) {
      data.writeDoubleLE(documentPointer, 0);
      data.writeDoubleLE(documentLength, 8);
    }
    const nodeData = { embeddingPointer: embeddingPointer, dataBytes: data } as NodeData;
    if (this.maxLayer === -1) {
      // no entryPoint yet, make this node the entrypoint and set layer to 0
      this.entryPoint = await this.layers[0].addNode(nodeData, new Array<Node>());
      this.maxLayer = 0;
      return { addressInIndex: this.entryPoint, layerNumber: this.maxLayer, bottomAddressInIndex: this.entryPoint };
    }
    let entryPoints = [this.entryPoint];
    const embedding = await this.layers[0].getEmbedding(embeddingPointer);
    const level = Math.floor(-Math.log(Math.random()) * HNSWIndex.mL);
    for (let lc = this.maxLayer; lc > level; lc--) {
      const nearestNeighbor = await this.layers[lc].searchLayer(embedding, entryPoints, 1);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbor) {
        entryPoints.push((await this.layers[lc].getNodeInfo(neighbor.node))[0].dataBytes.readDoubleLE(0));
      }
    }

    const neighborsPerLayer = new Array<Array<Node>>();
    // Search has to be top down
    for (let lc = Math.min(level, this.maxLayer); lc >= 0; lc--) {
      const nearestNeighbors = await this.layers[lc].searchLayer(embedding, entryPoints, efConstruction);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbors.toArray()) {
        entryPoints.push((await this.layers[lc].getNodeInfo(neighbor.node))[0].dataBytes.readDoubleLE(0));
      }
      let neighbors;
      if (lc === 0) {
        neighbors = this.layers[lc].selectNeighbors(nearestNeighbors, HNSWIndex.M0);
      } else {
        neighbors = this.layers[lc].selectNeighbors(nearestNeighbors, HNSWIndex.M);
      }
      neighborsPerLayer[lc] = neighbors;
    }
    // Insertion is bottom up
    let nodePointer = await this.layers[0].addNode(nodeData, neighborsPerLayer[0]);
    const bottomAddressInIndex = nodePointer;
    let dataBytes = Buffer.allocUnsafe(8);
    dataBytes.writeDoubleLE(nodePointer);
    let layerNumber = level;
    for (let lc = 1; lc <= Math.min(level, this.maxLayer); lc++) {
      const nodeData = { embeddingPointer: embeddingPointer, dataBytes: dataBytes } as NodeData;
      nodePointer = await this.layers[lc].addNode(nodeData, neighborsPerLayer[lc]);
      dataBytes = Buffer.allocUnsafe(8);
      dataBytes.writeDoubleLE(nodePointer);
    }
    if (level > this.maxLayer && level < HNSWIndex.maxAmountLayers) {
      // Set as new entry point
      this.maxLayer++;
      layerNumber = this.maxLayer;
      const nodeData = { embeddingPointer: embeddingPointer, dataBytes: dataBytes } as NodeData;
      nodePointer = await this.layers[this.maxLayer].addNode(nodeData, new Array<Node>());
      this.entryPoint = nodePointer;
    }
    return {
      addressInIndex: nodePointer,
      layerNumber: Math.min(layerNumber, this.maxLayer),
      bottomAddressInIndex: bottomAddressInIndex,
    };
  }

  /**
   * Tombstones the document from the index, this will get removed on the next reconfigure
   *
   * @param address Address of the document in index, this is the node of that document in the highest layer where it is present
   * @param layerNumber The layer of the address
   */
  async remove(address: Node, layerNumber: number): Promise<void> {
    const oldAddress = address;
    for (let layer = layerNumber; layer >= 0; layer--) {
      const nodeInfo = await this.layers[layer].deleteNode(address);
      address = nodeInfo.dataBytes.readDoubleLE(0);
    }

    // assign new entryPoint if entryPoint is deleted
    if (oldAddress === this.entryPoint) {
      let done = false;
      for (let layer = layerNumber; layer >= 0; layer--) {
        for await (const node of this.layers[layer]) {
          this.entryPoint = node;
          done = true;
          break;
        }
        if (done) {
          break;
        }
        this.maxLayer--;
        await this.layers[layer].clear();
      }
      if (!done) {
        this.entryPoint = 0;
      }
    }
  }

  addDocumentLength(node: VirtualAddress, documentPointer: VirtualAddress, documentLength: number): Promise<void> {
    const data = Buffer.allocUnsafe(16);
    data.writeDoubleLE(documentPointer, 0);
    data.writeDoubleLE(documentLength, 8);
    return this.layers[0].updateNodeData(node, data);
  }

  async getLowestNode(node: VirtualAddress, layerNumber: number): Promise<Node> {
    for (let layer = layerNumber; layer >= 1; layer--) {
      const nodeInfo = await this.layers[layer].getNodeInfo(node);
      node = nodeInfo[0].dataBytes.readDoubleLE(0);
    }
    return node;
  }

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
    if (this.maxLayer === -1) {
      // no entryPoint
      return [[], []];
    }
    let entryPoints = [this.entryPoint];
    let L = this.maxLayer;
    for (; L > 0; L--) {
      const nearestNeighbor = await this.layers[L].searchLayer(queryVector, entryPoints, 1);
      entryPoints = new Array<Node>();
      for (const neighbor of nearestNeighbor) {
        entryPoints.push((await this.layers[L].getNodeInfo(neighbor.node))[0].dataBytes.readDoubleLE(0));
      }
    }
    const currentNearest = await this.layers[0].searchLayer(queryVector, entryPoints, ef);
    const topK = this.layers[0].selectKClosest(currentNearest, k);
    const documentBytes: ByteString[] = await Promise.all(
      topK.map(async ({ node }) => {
        const info = await this.layers[0].getNodeInfo(node);
        return info[0].dataBytes;
      }),
    );

    const distances: number[] = topK.map(({ similarity }) => 1 - similarity);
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
    layers[0] = Layer.create(file, this.M0, 16, distanceFunction);
    for (let i = 1; i < this.maxAmountLayers; i++) {
      layers[i] = Layer.create(file, this.M, 8, distanceFunction);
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

    layers[0] = await Layer.fromBytes(file, 16, zeroBlock, this.layersOffset, distanceFunction);
    for (let i = 1; i < this.maxAmountLayers; i++) {
      layers[i] = await Layer.fromBytes(
        file,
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
