// @author Petar Vitorac
// @date 2024-11-24

import { BLOCK_SIZE, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import type { ByteString } from './bytestring.mjs';

/**
 * Represents the interface for configuring a BTree.
 */
export interface BTreeConfig<Key, Value> {
  /**
   * Returns an integer less than zero, equal to zero,
   * or greater than zero if `key1` is less than,
   * equal to, or greater than `key2`, respectively.
   */
  compareKeys(key1: Key, key2: Key): number;

  /**
   * Converts the given key in a ByteString.
   */
  keyToBytes(key: Key): ByteString;

  /**
   * Converts the given value in a ByteString.
   */
  valueToBytes(value: Value): ByteString;

  /**
   * Reads the key that starts at the the given startBuffer, and also returns the number of bytes read.
   *
   * @startBuffer The start of the Buffer from which the key should be read.
   * @returns [readKey, numberBytesRead]
   */
  bytesToKey(startBuffer: ByteString): [Key, number];

  /**
   * Reads the value that starts at the given startBuffer, and also returns the number of bytes read.
   *
   * @startBuffer The start of the Buffer from which the value should be read.
   * @returns [readValue, numberBytesRead]
   */
  bytesToValue(startBuffer: ByteString): [Value, number];
}

export interface BTreeInterface<Key, Value> {
  /**
   * Returns the location of the BTree in its file.
   */
  getLocation(): VirtualAddress;

  /**
   * Inserts a key-value pair in the BTree.
   * The key can't already be present in the BTree.
   *
   * @param key The key to insert.
   * @param value The value to insert.
   * @throws Error if the key is already prsent in the BTree.
   */
  insert(key: Key, value: Value): Promise<void>;

  /**
   * Removes the key-value pair having the given key.
   * The key must be present in the BTree.
   *
   * @param key The key of the entry to remove.
   * @throws Error if the key is not present in the BTree.
   */
  remove(key: Key): Promise<void>;

  /**
   * Gets the key-value tree having the given key.
   * If the given key is not present, returns undefined.
   *
   * @param key The key of the entry to retreive.
   * @returns The value corresponding to the given key, if such key exists.
   */
  get(key: Key): Promise<Value | undefined>;

  /**
   * Gets the key-value pair whose key is the smallest key in the btree
   * that is bigger than the given key.
   * If given a hint (i.e. what Node the previous call to next returned), it will be faster (constant time).
   *
   * @param key The exclusive lower bound on the search (if not given, no lower bound).
   * @param hint The hint returned by the previous call to next.
   * @returns [found key, found value, hint for next call to next]
   */
  next(key?: Key, hint?: Node): Promise<[Key, Value, Node] | undefined>;

  /**
   * Gets the key-value pair whose key is the biggest key in the btree
   * that is smaller than the given key.
   * If given a hint (i.e. what Node the previous call to prev returned), it will be faster (constant time).
   *
   * @param key The exclusive upper bound on the search (if not given, no upper bound).
   * @param hint The hint returned by the previous call to prev.
   * @returns [found key, found value, hint for next call to next]
   */
  prev(key?: Key, hint?: Node): Promise<[Key, Value, Node] | undefined>;
}

export class MockBTree<Key, Value> implements BTreeInterface<Key, Value> {
  private mockStorage: [Key, Value][] = [];

  constructor(
    private config: BTreeConfig<Key, Value>,
    _file: BlockFile,
    private location: VirtualAddress,
  ) {}

  async init(): Promise<void> {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async insert(key: Key, value: Value): Promise<void> {
    if (this.mockStorage.filter((kv) => kv[0] === key).length) throw new Error('key already present');
    this.mockStorage.push([key, value]);
    this.mockStorage.sort((a, b) => this.config.compareKeys(a[0], b[0]));
    return await new Promise((resolve) => resolve());
  }

  async remove(key: Key): Promise<void> {
    this.mockStorage = this.mockStorage.filter((kv) => this.config.compareKeys(kv[0], key) !== 0);
    return await new Promise((resolve) => resolve());
  }

  async get(key: Key): Promise<Value | undefined> {
    const result = this.mockStorage.filter((kv) => this.config.compareKeys(kv[0], key) === 0)[0]?.[1];
    return await new Promise((resolve) => resolve(result));
  }

  async next(key?: Key, _hint?: Node): Promise<[Key, Value, Node] | undefined> {
    if (!key) {
      const result = this.mockStorage[0];
      return await new Promise((resolve) => resolve([result[0], result[1], 0]));
    }
    let pos = -1;
    for (let i = 0; i < this.mockStorage.length; i++) {
      if (this.config.compareKeys(this.mockStorage[i][0], key) > 0) {
        pos = i;
        break;
      }
    }
    const result = this.mockStorage[pos];
    return await new Promise((resolve) => resolve([result[0], result[1], 0]));
  }

  async prev(key?: Key, _hint?: Node): Promise<[Key, Value, Node] | undefined> {
    if (!key) {
      const result = this.mockStorage[this.mockStorage.length - 1];
      return await new Promise((resolve) => resolve([result[0], result[1], 0]));
    }
    let pos = -1;
    for (let i = this.mockStorage.length - 1; i >= 0; i--) {
      if (this.config.compareKeys(this.mockStorage[i][0], key) < 0) {
        pos = i;
        break;
      }
    }
    const result = this.mockStorage[pos];
    return await new Promise((resolve) => resolve([result[0], result[1], 0]));
  }
}

type Node = VirtualAddress;
type NodeRepresentation<Key> = (Key | NodeRepresentation<Key>)[];

export class TwoThreeBTree<Key, Value> implements BTreeInterface<Key, Value> {
  constructor(
    private config: BTreeConfig<Key, Value>,
    private file: BlockFile,
    private location: VirtualAddress,
  ) {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async insert(key: Key, value: Value): Promise<void> {
    // Find the node where it should go
    const pathToTarget = await this.findPathToLeaf(await this.getRootNode(), key);
    await this.leafInsert(pathToTarget, key, value);
  }

  async remove(key: Key): Promise<void> {
    const pathToTarget = await this.findPathToLeaf(await this.getRootNode(), key);
    await this.leafRemove(pathToTarget, key);
  }

  async get(key: Key): Promise<Value | undefined> {
    const leaf = await this.findLeaf(await this.getRootNode(), key);
    const [values, keys] = await this.leafGetContents(leaf);
    const idx = keys.findIndex((x) => this.config.compareKeys(key, x) === 0);
    return values[idx];
  }

  async next(key?: Key, hint?: Node): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key));
    const [values, keys, nextNode] = await this.leafGetContents(leafNode);
    if (!key) {
      // searching first value
      if (keys.length) return [keys[0], values[0], keys.length > 1 ? leafNode : nextNode];
      else return undefined; // emtpy tree
    }
    const idx = keys.findIndex((x) => this.config.compareKeys(key, x) < 0);
    if (idx === -1) {
      if (!nextNode) return undefined; // reached the end
      const [nextValues, nextKeys, nextNextNode] = await this.leafGetContents(nextNode);
      return [nextKeys[0], nextValues[0], nextKeys.length > 1 ? nextNode : nextNextNode]; // in next node
    }
    return [keys[idx], values[idx], idx < keys.length - 1 ? leafNode : nextNode];
  }

  /**
   * Hinting is currently not implemented for prev.
   */
  async prev(key?: Key, _hint?: Node): Promise<[Key, Value, Node] | undefined> {
    const leafNode = await this.findLeaf(await this.getRootNode(), key, true);
    const [values, keys] = await this.leafGetContents(leafNode);
    if (!key) {
      // searching first value
      if (keys.length) return [keys[keys.length - 1], values[values.length - 1], 0];
      else return undefined; // emtpy tree
    }
    const idx = keys.toReversed().findIndex((x) => this.config.compareKeys(key, x) > 0);
    if (idx === -1) return undefined;
    return [keys.at(-1 - idx)!, values.at(-1 - idx)!, 0];
  }

  async visualize(): Promise<string> {
    return this.visualizeNodeRepresentation(await this.getNodeRepresentation(await this.getRootNode()), '');
  }

  /*
   * PRIVATE METHODS
   */

  /* General utils */
  private visualizeNodeRepresentation(representation: NodeRepresentation<Key>, prefix: string): string {
    let result = prefix + '▁'.repeat(10) + '\n';
    for (const element of representation.reverse()) {
      if (!Array.isArray(element)) result += prefix + element + '\n';
      else if (!Array.isArray(element[0])) result += prefix + ' '.repeat(10) + element.join(',') + '\n';
      else result += this.visualizeNodeRepresentation(element, prefix + ' '.repeat(10));
    }
    result += prefix + '▔'.repeat(10) + '\n';
    return result;
  }

  private async getNodeRepresentation(node: Node): Promise<NodeRepresentation<Key>> {
    if (await this.isLeaf(node)) return (await this.leafGetContents(node))[1];
    const [p, k] = await this.internalGetContents(node);
    const result: NodeRepresentation<Key> = new Array<Key | NodeRepresentation<Key>>(2 * k.length + 1);
    for (let i = 0; i < k.length; i++) {
      result[2 * i] = await this.getNodeRepresentation(p[i]);
      result[2 * i + 1] = k[i];
    }
    result[result.length - 1] = await this.getNodeRepresentation(p[p.length - 1]);
    return result;
  }

  private async getRootNode(): Promise<Node> {
    let result = this.bytesToAddress(await this.file.read(this.location, 8))[0];
    if (result === 0) {
      // no root node
      result = await this.file.alloc(BLOCK_SIZE);
      await this.file.write(this.location, this.addressToBytes(result));
    }
    return result;
  }

  private addressToBytes(node: Node): ByteString {
    const b = Buffer.alloc(8);
    b.writeBigInt64LE(BigInt(node));
    return b as ByteString;
  }

  private bytesToAddress(startBuffer: ByteString): [Node, number] {
    return [Number(startBuffer.subarray(0, 8).readBigInt64LE()), 8];
  }

  /*
   * Node metadata
   *
   * First byte: 0 if leaf, 1 if interior
   * Second byte: number of keys that follow
   * From 3rd byte: data
   */
  private async isLeaf(node: Node): Promise<boolean> {
    return ((await this.file.read(node, 1))[0] & 1) === 0;
  }

  private async numberOfKeys(node: Node): Promise<number> {
    return (await this.file.read(node, 2))[1];
  }

  /* Get contents */
  private async leafGetContents(node: Node): Promise<[Value[], Key[], Node]> {
    const nK = await this.numberOfKeys(node);
    if (nK === 0) return [[], [], 0]; // empty root
    const resultP = new Array<Value>(nK);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.config.bytesToValue(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead) as ByteString;
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead) as ByteString;
    }
    return [resultP, resultK, this.bytesToAddress(nodeBuffer)[0]];
  }

  private async internalGetContents(node: Node): Promise<[Node[], Key[]]> {
    const nK = await this.numberOfKeys(node);
    const resultP = new Array<Node>(nK + 1);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.bytesToAddress(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead) as ByteString;
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead) as ByteString;
    }
    [resultP[nK]] = this.bytesToAddress(nodeBuffer);
    return [resultP, resultK];
  }

  /* Write contents */
  private async leafWriteContents(targetNode: Node, p: Value[], k: Key[], next: Node) {
    const toWrite = new Array<ByteString>(2 * p.length + 2);

    const metadata = Buffer.alloc(2);
    metadata[0] = 0;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.config.valueToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    toWrite[2 * p.length + 1] = this.addressToBytes(next);
    await this.file.write(targetNode, Buffer.concat(toWrite) as ByteString);
  }

  private async internalWriteContents(targetNode: Node, p: Node[], k: Key[]) {
    const toWrite = new Array<ByteString>(2 * p.length + 1);

    const metadata = Buffer.alloc(2);
    metadata[0] = 1;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.addressToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    await this.file.write(targetNode, Buffer.concat(toWrite) as ByteString);
  }

  /* Finding */
  private async findLeaf(node: Node, key?: Key, reverseIteration: boolean = false): Promise<Node> {
    if (await this.isLeaf(node)) return node;
    const [p, k] = await this.internalGetContents(node);
    if (!key) return await this.findLeaf(p[reverseIteration ? p.length - 1 : 0]); // find smallest/biggest value
    for (let i = 0; i < k.length; i++) {
      if (
        this.config.compareKeys(k[i], key) <= 0 - Number(reverseIteration) &&
        this.config.compareKeys(key, k[i + 1]) < 0 + Number(reverseIteration)
      )
        return await this.findLeaf(p[i + 1], key);
    }
    return await this.findLeaf(
      this.config.compareKeys(key, k[0]) < 0 + Number(reverseIteration) ? p[0] : p[p.length - 1],
      key,
    );
  }

  private async findPathToLeaf(node: Node, key?: Key, reverseIteration: boolean = false): Promise<Node[]> {
    if (await this.isLeaf(node)) return [node];
    const [p, k] = await this.internalGetContents(node);
    if (!key) return [node].concat(await this.findPathToLeaf(p[reverseIteration ? p.length - 1 : 0])); // find biggest/smallest value
    for (let i = 0; i < k.length - 1; i++) {
      if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
        return [node].concat(await this.findPathToLeaf(p[i + 1], key));
    }
    return [node].concat(
      await this.findPathToLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key),
    );
  }

  /* Inserting */
  private async leafInsert(pathToTarget: Node[], key: Key, value: Value) {
    const targetNode = pathToTarget.pop()!;
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget < 2) {
      return await this.leafInsertNonFull(targetNode, key, value);
    }
    const [newNode, minKeyInNewNode] = await this.leafInsertAndSplit(targetNode, key, value);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  private async internalInsert(pathToTarget: Node[], key: Key, childNode: Node) {
    const targetNode = pathToTarget.pop();
    if (!targetNode) {
      // Splitting root
      const newRoot = await this.file.alloc(BLOCK_SIZE);
      await this.internalWriteContents(newRoot, [await this.getRootNode(), childNode], [key]);
      await this.file.write(this.location, this.addressToBytes(newRoot));
      return;
    }

    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget < 2) {
      return await this.internalInsertNonFull(targetNode, key, childNode);
    }
    const [newNode, minKeyInNewNode] = await this.internalInsertAndSplit(targetNode, key, childNode);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  private async leafInsertNonFull(targetNode: Node, key: Key, value: Value) {
    const [p, k, n] = await this.leafGetContentsWithNew(targetNode, key, value);
    await this.leafWriteContents(targetNode, p, k, n);
  }

  private async internalInsertNonFull(targetNode: Node, key: Key, childNode: Node) {
    const [p, k] = await this.internalGetContentsWithNew(targetNode, key, childNode);
    await this.internalWriteContents(targetNode, p, k);
  }

  private async leafInsertAndSplit(node: Node, key: Key, value: Value): Promise<[Node, Key]> {
    const [p, k, n] = await this.leafGetContentsWithNew(node, key, value);
    const newNode = await this.file.alloc(BLOCK_SIZE);
    const halfWay = Math.floor(k.length / 2);
    await this.leafWriteContents(node, p.slice(0, halfWay), k.slice(0, halfWay), newNode);
    await this.leafWriteContents(newNode, p.slice(halfWay, p.length), k.slice(halfWay, k.length), n);
    return [newNode, k[halfWay]];
  }

  private async internalInsertAndSplit(node: Node, key: Key, childNode: Node): Promise<[Node, Key]> {
    const [p, k] = await this.internalGetContentsWithNew(node, key, childNode);
    const newNode = await this.file.alloc(BLOCK_SIZE);
    const halfWay = Math.floor(k.length / 2);
    await this.internalWriteContents(node, p.slice(0, halfWay + 1), k.slice(0, halfWay));
    await this.internalWriteContents(newNode, p.slice(halfWay + 1, p.length), k.slice(halfWay + 1, k.length));
    return [newNode, k[halfWay]];
  }

  private async leafGetContentsWithNew(targetNode: Node, key: Key, value: Value): Promise<[Value[], Key[], Node]> {
    const [p, k, n] = await this.leafGetContents(targetNode);
    // find position where key fits, insert content in same pos
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) <= 0) positionKey++;
    if (positionKey && !this.config.compareKeys(k[positionKey - 1], key)) throw new Error('Duplicate key.');
    k.splice(positionKey, 0, key);
    p.splice(positionKey, 0, value);
    return [p, k, n];
  }

  private async internalGetContentsWithNew(targetNode: Node, key: Key, childNode: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    // find position where key fits, insert node in pos+1
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) < 0) positionKey++;
    k.splice(positionKey, 0, key);
    p.splice(positionKey + 1, 0, childNode);
    return [p, k];
  }

  /* Removing */
  private async leafRemove(pathToTarget: Node[], key: Key) {
    const targetNode = pathToTarget.pop()!;
    const next = await this.next(key, targetNode);
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget > 1 || targetNode === (await this.getRootNode())) {
      await this.leafRemoveHalfFull(targetNode, key);
      if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
      return;
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode) {
      await this.leafRemoveAndRedistribute(targetNode, key, parentNode, giverNode);
      if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
      return;
    }

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.leafRemoveAndMerge(targetNode, mergeWith, key);
    if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
    await this.file.free(deletedNode, BLOCK_SIZE);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  private async internalRemove(pathToTarget: Node[], childToRemove: Node) {
    const targetNode = pathToTarget.pop()!;
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget > 1) {
      return await this.internalRemoveHalfFull(targetNode, childToRemove);
    }
    if (targetNode === (await this.getRootNode())) {
      return await this.rootRemoveEmpty(childToRemove);
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode) return await this.internalRemoveAndRedistribute(targetNode, childToRemove, parentNode, giverNode);

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.internalRemoveAndMerge(targetNode, mergeWith, parentNode, childToRemove);
    await this.file.free(deletedNode, BLOCK_SIZE);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  private async leafRemoveHalfFull(targetNode: Node, key: Key) {
    const [p, k, n] = await this.leafGetContentsWithoutRemoved(targetNode, key);
    await this.leafWriteContents(targetNode, p, k, n);
  }

  private async internalRemoveHalfFull(targetNode: Node, childToRemove: Node) {
    const [p, k] = await this.internalGetContentsWithoutRemoved(targetNode, childToRemove);
    await this.internalWriteContents(targetNode, p, k);
  }

  private async rootRemoveEmpty(childToRemove: Node) {
    const oldRoot = await this.getRootNode();
    const [p] = await this.internalGetContentsWithoutRemoved(oldRoot, childToRemove);
    const newRoot = p[0];
    await this.file.free(oldRoot, BLOCK_SIZE);
    await this.file.write(this.location, this.addressToBytes(newRoot));
  }

  private async leafRemoveAndRedistribute(targetNode: Node, keyToRemove: Key, parentNode: Node, giverNode: Node) {
    const [p, k, next] = await this.leafGetContents(targetNode);
    const idxToRemove = k.findIndex((x) => this.config.compareKeys(x, keyToRemove) === 0);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove, 1);
    const [giverP, giverK, giverNext] = await this.leafGetContents(giverNode);
    const [parentP, parentK] = await this.internalGetContents(parentNode);

    if (this.config.compareKeys(keyToRemove, giverK[0]) < 0) {
      // taking from right node
      k.push(giverK[0]);
      p.push(giverP[0]);
      giverK.splice(0, 1);
      giverP.splice(0, 1);
      parentK[parentP.indexOf(giverNode) - 1] = giverK[0];
    } else {
      // taking from left node
      parentK[parentP.indexOf(giverNode)] = giverK[giverK.length - 1];
      k.splice(0, 0, giverK[giverK.length - 1]);
      p.splice(0, 0, giverP[giverP.length - 1]);
      giverK.pop();
      giverP.pop();
    }

    await this.leafWriteContents(targetNode, p, k, next);
    await this.leafWriteContents(giverNode, giverP, giverK, giverNext);
    await this.internalWriteContents(parentNode, parentP, parentK);
  }

  private async internalRemoveAndRedistribute(
    targetNode: Node,
    childToRemove: Node,
    parentNode: Node,
    giverNode: Node,
  ) {
    const [p, k] = await this.internalGetContents(targetNode);
    const idxToRemove = p.indexOf(childToRemove);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove - 1, 1);
    const [giverP, giverK] = await this.internalGetContents(giverNode);
    const [parentP, parentK] = await this.internalGetContents(parentNode);

    if (parentP.indexOf(targetNode) < parentP.indexOf(giverNode)) {
      // taking from right node
      k.push(parentK[parentP.indexOf(giverNode) - 1]);
      p.push(giverP[0]);
      parentK[parentP.indexOf(giverNode) - 1] = giverK[0];
      giverK.splice(0, 1);
      giverP.splice(0, 1);
    } else {
      // taking from left node
      k.splice(0, 0, parentK[parentP.indexOf(giverNode)]);
      p.splice(0, 0, giverP[giverP.length - 1]);
      parentK[parentP.indexOf(giverNode)] = giverK[giverK.length - 1];
      giverK.pop();
      giverP.pop();
    }

    await this.internalWriteContents(targetNode, p, k);
    await this.internalWriteContents(giverNode, giverP, giverK);
    await this.internalWriteContents(parentNode, parentP, parentK);
  }

  private async leafRemoveAndMerge(nodeToRemoveFrom: Node, otherNode: Node, keyToRemove: Key): Promise<Node> {
    const [pRem, kRem, nRem] = await this.leafGetContentsWithoutRemoved(nodeToRemoveFrom, keyToRemove);
    const [pOther, kOther, nOther] = await this.leafGetContents(otherNode);

    const [target, deleted, p, k, n] =
      nRem === otherNode
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat(kOther), nOther] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat(kRem), nRem]; // merging rem into other

    await this.leafWriteContents(target, p, k, n);
    return deleted;
  }

  private async internalRemoveAndMerge(
    nodeToRemoveFrom: Node,
    otherNode: Node,
    parentNode: Node,
    childToRemove: Node,
  ): Promise<Node> {
    const [pRem, kRem] = await this.internalGetContentsWithoutRemoved(nodeToRemoveFrom, childToRemove);
    const [pOther, kOther] = await this.internalGetContents(otherNode);
    const [pParent, kParent] = await this.internalGetContents(parentNode);
    const remIndex = pParent.indexOf(nodeToRemoveFrom);
    const otherIndex = pParent.indexOf(otherNode);

    const [target, deleted, p, k] =
      remIndex < otherIndex
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat([kParent[remIndex]], kOther)] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat([kParent[remIndex - 1]], kRem)]; // merging rem into other

    await this.internalWriteContents(target, p, k);
    return deleted;
  }

  private async leafGetContentsWithoutRemoved(targetNode: Node, key: Key): Promise<[Value[], Key[], Node]> {
    const [p, k, n] = await this.leafGetContents(targetNode);
    const idx = k.findIndex((x) => this.config.compareKeys(x, key) === 0);
    if (idx === -1) throw Error('Trying to remove inexistant key.');
    p.splice(idx, 1);
    k.splice(idx, 1);
    return [p, k, n];
  }

  private async internalGetContentsWithoutRemoved(targetNode: Node, childToRemove: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    const idx = p.indexOf(childToRemove);
    p.splice(idx, 1);
    k.splice(idx - 1, 1);
    return [p, k];
  }

  private async replaceKeyInPath(pathToTarget: Node[], oldKey: Key, newKey: Key) {
    for (const node of pathToTarget.toReversed()) {
      const [p, k] = await this.internalGetContents(node);
      const idx = k.findIndex((x) => this.config.compareKeys(x, oldKey) === 0);
      if (idx === -1) continue;
      k.splice(idx, 1, newKey);
      await this.internalWriteContents(node, p, k);
      return;
    }
  }

  private async redistributionSource(targetNode: Node, parentNode: Node): Promise<Node | undefined> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    let leftSibling = idxTarget - 1 >= 0 && p.at(idxTarget - 1);
    let numKeysLeft = 0;
    if (leftSibling) {
      numKeysLeft = await this.numberOfKeys(leftSibling);
      if (numKeysLeft < 2) leftSibling = undefined;
    }

    let rightSibling = p.at(idxTarget + 1);
    let numKeysRight = 0;
    if (rightSibling) {
      numKeysRight = await this.numberOfKeys(rightSibling);
      if (numKeysRight < 2 || numKeysLeft >= numKeysRight) rightSibling = undefined;
    }

    return leftSibling || rightSibling;
  }

  private async mergeCompanion(targetNode: Node, parentNode: Node): Promise<Node> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    const leftSibling = idxTarget - 1 >= 0 && p.at(idxTarget - 1);
    const numKeysLeft = leftSibling && (await this.numberOfKeys(leftSibling));

    const rightSibling = p.at(idxTarget + 1);
    const numKeysRight = rightSibling && (await this.numberOfKeys(rightSibling));

    if (!numKeysLeft) return rightSibling!;
    if (!numKeysRight) return leftSibling;
    return numKeysLeft < numKeysRight ? leftSibling : rightSibling;
  }
}

export class BTree<Key, Value> extends TwoThreeBTree<Key, Value> {}
