// @author Petar Vitorac
// @date 2025-03-04

import { BLOCK_SIZE, type BlockFile, type VirtualAddress } from './freeblockfile.mjs';
import type { ByteString } from './bytestring.mjs';
import assert from 'node:assert';

function addressToBytes(node: Node): ByteString {
  const b = Buffer.alloc(8);
  b.writeDoubleLE(node);
  return b as ByteString;
}

function bytesToAddress(startBuffer: ByteString): [Node, number] {
  return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
}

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
   * Returns whether the tree is empty.
   */
  isEmpty(): Promise<boolean>;

  /**
   * Frees the memory allocated for the BTree.
   * The BTree should be empty when calling this method.
   * Note that the location block is not freed, only the BTree internals.
   */
  free(): Promise<void>;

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
   * @param inclusive Whether the comparator should be inclusive, i.e. whether an element with key = the given one, should be returned
   * @returns [found key, found value, hint for next call to next]
   */
  next(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined>;

  /**
   * Gets the key-value pair whose key is the biggest key in the btree
   * that is smaller than the given key.
   * If given a hint (i.e. what Node the previous call to prev returned), it will be faster (constant time).
   *
   * @param key The exclusive upper bound on the search (if not given, no upper bound).
   * @param hint The hint returned by the previous call to prev.
   * @param inclusive Whether the comparator should be inclusive, i.e. whether an element with key = the given one, should be returned
   * @returns [found key, found value, hint for next call to next]
   */
  prev(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined>;

  /**
   * Returns a visual representation of the BTree.
   */
  visualize(): Promise<string>;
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

  async isEmpty(): Promise<boolean> {
    return await new Promise((resolve) => resolve(this.mockStorage.length === 0));
  }

  async free(): Promise<void> {
    return await new Promise((resolve) => resolve());
  }

  async insert(key: Key, value: Value): Promise<void> {
    if (this.mockStorage.filter((kv) => kv[0] === key).length) throw new Error('key already present');
    this.mockStorage.push([key, value]);
    this.mockStorage.sort((a, b) => this.config.compareKeys(a[0], b[0]));
    return await new Promise((resolve) => resolve());
  }

  async remove(key: Key): Promise<void> {
    const oldLength = this.mockStorage.length;
    this.mockStorage = this.mockStorage.filter((kv) => this.config.compareKeys(kv[0], key) !== 0);
    if (oldLength === this.mockStorage.length) throw Error('Trying to remove inexistant key.');
    return await new Promise((resolve) => resolve());
  }

  async get(key: Key): Promise<Value | undefined> {
    const result = this.mockStorage.filter((kv) => this.config.compareKeys(kv[0], key) === 0)[0]?.[1];
    return await new Promise((resolve) => resolve(result));
  }

  async next(key?: Key, _hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    if (key === undefined) {
      const result = this.mockStorage[0];
      return await new Promise((resolve) => resolve(result && [result[0], result[1], 0]));
    }
    let pos = -1;
    for (let i = 0; i < this.mockStorage.length; i++) {
      if (
        inclusive
          ? this.config.compareKeys(this.mockStorage[i][0], key) >= 0
          : this.config.compareKeys(this.mockStorage[i][0], key) > 0
      ) {
        pos = i;
        break;
      }
    }
    const result = this.mockStorage[pos];
    return await new Promise((resolve) => resolve(result && [result[0], result[1], 0]));
  }

  async prev(key?: Key, _hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    if (key === undefined) {
      const result = this.mockStorage[this.mockStorage.length - 1];
      return await new Promise((resolve) => resolve(result && [result[0], result[1], 0]));
    }
    let pos = -1;
    for (let i = this.mockStorage.length - 1; i >= 0; i--) {
      if (
        inclusive
          ? this.config.compareKeys(this.mockStorage[i][0], key) <= 0
          : this.config.compareKeys(this.mockStorage[i][0], key) < 0
      ) {
        pos = i;
        break;
      }
    }
    const result = this.mockStorage[pos];
    return await new Promise((resolve) => resolve(result && [result[0], result[1], 0]));
  }

  async visualize(): Promise<string> {
    return await new Promise((resolve) => resolve(this.mockStorage.toString()));
  }
}

type Node = VirtualAddress;
type NodeRepresentation<Key> = (Key | NodeRepresentation<Key>)[];

export class TwoThreeBTree<Key, Value> implements BTreeInterface<Key, Value> {
  /**
   * @param config BTreeConfig for this BTree
   * @param file The file where the btree is stored
   * @param location Where in the file the pointer to the root node should be stored.
   */
  constructor(
    private config: BTreeConfig<Key, Value>,
    private file: BlockFile,
    private location: VirtualAddress,
  ) {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async isEmpty(): Promise<boolean> {
    return (await this.numberOfKeys(await this.getRootNode())) === 0;
  }

  async free(): Promise<void> {
    await this.file.free(await this.getRootNode());
    await this.file.write(this.location, this.addressToBytes(0));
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

  async next(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key));
    const [values, keys, nextNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching first value
      if (keys.length) return [keys[0], values[0], keys.length > 1 ? leafNode : nextNode];
      else return undefined; // empty tree
    }
    const idx = keys.findIndex((x) =>
      inclusive ? this.config.compareKeys(key, x) <= 0 : this.config.compareKeys(key, x) < 0,
    );
    if (idx === -1) {
      if (!nextNode) return undefined; // reached the end
      const [nextValues, nextKeys, nextNextNode] = await this.leafGetContents(nextNode);
      return [nextKeys[0], nextValues[0], nextKeys.length > 1 ? nextNode : nextNextNode]; // in next node
    }
    return [keys[idx], values[idx], idx < keys.length - 1 ? leafNode : nextNode];
  }

  async prev(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key, !inclusive));
    const [values, keys, _, prevNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching last value
      if (keys.length) return [keys[keys.length - 1], values[values.length - 1], keys.length > 1 ? leafNode : prevNode];
      else return undefined; // emtpy tree
    }
    const idx = keys
      .toReversed()
      .findIndex((x) => (inclusive ? this.config.compareKeys(key, x) >= 0 : this.config.compareKeys(key, x) > 0));
    if (idx === -1) {
      if (!prevNode) return undefined; // reached the end
      const [prevValues, prevKeys, _, prevPrevNode] = await this.leafGetContents(prevNode);
      return [prevKeys.at(-1)!, prevValues.at(-1)!, prevKeys.length > 1 ? prevNode : prevPrevNode]; // in prev node
    }
    return [keys.at(-1 - idx)!, values.at(-1 - idx)!, idx < keys.length - 1 ? leafNode : prevNode];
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
      result = await this.file.alloc();
      await this.file.write(this.location, this.addressToBytes(result));
    }
    return result;
  }

  private addressToBytes(node: Node): ByteString {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(node);
    return b as ByteString;
  }

  private bytesToAddress(startBuffer: ByteString): [Node, number] {
    return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
  }

  /*
   * NODE METADATA
   *
   * First byte: 0 if leaf, 1 if interior
   * Second byte: number of keys that follow
   * From 3rd byte: data
   */

  private async isLeaf(node: Node): Promise<boolean> {
    return (await this.file.read(node, 1))[0] === 0;
  }

  private async numberOfKeys(node: Node): Promise<number> {
    return (await this.file.read(node, 2))[1];
  }

  /* GETTING CONTENTS
   *
   * Leaf node: repeating (Value, Key), followed with pointer to the next and previous leaf
   * Internal node:  Succession of child pointer and key, starting and ending with child pointer.
   *
   * The array of values/pointer is often referred to as p.
   * The array of keys is often referred to as k.
   *
   * For more information: see https://en.wikipedia.org/wiki/B%2B_tree
   */

  /**
   * @param
   * @returns [values, keys, pointer to the next leaf, pointer to previous leaf] (values and keys are the same length)
   */
  private async leafGetContents(node: Node): Promise<[Value[], Key[], Node, Node]> {
    const nK = await this.numberOfKeys(node);
    if (nK === 0) return [[], [], 0, 0]; // empty root
    const resultP = new Array<Value>(nK);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.config.bytesToValue(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    const next = this.bytesToAddress(nodeBuffer);
    nodeBuffer = nodeBuffer.subarray(next[1]);
    return [resultP, resultK, next[0], this.bytesToAddress(nodeBuffer)[0]];
  }

  /**
   * @param node An internal node
   * @returns [pointers to children, keys] (pointers has one more element than keys)
   */
  private async internalGetContents(node: Node): Promise<[Node[], Key[]]> {
    const nK = await this.numberOfKeys(node);
    const resultP = new Array<Node>(nK + 1);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.bytesToAddress(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    [resultP[nK]] = this.bytesToAddress(nodeBuffer);
    return [resultP, resultK];
  }

  /* WRITING CONTENTS */

  /**
   * @param targetNode Leaf node to write to.
   * @param p Values (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param next Pointer to the next leaf.
   * @param prev Pointer to the previous leaf
   */
  private async leafWriteContents(targetNode: Node, p: Value[], k: Key[], next: Node, prev: Node) {
    const toWrite = new Array<ByteString>(2 * p.length + 3);

    const metadata = Buffer.alloc(2);
    metadata[0] = 0;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.config.valueToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    toWrite[2 * p.length + 1] = this.addressToBytes(next);
    toWrite[2 * p.length + 2] = this.addressToBytes(prev);

    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
  }

  /**
   * @param targetNode Internal node to write to.
   * @param p Pointers to child nodes (should have one element more than p).
   * @param k Keys (should have one element less than p).
   */
  private async internalWriteContents(targetNode: Node, p: Node[], k: Key[]) {
    const toWrite = new Array<ByteString>(2 * k.length + 2);

    const metadata = Buffer.alloc(2);
    metadata[0] = 1;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < k.length; i++) {
      toWrite[2 * i + 1] = this.addressToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }
    toWrite[2 * k.length + 1] = this.addressToBytes(p[p.length - 1]);

    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
  }

  /* FINDING */

  /**
   * @returns The leaf node where the given key should exist.
   * @param reverseIteration Set to true if calling from the context of prev. If true, will return the leaf node where the previous key should exist instead.
   */
  private async findLeaf(node: Node, key?: Key, reverseIteration: boolean = false): Promise<Node> {
    if (await this.isLeaf(node)) return node;
    const [p, k] = await this.internalGetContents(node);
    if (key === undefined)
      return await this.findLeaf(p[reverseIteration ? p.length - 1 : 0], undefined, reverseIteration); // find smallest (resp. biggest) value
    for (let i = 0; i < k.length - 1; i++) {
      if (reverseIteration) {
        if (this.config.compareKeys(k[i], key) < 0 && this.config.compareKeys(key, k[i + 1]) <= 0)
          return await this.findLeaf(p[i + 1], key, true);
      } else {
        if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
          return await this.findLeaf(p[i + 1], key);
      }
    }
    if (reverseIteration) {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) <= 0 ? p[0] : p[p.length - 1], key, true);
    } else {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key);
    }
  }

  /**
   * @returns The succession of nodes to the leaf where the given key should exist.
   */
  private async findPathToLeaf(node: Node, key: Key): Promise<Node[]> {
    if (await this.isLeaf(node)) return [node];
    const [p, k] = await this.internalGetContents(node);
    for (let i = 0; i < k.length - 1; i++) {
      if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
        return [node].concat(await this.findPathToLeaf(p[i + 1], key));
    }
    return [node].concat(
      await this.findPathToLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key),
    );
  }

  /* INSERTING */

  /**
   * Insert a key-value pair in a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be inserted.
   * @param value The value that should be inserted.
   */
  private async leafInsert(pathToTarget: Node[], key: Key, value: Value) {
    const targetNode = pathToTarget.pop()!;
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget < 2) {
      return await this.leafInsertNonFull(targetNode, key, value);
    }
    const [newNode, minKeyInNewNode] = await this.leafInsertAndSplit(targetNode, key, value);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-pointer pair in an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the internal node (including the internal node).
   * @param key The key that should be inserted.
   * @param childNode The pointer to the child that should be inserted.
   */
  private async internalInsert(pathToTarget: Node[], key: Key, childNode: Node) {
    const targetNode = pathToTarget.pop();
    if (!targetNode) {
      // Splitting root
      const newRoot = await this.file.alloc();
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

  /**
   * Insert a key-value pair in a leaf, given that the node is not full.
   */
  private async leafInsertNonFull(targetNode: Node, key: Key, value: Value) {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(targetNode, key, value);
    await this.leafWriteContents(targetNode, p, k, n, prev);
  }

  /**
   * Insert a key-pointer pair in an internal node, given that the node is not full.
   */
  private async internalInsertNonFull(targetNode: Node, key: Key, childNode: Node) {
    const [p, k] = await this.internalGetContentsWithNew(targetNode, key, childNode);
    await this.internalWriteContents(targetNode, p, k);
  }

  /**
   * Insert a key-value pair in a leaf and split it into 2 leaves.
   *
   * @returns The newly created leaf node.
   */
  private async leafInsertAndSplit(node: Node, key: Key, value: Value): Promise<[Node, Key]> {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(node, key, value);
    const newNode = await this.file.alloc();
    const halfWay = Math.floor(k.length / 2);
    await this.leafWriteContents(node, p.slice(0, halfWay), k.slice(0, halfWay), newNode, prev);
    await this.leafWriteContents(newNode, p.slice(halfWay, p.length), k.slice(halfWay, k.length), n, node);

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, newNode);
    }

    return [newNode, k[halfWay]];
  }

  /**
   * Insert a key-pointer pair in an internal node and split the node in 2 nodes.
   *
   * @returns The newly created internal node.
   */
  private async internalInsertAndSplit(node: Node, key: Key, childNode: Node): Promise<[Node, Key]> {
    const [p, k] = await this.internalGetContentsWithNew(node, key, childNode);
    const newNode = await this.file.alloc();
    const halfWay = Math.floor(k.length / 2);
    await this.internalWriteContents(node, p.slice(0, halfWay + 1), k.slice(0, halfWay));
    await this.internalWriteContents(newNode, p.slice(halfWay + 1, p.length), k.slice(halfWay + 1, k.length));
    return [newNode, k[halfWay]];
  }

  /**
   * @returns The contents of a leaf, with a new key-value pair inserted in the correct place (without writing back).
   */
  private async leafGetContentsWithNew(
    targetNode: Node,
    key: Key,
    value: Value,
  ): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    // find position where key fits, insert content in same pos
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) <= 0) positionKey++;
    if (positionKey && !this.config.compareKeys(k[positionKey - 1], key)) throw new Error('Duplicate key.');
    k.splice(positionKey, 0, key);
    p.splice(positionKey, 0, value);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, with a new key-pointer pair inserted in the correct place (without writing back).
   */
  private async internalGetContentsWithNew(targetNode: Node, key: Key, childNode: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    // find position where key fits, insert node in pos+1
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) < 0) positionKey++;
    k.splice(positionKey, 0, key);
    p.splice(positionKey + 1, 0, childNode);
    return [p, k];
  }

  /* REMOVING */

  /**
   * Remove a key-value pair from a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be removed.
   */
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
      if (next) await this.replaceKeyInPath(pathToTarget, key, (await this.leafGetContents(targetNode))[1][0]); // fix keys in path
      return;
    }

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.leafRemoveAndMerge(targetNode, mergeWith, key);
    if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-pointer pair from an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the inernal node (including the internal node).
   * @param childToRemove The pointer that should be removed.
   */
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
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-value pair from an leaf node, given that it is at least half-full.
   *
   * @param key The key that should be removed.
   */
  private async leafRemoveHalfFull(targetNode: Node, key: Key) {
    const [p, k, n, prev] = await this.leafGetContentsWithoutRemoved(targetNode, key);
    await this.leafWriteContents(targetNode, p, k, n, prev);
  }

  /**
   * Remove a key-pointer pair from an internal node, given that it is at least half-full.
   *
   * @param childToRemove The pointer that should be removed.
   */
  private async internalRemoveHalfFull(targetNode: Node, childToRemove: Node) {
    const [p, k] = await this.internalGetContentsWithoutRemoved(targetNode, childToRemove);
    await this.internalWriteContents(targetNode, p, k);
  }

  /**
   * Remove a key-pointer pair from the root, given that the root will become empty after this removal, and replace the root.
   *
   * @param childToRemove The pointer that should be removed
   */
  private async rootRemoveEmpty(childToRemove: Node) {
    const oldRoot = await this.getRootNode();
    const [p] = await this.internalGetContentsWithoutRemoved(oldRoot, childToRemove);
    const newRoot = p[0];
    await this.file.free(oldRoot);
    await this.file.write(this.location, this.addressToBytes(newRoot));
  }

  /**
   * Remove a key-value pair from a leaf, and redistribute contents from a neighboring leaf
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-value pair should be removed.
   * @param keyToRemove The key that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring leaf that is giving contents to targetNode (its parent should also be parentNode).
   */
  private async leafRemoveAndRedistribute(targetNode: Node, keyToRemove: Key, parentNode: Node, giverNode: Node) {
    const [p, k, next, prev] = await this.leafGetContents(targetNode);
    const idxToRemove = k.findIndex((x) => this.config.compareKeys(x, keyToRemove) === 0);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove, 1);
    const [giverP, giverK, giverNext, giverPrev] = await this.leafGetContents(giverNode);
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

    await this.leafWriteContents(targetNode, p, k, next, prev);
    await this.leafWriteContents(giverNode, giverP, giverK, giverNext, giverPrev);
    await this.internalWriteContents(parentNode, parentP, parentK);
  }

  /**
   * Remove a key-pointer pair from an internal node, and redistribute contents from a neighboring node
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-pointer pair should be removed.
   * @param childToRemove The pointer that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring node that is giving contents to targetNode (its parent should also be parentNode).
   */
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

  /**
   * Remove a key-value pair from a leaf node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param keyToRemove The key to remove.
   * @returns The deleted leaf.
   */
  private async leafRemoveAndMerge(nodeToRemoveFrom: Node, otherNode: Node, keyToRemove: Key): Promise<Node> {
    const [pRem, kRem, nRem, prevRem] = await this.leafGetContentsWithoutRemoved(nodeToRemoveFrom, keyToRemove);
    const [pOther, kOther, nOther, prevOther] = await this.leafGetContents(otherNode);

    const [target, deleted, p, k, n, prev] =
      nRem === otherNode
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat(kOther), nOther, prevRem] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat(kRem), nRem, prevOther]; // merging rem into other

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, target);
    }

    await this.leafWriteContents(target, p, k, n, prev);
    return deleted;
  }

  /**
   * Remove a key-pointer pair from an internal node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param parentNode The parent node of nodeToRemoveFrom and otherNode
   * @param childToRemove The pointer to remove.
   * @returns The deleted leaf.
   */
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

  /**
   * @returns The contents of a leaf, without a key-value pair (without writing back).
   *
   * @param key The key of the key-value pair that shouldn't appear in the result.
   */
  private async leafGetContentsWithoutRemoved(targetNode: Node, key: Key): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    const idx = k.findIndex((x) => this.config.compareKeys(x, key) === 0);
    if (idx === -1) throw Error('Trying to remove inexistant key.');
    p.splice(idx, 1);
    k.splice(idx, 1);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, without a key-pointer pair (without writing back).
   *
   * @param childToRemove The pointer of the key-pointer pair that shouldn't appear in the result.
   */
  private async internalGetContentsWithoutRemoved(targetNode: Node, childToRemove: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    const idx = p.indexOf(childToRemove);
    p.splice(idx, 1);
    k.splice(idx - 1, 1);
    return [p, k];
  }

  /**
   * Replace the mention of oldKey by newKey in the given succession of nodes (and write back).
   *
   * @param pathToTarget The path to the leaf node (excluding the leaf node itself)
   */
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

  /**
   * @returns The sibling node that can give contents to targetNode, if any.
   */
  private async redistributionSource(targetNode: Node, parentNode: Node): Promise<Node | undefined> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    let leftSibling = idxTarget - 1 >= 0 ? p.at(idxTarget - 1) : undefined;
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

    return rightSibling || leftSibling;
  }

  /**
   * @returns The sibling node that can merge with targetNode
   */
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

export class BPlusTree<Key, Value> implements BTreeInterface<Key, Value> {
  /**
   * @param config BTreeConfig for this BTree
   * @param file The file where the btree is stored
   * @param location Where in the file the pointer to the root node should be stored.
   * @param k The parameter k of the B+ Tree
   */
  constructor(
    private config: BTreeConfig<Key, Value>,
    private file: BlockFile,
    private location: VirtualAddress,
    private k: number = 4,
  ) {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async isEmpty(): Promise<boolean> {
    return (await this.numberOfKeys(await this.getRootNode())) === 0;
  }

  async free(): Promise<void> {
    await this.file.free(await this.getRootNode());
    await this.file.write(this.location, this.addressToBytes(0));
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

  async next(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key));
    const [values, keys, nextNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching first value
      if (keys.length) return [keys[0], values[0], keys.length > 1 ? leafNode : nextNode];
      else return undefined; // empty tree
    }
    const idx = keys.findIndex((x) =>
      inclusive ? this.config.compareKeys(key, x) <= 0 : this.config.compareKeys(key, x) < 0,
    );
    if (idx === -1) {
      if (!nextNode) return undefined; // reached the end
      const [nextValues, nextKeys, nextNextNode] = await this.leafGetContents(nextNode);
      return [nextKeys[0], nextValues[0], nextKeys.length > 1 ? nextNode : nextNextNode]; // in next node
    }
    return [keys[idx], values[idx], idx < keys.length - 1 ? leafNode : nextNode];
  }

  async prev(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key, !inclusive));
    const [values, keys, _, prevNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching last value
      if (keys.length) return [keys[keys.length - 1], values[values.length - 1], keys.length > 1 ? leafNode : prevNode];
      else return undefined; // emtpy tree
    }
    const idx = keys
      .toReversed()
      .findIndex((x) => (inclusive ? this.config.compareKeys(key, x) >= 0 : this.config.compareKeys(key, x) > 0));
    if (idx === -1) {
      if (!prevNode) return undefined; // reached the end
      const [prevValues, prevKeys, _, prevPrevNode] = await this.leafGetContents(prevNode);
      return [prevKeys.at(-1)!, prevValues.at(-1)!, prevKeys.length > 1 ? prevNode : prevPrevNode]; // in prev node
    }
    return [keys.at(-1 - idx)!, values.at(-1 - idx)!, idx < keys.length - 1 ? leafNode : prevNode];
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
      result = await this.file.alloc();
      await this.file.write(this.location, this.addressToBytes(result));
    }
    return result;
  }

  private addressToBytes(node: Node): ByteString {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(node);
    return b as ByteString;
  }

  private bytesToAddress(startBuffer: ByteString): [Node, number] {
    return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
  }

  /*
   * NODE METADATA
   *
   * First byte: 0 if leaf, 1 if interior
   * Second byte: number of keys that follow
   * From 3rd byte: data
   */

  private async isLeaf(node: Node): Promise<boolean> {
    return (await this.file.read(node, 1))[0] === 0;
  }

  private async numberOfKeys(node: Node): Promise<number> {
    return (await this.file.read(node, 2))[1];
  }

  /* GETTING CONTENTS
   *
   * Leaf node: repeating (Value, Key), followed with pointer to the next and previous leaf
   * Internal node:  Succession of child pointer and key, starting and ending with child pointer.
   *
   * The array of values/pointer is often referred to as p.
   * The array of keys is often referred to as k.
   *
   * For more information: see https://en.wikipedia.org/wiki/B%2B_tree
   */

  /**
   * @param
   * @returns [values, keys, pointer to the next leaf] (values and keys are the same length)
   */
  private async leafGetContents(node: Node): Promise<[Value[], Key[], Node, Node]> {
    const nK = await this.numberOfKeys(node);
    if (nK === 0) return [[], [], 0, 0]; // empty root
    const resultP = new Array<Value>(nK);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.config.bytesToValue(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    const next = this.bytesToAddress(nodeBuffer);
    nodeBuffer = nodeBuffer.subarray(next[1]);
    return [resultP, resultK, next[0], this.bytesToAddress(nodeBuffer)[0]];
  }

  /**
   * @param node An internal node
   * @returns [pointers to children, keys] (pointers has one more element than keys)
   */
  private async internalGetContents(node: Node): Promise<[Node[], Key[]]> {
    const nK = await this.numberOfKeys(node);
    const resultP = new Array<Node>(nK + 1);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 2, BLOCK_SIZE - 2);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.bytesToAddress(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    [resultP[nK]] = this.bytesToAddress(nodeBuffer);
    return [resultP, resultK];
  }

  /* WRITING CONTENTS */

  /**
   * @param targetNode Leaf node to write to.
   * @param p Values (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param next Pointer to the next leaf.
   * @param prev Pointer to the previous leaf
   */
  private async leafWriteContents(targetNode: Node, p: Value[], k: Key[], next: Node, prev: Node) {
    const toWrite = new Array<ByteString>(2 * p.length + 3);

    const metadata = Buffer.alloc(2);
    metadata[0] = 0;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.config.valueToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    toWrite[2 * p.length + 1] = this.addressToBytes(next);
    toWrite[2 * p.length + 2] = this.addressToBytes(prev);
    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
  }

  /**
   * @param targetNode Internal node to write to.
   * @param p Pointers to child nodes (should have one element more than p).
   * @param k Keys (should have one element less than p).
   */
  private async internalWriteContents(targetNode: Node, p: Node[], k: Key[]) {
    const toWrite = new Array<ByteString>(2 * k.length + 2);

    const metadata = Buffer.alloc(2);
    metadata[0] = 1;
    metadata[1] = k.length;
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < k.length; i++) {
      toWrite[2 * i + 1] = this.addressToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }
    toWrite[2 * k.length + 1] = this.addressToBytes(p[p.length - 1]);

    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
  }

  /* FINDING */

  /**
   * @returns The leaf node where the given key should exist.
   * @param reverseIteration Set to true if calling from the context of prev. If true, will return the leaf node where the previous key should exist instead.
   */
  private async findLeaf(node: Node, key?: Key, reverseIteration: boolean = false): Promise<Node> {
    if (await this.isLeaf(node)) return node;
    const [p, k] = await this.internalGetContents(node);
    if (key === undefined)
      return await this.findLeaf(p[reverseIteration ? p.length - 1 : 0], undefined, reverseIteration); // find smallest (resp. biggest) value
    for (let i = 0; i < k.length - 1; i++) {
      if (reverseIteration) {
        if (this.config.compareKeys(k[i], key) < 0 && this.config.compareKeys(key, k[i + 1]) <= 0)
          return await this.findLeaf(p[i + 1], key, true);
      } else {
        if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
          return await this.findLeaf(p[i + 1], key);
      }
    }
    if (reverseIteration) {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) <= 0 ? p[0] : p[p.length - 1], key, true);
    } else {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key);
    }
  }

  /**
   * @returns The succession of nodes to the leaf where the given key should exist.
   */
  private async findPathToLeaf(node: Node, key: Key): Promise<Node[]> {
    if (await this.isLeaf(node)) return [node];
    const [p, k] = await this.internalGetContents(node);
    for (let i = 0; i < k.length - 1; i++) {
      if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
        return [node].concat(await this.findPathToLeaf(p[i + 1], key));
    }
    return [node].concat(
      await this.findPathToLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key),
    );
  }

  /* INSERTING */

  /**
   * Insert a key-value pair in a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be inserted.
   * @param value The value that should be inserted.
   */
  private async leafInsert(pathToTarget: Node[], key: Key, value: Value) {
    const targetNode = pathToTarget.pop()!;
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget < this.k) {
      return await this.leafInsertNonFull(targetNode, key, value);
    }
    const [newNode, minKeyInNewNode] = await this.leafInsertAndSplit(targetNode, key, value);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-pointer pair in an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the internal node (including the internal node).
   * @param key The key that should be inserted.
   * @param childNode The pointer to the child that should be inserted.
   */
  private async internalInsert(pathToTarget: Node[], key: Key, childNode: Node) {
    const targetNode = pathToTarget.pop();
    if (!targetNode) {
      // Splitting root
      const newRoot = await this.file.alloc();
      await this.internalWriteContents(newRoot, [await this.getRootNode(), childNode], [key]);
      await this.file.write(this.location, this.addressToBytes(newRoot));
      return;
    }

    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget < this.k) {
      return await this.internalInsertNonFull(targetNode, key, childNode);
    }
    const [newNode, minKeyInNewNode] = await this.internalInsertAndSplit(targetNode, key, childNode);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-value pair in a leaf, given that the node is not full.
   */
  private async leafInsertNonFull(targetNode: Node, key: Key, value: Value) {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(targetNode, key, value);
    await this.leafWriteContents(targetNode, p, k, n, prev);
  }

  /**
   * Insert a key-pointer pair in an internal node, given that the node is not full.
   */
  private async internalInsertNonFull(targetNode: Node, key: Key, childNode: Node) {
    const [p, k] = await this.internalGetContentsWithNew(targetNode, key, childNode);
    await this.internalWriteContents(targetNode, p, k);
  }

  /**
   * Insert a key-value pair in a leaf and split it into 2 leaves.
   *
   * @returns The newly created leaf node.
   */
  private async leafInsertAndSplit(node: Node, key: Key, value: Value): Promise<[Node, Key]> {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(node, key, value);
    const newNode = await this.file.alloc();
    const halfWay = Math.floor(k.length / 2);
    await this.leafWriteContents(node, p.slice(0, halfWay), k.slice(0, halfWay), newNode, prev);
    await this.leafWriteContents(newNode, p.slice(halfWay, p.length), k.slice(halfWay, k.length), n, node);

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, newNode);
    }

    return [newNode, k[halfWay]];
  }

  /**
   * Insert a key-pointer pair in an internal node and split the node in 2 nodes.
   *
   * @returns The newly created internal node.
   */
  private async internalInsertAndSplit(node: Node, key: Key, childNode: Node): Promise<[Node, Key]> {
    const [p, k] = await this.internalGetContentsWithNew(node, key, childNode);
    const newNode = await this.file.alloc();
    const halfWay = Math.floor(k.length / 2);
    await this.internalWriteContents(node, p.slice(0, halfWay + 1), k.slice(0, halfWay));
    await this.internalWriteContents(newNode, p.slice(halfWay + 1, p.length), k.slice(halfWay + 1, k.length));
    return [newNode, k[halfWay]];
  }

  /**
   * @returns The contents of a leaf, with a new key-value pair inserted in the correct place (without writing back).
   */
  private async leafGetContentsWithNew(
    targetNode: Node,
    key: Key,
    value: Value,
  ): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    // find position where key fits, insert content in same pos
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) <= 0) positionKey++;
    if (positionKey && !this.config.compareKeys(k[positionKey - 1], key)) throw new Error('Duplicate key.');
    k.splice(positionKey, 0, key);
    p.splice(positionKey, 0, value);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, with a new key-pointer pair inserted in the correct place (without writing back).
   */
  private async internalGetContentsWithNew(targetNode: Node, key: Key, childNode: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    // find position where key fits, insert node in pos+1
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) < 0) positionKey++;
    k.splice(positionKey, 0, key);
    p.splice(positionKey + 1, 0, childNode);
    return [p, k];
  }

  /* REMOVING */

  /**
   * Remove a key-value pair from a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be removed.
   */
  private async leafRemove(pathToTarget: Node[], key: Key) {
    const targetNode = pathToTarget.pop()!;
    const next = await this.next(key, targetNode);
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (numElementsInTarget > Math.floor(this.k / 2) || targetNode === (await this.getRootNode())) {
      await this.leafRemoveHalfFull(targetNode, key);
      if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
      return;
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode) {
      await this.leafRemoveAndRedistribute(targetNode, key, parentNode, giverNode);
      if (next) await this.replaceKeyInPath(pathToTarget, key, (await this.leafGetContents(targetNode))[1][0]); // fix keys in path
      return;
    }

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.leafRemoveAndMerge(targetNode, mergeWith, key);
    if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-pointer pair from an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the inernal node (including the internal node).
   * @param childToRemove The pointer that should be removed.
   */
  private async internalRemove(pathToTarget: Node[], childToRemove: Node) {
    const targetNode = pathToTarget.pop()!;
    const numElementsInTarget = await this.numberOfKeys(targetNode);
    if (
      numElementsInTarget > Math.floor(this.k / 2) ||
      (targetNode === (await this.getRootNode()) && numElementsInTarget > 1)
    ) {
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
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-value pair from an leaf node, given that it is at least half-full.
   *
   * @param key The key that should be removed.
   */
  private async leafRemoveHalfFull(targetNode: Node, key: Key) {
    const [p, k, n, prev] = await this.leafGetContentsWithoutRemoved(targetNode, key);
    await this.leafWriteContents(targetNode, p, k, n, prev);
  }

  /**
   * Remove a key-pointer pair from an internal node, given that it is at least half-full.
   *
   * @param childToRemove The pointer that should be removed.
   */
  private async internalRemoveHalfFull(targetNode: Node, childToRemove: Node) {
    const [p, k] = await this.internalGetContentsWithoutRemoved(targetNode, childToRemove);
    await this.internalWriteContents(targetNode, p, k);
  }

  /**
   * Remove a key-pointer pair from the root, given that the root will become empty after this removal, and replace the root.
   *
   * @param childToRemove The pointer that should be removed
   */
  private async rootRemoveEmpty(childToRemove: Node) {
    const oldRoot = await this.getRootNode();
    const [p] = await this.internalGetContentsWithoutRemoved(oldRoot, childToRemove);
    const newRoot = p[0];
    await this.file.free(oldRoot);
    await this.file.write(this.location, this.addressToBytes(newRoot));
  }

  /**
   * Remove a key-value pair from a leaf, and redistribute contents from a neighboring leaf
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-value pair should be removed.
   * @param keyToRemove The key that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring leaf that is giving contents to targetNode (its parent should also be parentNode).
   */
  private async leafRemoveAndRedistribute(targetNode: Node, keyToRemove: Key, parentNode: Node, giverNode: Node) {
    const [p, k, next, prev] = await this.leafGetContents(targetNode);
    const idxToRemove = k.findIndex((x) => this.config.compareKeys(x, keyToRemove) === 0);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove, 1);
    const [giverP, giverK, giverNext, giverPrev] = await this.leafGetContents(giverNode);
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

    await this.leafWriteContents(targetNode, p, k, next, prev);
    await this.leafWriteContents(giverNode, giverP, giverK, giverNext, giverPrev);
    await this.internalWriteContents(parentNode, parentP, parentK);
  }

  /**
   * Remove a key-pointer pair from an internal node, and redistribute contents from a neighboring node
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-pointer pair should be removed.
   * @param childToRemove The pointer that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring node that is giving contents to targetNode (its parent should also be parentNode).
   */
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

  /**
   * Remove a key-value pair from a leaf node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param keyToRemove The key to remove.
   * @returns The deleted leaf.
   */
  private async leafRemoveAndMerge(nodeToRemoveFrom: Node, otherNode: Node, keyToRemove: Key): Promise<Node> {
    const [pRem, kRem, nRem, prevRem] = await this.leafGetContentsWithoutRemoved(nodeToRemoveFrom, keyToRemove);
    const [pOther, kOther, nOther, prevOther] = await this.leafGetContents(otherNode);

    const [target, deleted, p, k, n, prev] =
      nRem === otherNode
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat(kOther), nOther, prevRem] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat(kRem), nRem, prevOther]; // merging rem into other

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, target);
    }

    await this.leafWriteContents(target, p, k, n, prev);
    return deleted;
  }

  /**
   * Remove a key-pointer pair from an internal node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param parentNode The parent node of nodeToRemoveFrom and otherNode
   * @param childToRemove The pointer to remove.
   * @returns The deleted leaf.
   */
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

  /**
   * @returns The contents of a leaf, without a key-value pair (without writing back).
   *
   * @param key The key of the key-value pair that shouldn't appear in the result.
   */
  private async leafGetContentsWithoutRemoved(targetNode: Node, key: Key): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    const idx = k.findIndex((x) => this.config.compareKeys(x, key) === 0);
    if (idx === -1) throw Error('Trying to remove inexistant key.');
    p.splice(idx, 1);
    k.splice(idx, 1);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, without a key-pointer pair (without writing back).
   *
   * @param childToRemove The pointer of the key-pointer pair that shouldn't appear in the result.
   */
  private async internalGetContentsWithoutRemoved(targetNode: Node, childToRemove: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    const idx = p.indexOf(childToRemove);
    p.splice(idx, 1);
    k.splice(idx - 1, 1);
    return [p, k];
  }

  /**
   * Replace the mention of oldKey by newKey in the given succession of nodes (and write back).
   *
   * @param pathToTarget The path to the leaf node (excluding the leaf node itself)
   */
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

  /**
   * @returns The sibling node that can give contents to targetNode, if any.
   */
  private async redistributionSource(targetNode: Node, parentNode: Node): Promise<Node | undefined> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    let leftSibling = idxTarget - 1 >= 0 ? p.at(idxTarget - 1) : undefined;
    let numKeysLeft = 0;
    if (leftSibling) {
      numKeysLeft = await this.numberOfKeys(leftSibling);
      if (numKeysLeft <= Math.floor(this.k / 2)) leftSibling = undefined;
    }

    let rightSibling = p.at(idxTarget + 1);
    let numKeysRight = 0;
    if (rightSibling) {
      numKeysRight = await this.numberOfKeys(rightSibling);
      if (numKeysRight <= Math.floor(this.k / 2) || numKeysLeft >= numKeysRight) rightSibling = undefined;
    }

    return rightSibling || leftSibling;
  }

  /**
   * @returns The sibling node that can merge with targetNode
   */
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

class OFBTNode<Key, Value> {
  private contents?: ByteString;

  constructor(
    private node: Node,
    private file: BlockFile,
    private config: BTreeConfig<Key, Value>,
  ) {}

  getAddr() {
    return this.node;
  }

  makeNode(node: Node) {
    return new OFBTNode<Key, Value>(node, this.file, this.config);
  }

  private async read(): Promise<ByteString> {
    if (this.contents === undefined) this.contents = await this.file.read(this.node);
    return Buffer.from(this.contents as Buffer) as ByteString;
  }

  private async write(buffer: ByteString) {
    this.contents = Buffer.from(buffer as Buffer) as ByteString;
    await this.file.write(this.node, buffer);
  }

  /*
   * NODE METADATA
   *
   * First byte: 0 if leaf, 1 if interior
   * 2-3 byte: number of keys that follow
   * 4-5 byte: number of bytes occupied afterwards (little endian)
   * From 6th byte: data
   */

  async isLeaf() {
    return (await this.read())[0] === 0;
  }

  async getNumberOfKeys() {
    return (await this.read()).readUInt16LE(1);
  }

  async getDataBytes() {
    return (await this.read()).readUInt16LE(3);
  }

  /* GETTING CONTENTS
   *
   * Leaf node: repeating (Value, Key), followed with pointer to the next and previous leaf
   * Internal node:  Succession of child pointer and key, starting and ending with child pointer.
   *
   * The array of values/pointer is often referred to as p.
   * The array of keys is often referred to as k.
   *
   * For more information: see https://en.wikipedia.org/wiki/B%2B_tree
   */

  /**
   * @returns [values, keys, pointer to the next leaf] (values and keys are the same length)
   */
  async leafGetContents(): Promise<[Value[], Key[], OFBTNode<Key, Value>, OFBTNode<Key, Value>]> {
    const nK = await this.getNumberOfKeys();
    if (nK === 0) return [[], [], this.makeNode(0), this.makeNode(0)]; // empty root
    const resultP = new Array<Value>(nK);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = (await this.read()).subarray(5);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.config.bytesToValue(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    const next = bytesToAddress(nodeBuffer);
    nodeBuffer = nodeBuffer.subarray(next[1]);
    return [resultP, resultK, this.makeNode(next[0]), this.makeNode(bytesToAddress(nodeBuffer)[0])];
  }

  /**
   * @param node An internal node
   * @returns [pointers to children, keys] (pointers has one more element than keys)
   */
  async internalGetContents(): Promise<[OFBTNode<Key, Value>[], Key[]]> {
    const nK = await this.getNumberOfKeys();
    const resultP = new Array<OFBTNode<Key, Value>>(nK + 1);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = (await this.read()).subarray(5);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      const read = bytesToAddress(nodeBuffer);
      resultP[i] = this.makeNode(read[0]);
      bytesRead = read[1];
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    resultP[nK] = this.makeNode(bytesToAddress(nodeBuffer)[0]);
    return [resultP, resultK];
  }

  /* WRITING CONTENTS */

  /**
   * @param targetNode Leaf node to write to.
   * @param p Values (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param next Pointer to the next leaf.
   * @param prev Pointer to the previous leaf
   * @param minBytes Only write if there will be at least minBytes in the node (excluding metadata)
   * @param maxBytes Only write if there will be maximum maxBytes in the node (excluding metadata)
   *
   * @returns Whether it has written
   */
  async leafWriteContents(
    p: Value[],
    k: Key[],
    next: OFBTNode<Key, Value>,
    prev: OFBTNode<Key, Value>,
    minBytes?: number,
    maxBytes?: number,
  ): Promise<boolean> {
    const toWrite = new Array<ByteString>(2 * p.length + 3);

    const metadata = Buffer.alloc(5);
    metadata[0] = 0;
    metadata.writeUint16LE(k.length, 1);
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.config.valueToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    toWrite[2 * p.length + 1] = addressToBytes(next.getAddr());
    toWrite[2 * p.length + 2] = addressToBytes(prev.getAddr());

    const size = Buffer.concat(toWrite as Buffer[]).length - 5;
    metadata.writeUInt16LE(size, 3);
    if ((minBytes !== undefined && size < minBytes) || (maxBytes !== undefined && maxBytes < size)) return false;
    await this.write(Buffer.concat(toWrite as Buffer[]) as ByteString);
    return true;
  }

  /**
   * @param targetNode Internal node to write to.
   * @param p Pointers to child nodes (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param minBytes Only write if there will be at least minBytes in the node (excluding metadata)
   * @param maxBytes Only write if there will be maximum maxBytes in the node (excluding metadata)
   *
   * @returns Whether it has written
   */
  async internalWriteContents(
    p: OFBTNode<Key, Value>[],
    k: Key[],
    minBytes?: number,
    maxBytes?: number,
  ): Promise<boolean> {
    const toWrite = new Array<ByteString>(2 * k.length + 2);
    const metadata = Buffer.alloc(5);
    metadata[0] = 1;
    metadata.writeUInt16LE(k.length, 1);

    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < k.length; i++) {
      toWrite[2 * i + 1] = addressToBytes(p[i].getAddr());
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }
    toWrite[2 * k.length + 1] = addressToBytes(p[p.length - 1].getAddr());

    const size = Buffer.concat(toWrite as Buffer[]).length - 5;
    metadata.writeUInt16LE(size, 3);

    if ((minBytes && size < minBytes) || (maxBytes && maxBytes < size)) return false;
    await this.write(Buffer.concat(toWrite as Buffer[]) as ByteString);
    return true;
  }

  /**
   * @returns The contents of a leaf, with a new key-value pair inserted in the correct place (without writing back).
   */
  async leafGetContentsWithNew(
    key: Key,
    value: Value,
  ): Promise<[Value[], Key[], OFBTNode<Key, Value>, OFBTNode<Key, Value>]> {
    const [p, k, n, prev] = await this.leafGetContents();
    // find position where key fits, insert content in same pos
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) <= 0) positionKey++;
    if (positionKey && !this.config.compareKeys(k[positionKey - 1], key)) throw new Error('Duplicate key.');
    k.splice(positionKey, 0, key);
    p.splice(positionKey, 0, value);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, with a new key-pointer pair inserted in the correct place (without writing back).
   */
  async internalGetContentsWithNew(
    key: Key,
    childNode: OFBTNode<Key, Value>,
  ): Promise<[OFBTNode<Key, Value>[], Key[]]> {
    const [p, k] = await this.internalGetContents();
    // find position where key fits, insert node in pos+1
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) < 0) positionKey++;
    k.splice(positionKey, 0, key);
    p.splice(positionKey + 1, 0, childNode);
    return [p, k];
  }

  async borrowedElementBytes(at: number): Promise<number> {
    if (await this.isLeaf()) {
      const [p, k] = await this.leafGetContents();
      return this.config.keyToBytes(k.at(at)!).length + this.config.valueToBytes(p.at(at)!).length;
    } else {
      const [_, k] = await this.internalGetContents();
      return this.config.keyToBytes(k.at(at)!).length + 8;
    }
  }

  /**
   * @returns The contents of a leaf, without a key-value pair (without writing back).
   *
   * @param key The key of the key-value pair that shouldn't appear in the result.
   */
  async leafGetContentsWithoutRemoved(key: Key): Promise<[Value[], Key[], OFBTNode<Key, Value>, OFBTNode<Key, Value>]> {
    const [p, k, n, prev] = await this.leafGetContents();
    const idx = k.findIndex((x) => this.config.compareKeys(x, key) === 0);
    if (idx === -1) throw Error('Trying to remove inexistant key.');
    p.splice(idx, 1);
    k.splice(idx, 1);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, without a key-pointer pair (without writing back).
   *
   * @param childToRemove The pointer of the key-pointer pair that shouldn't appear in the result.
   */
  async internalGetContentsWithoutRemoved(
    childToRemove: OFBTNode<Key, Value>,
  ): Promise<[OFBTNode<Key, Value>[], Key[]]> {
    const [p, k] = await this.internalGetContents();
    const idx = p.findIndex((node) => node.getAddr() === childToRemove.getAddr());
    p.splice(idx, 1);
    k.splice(idx - 1, 1);
    return [p, k];
  }
}

export class OptimallyFilledBPlusTree<Key, Value> implements BTreeInterface<Key, Value> {
  private MAX_DATA_BYTES = BLOCK_SIZE - 5 - 2 * 8;
  private root?: Node;

  makeNode(node: Node) {
    return new OFBTNode<Key, Value>(node, this.file, this.config);
  }

  /**
   * @param config BTreeConfig for this BTree
   * @param file The file where the btree is stored
   * @param location Where in the file the pointer to the root node should be stored.
   */
  constructor(
    private config: BTreeConfig<Key, Value>,
    private file: BlockFile,
    private location: VirtualAddress,
  ) {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async isEmpty(): Promise<boolean> {
    return (await (await this.getRootNode()).getNumberOfKeys()) === 0;
  }

  async free(): Promise<void> {
    await this.file.free((await this.getRootNode()).getAddr());
    this.root = undefined;
    await this.file.write(this.location, this.addressToBytes(0));
  }

  async insert(key: Key, value: Value): Promise<void> {
    // Find the node where it should go
    const pathToTarget = await this.findPathToLeaf(await this.getRootNode(), key);
    await this.leafInsert(pathToTarget, key, value);
  }

  async bulkInsert(data: ByteString, fillProportion: number = 1): Promise<void> {
    let positionBuffer = 0;
    const leaves: [OFBTNode<Key, Value>, Key, number][] = []; // node, min key, size of min key in bytes
    let sumMinKeysBytes = 0;
    let positionBeginLeaf = 0;

    let prevLeaf = this.makeNode(0);
    let currLeaf = this.makeNode(await this.file.alloc());

    // make all leaf nodes but the last 2
    while (positionBuffer < data.length - 1.5 * this.MAX_DATA_BYTES) {
      let lastBytesRead = 0;
      const keys: Key[] = [];
      const values: Value[] = [];

      let minKeyBytes: number = -1;

      while (positionBuffer - positionBeginLeaf <= fillProportion * this.MAX_DATA_BYTES) {
        const keyRead = this.config.bytesToKey(data.subarray(positionBuffer));
        positionBuffer += keyRead[1];
        if (minKeyBytes === -1) minKeyBytes = keyRead[1] + 8;
        const valueRead = this.config.bytesToValue(data.subarray(positionBuffer));
        positionBuffer += valueRead[1];
        lastBytesRead = keyRead[1] + valueRead[1];
        keys.push(keyRead[0]);
        values.push(valueRead[0]);
      }

      assert(minKeyBytes !== -1);
      positionBuffer -= lastBytesRead;
      keys.pop();
      values.pop();

      // write to leaf
      const nextLeaf = this.makeNode(await this.file.alloc());
      await currLeaf.leafWriteContents(values, keys, nextLeaf, prevLeaf);
      leaves.push([currLeaf, keys[0], minKeyBytes]);
      prevLeaf = currLeaf;
      currLeaf = nextLeaf;
      sumMinKeysBytes += minKeyBytes; // confirm? in internals not needed?

      positionBeginLeaf = positionBuffer;
    }

    // make last 2 nodes
    const keys: Key[] = [];
    const values: Value[] = [];

    let minKeyBytes: number = -1;

    while (positionBuffer < data.length) {
      const keyRead = this.config.bytesToKey(data.subarray(positionBuffer));
      positionBuffer += keyRead[1];
      if (minKeyBytes === -1) minKeyBytes = keyRead[1] + 8;
      const valueRead = this.config.bytesToValue(data.subarray(positionBuffer));
      positionBuffer += valueRead[1];
      keys.push(keyRead[0]);
      values.push(valueRead[0]);
    }

    // edge case: empty
    if (keys.length === 0) return;
    assert(minKeyBytes !== -1);
    // edge case: if everything fits in 1 node
    if (data.length <= this.MAX_DATA_BYTES) {
      await currLeaf.leafWriteContents(values, keys, prevLeaf, prevLeaf);
      await this.file.write(this.location, this.addressToBytes(currLeaf.getAddr()));
      return;
    }

    // normal case
    sumMinKeysBytes += minKeyBytes;
    const lastLeaf = this.makeNode(await this.file.alloc());
    const kvBytes = data.length - positionBeginLeaf;
    let cumBytes = 0;
    let halfWay = 0;
    while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(keys[halfWay], values[halfWay++]);
    await currLeaf.leafWriteContents(values.slice(0, halfWay), keys.slice(0, halfWay), lastLeaf, prevLeaf);
    await lastLeaf.leafWriteContents(
      values.slice(halfWay, values.length),
      keys.slice(halfWay, keys.length),
      this.makeNode(0),
      currLeaf,
    );
    leaves.push(
      [currLeaf, keys[0], minKeyBytes],
      [lastLeaf, keys[halfWay], this.config.keyToBytes(keys[halfWay]).length + 8],
    );
    sumMinKeysBytes += this.config.keyToBytes(keys[halfWay]).length + 8;

    // -----------------------------------------------------
    // make internal nodes

    let nodes = leaves;
    // make new layers
    while (nodes.length > 1) {
      let positionChildrenBytes = 0;
      let positionChildren = 0;
      let positionBeginParentBytes = 0;
      const parents: [OFBTNode<Key, Value>, Key, number][] = [];
      let newSumMinKeyBytes = 0;

      // make all internal nodes but the last 2
      while (positionChildrenBytes < sumMinKeysBytes - 1.5 * this.MAX_DATA_BYTES) {
        const keys: Key[] = [];
        const pointers: OFBTNode<Key, Value>[] = [];

        let minKeyBytes: number = -1;

        while (positionChildrenBytes - positionBeginParentBytes <= fillProportion * this.MAX_DATA_BYTES) {
          keys.push(nodes[positionChildren][1]);
          pointers.push(nodes[positionChildren][0]);
          if (minKeyBytes === -1) minKeyBytes = nodes[positionChildren][2];
          positionChildrenBytes += nodes[positionChildren][2];
          positionChildren++;
        }

        positionChildren--;
        positionChildrenBytes -= nodes[positionChildren][2];
        keys.pop();
        pointers.pop();

        // write to internal node
        const currNode = this.makeNode(await this.file.alloc());
        await currNode.internalWriteContents(pointers, keys);
        parents.push([currNode, keys[0], minKeyBytes]);
        newSumMinKeyBytes += minKeyBytes;

        positionBeginParentBytes = positionChildrenBytes;
      }

      // make last 2 nodes
      const keys: Key[] = [];
      const pointers: OFBTNode<Key, Value>[] = [];

      let minKeyBytes: number = -1;

      while (positionChildrenBytes < sumMinKeysBytes) {
        keys.push(nodes[positionChildren][1]);
        pointers.push(nodes[positionChildren][0]);
        if (minKeyBytes === -1) minKeyBytes = nodes[positionChildren][2];
        positionChildrenBytes += nodes[positionChildren][2];
        positionChildren++;
      }

      // edge case: if everything fits in 1 node
      if (sumMinKeysBytes <= this.MAX_DATA_BYTES) {
        const currNode = this.makeNode(await this.file.alloc());
        await currNode.internalWriteContents(pointers, keys);
        await this.file.write(this.location, this.addressToBytes(currNode.getAddr()));
        return;
      }

      // normal case
      newSumMinKeyBytes += minKeyBytes;
      const newNode1 = this.makeNode(await this.file.alloc());
      const newNode2 = this.makeNode(await this.file.alloc());
      const kvBytes = sumMinKeysBytes - positionBeginParentBytes;
      let cumBytes = 0;
      let halfWay = 0;
      while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(keys[halfWay++]) + 8;
      await newNode1.internalWriteContents(pointers.slice(0, halfWay), keys.slice(0, halfWay - 1));
      await newNode2.internalWriteContents(pointers.slice(halfWay, pointers.length), keys.slice(halfWay, keys.length));
      parents.push(
        [newNode1, keys[0], minKeyBytes],
        [newNode2, keys[halfWay], this.config.keyToBytes(keys[halfWay]).length + 8],
      );
      newSumMinKeyBytes += this.config.keyToBytes(keys[halfWay]).length + 8;
      // finish
      nodes = parents;
      sumMinKeysBytes = newSumMinKeyBytes;
    }
  }

  async remove(key: Key): Promise<void> {
    const pathToTarget = await this.findPathToLeaf(await this.getRootNode(), key);
    await this.leafRemove(pathToTarget, key);
  }

  async get(key: Key): Promise<Value | undefined> {
    const leaf = await this.findLeaf(await this.getRootNode(), key);
    const [values, keys] = await leaf.leafGetContents();
    const idx = keys.findIndex((x) => this.config.compareKeys(key, x) === 0);
    return values[idx];
  }

  async next(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = (hint && this.makeNode(hint)) || (await this.findLeaf(await this.getRootNode(), key));
    const [values, keys, nextNode] = await leafNode.leafGetContents();
    if (key === undefined) {
      // searching first value
      if (keys.length) return [keys[0], values[0], (keys.length > 1 ? leafNode : nextNode).getAddr()];
      else return undefined; // empty tree
    }
    const idx = keys.findIndex((x) =>
      inclusive ? this.config.compareKeys(key, x) <= 0 : this.config.compareKeys(key, x) < 0,
    );
    if (idx === -1) {
      if (nextNode.getAddr() === 0) return undefined; // reached the end
      const [nextValues, nextKeys, nextNextNode] = await nextNode.leafGetContents();
      return [nextKeys[0], nextValues[0], (nextKeys.length > 1 ? nextNode : nextNextNode).getAddr()]; // in next node
    }
    return [keys[idx], values[idx], (idx < keys.length - 1 ? leafNode : nextNode).getAddr()];
  }

  async prev(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = (hint && this.makeNode(hint)) || (await this.findLeaf(await this.getRootNode(), key, !inclusive));
    const [values, keys, _, prevNode] = await leafNode.leafGetContents();
    if (key === undefined) {
      // searching last value
      if (keys.length)
        return [keys[keys.length - 1], values[values.length - 1], (keys.length > 1 ? leafNode : prevNode).getAddr()];
      else return undefined; // emtpy tree
    }
    const idx = keys
      .toReversed()
      .findIndex((x) => (inclusive ? this.config.compareKeys(key, x) >= 0 : this.config.compareKeys(key, x) > 0));
    if (idx === -1) {
      if (prevNode.getAddr() === 0) return undefined; // reached the end
      const [prevValues, prevKeys, _, prevPrevNode] = await prevNode.leafGetContents();
      return [prevKeys.at(-1)!, prevValues.at(-1)!, (prevKeys.length > 1 ? prevNode : prevPrevNode).getAddr()]; // in prev node
    }
    return [keys.at(-1 - idx)!, values.at(-1 - idx)!, (idx < keys.length - 1 ? leafNode : prevNode).getAddr()];
  }

  async visualize(): Promise<string> {
    return this.visualizeNodeRepresentation(await this.getNodeRepresentation(await this.getRootNode()), '');
  }

  /*
   * PRIVATE METHODS
   */

  /* General utils */
  private compress(element: Key): Key {
    if (typeof element === 'string' && element.length > 10)
      return (element.slice(0, 5) + '...' + element.slice(-5)) as Key;
    return element;
  }

  private visualizeNodeRepresentation(representation: NodeRepresentation<Key>, prefix: string): string {
    let result = prefix + '▁'.repeat(10) + '\n';
    for (const element of representation.reverse()) {
      if (!Array.isArray(element)) result += prefix + this.compress(element) + '\n';
      else if (!Array.isArray(element[0]))
        result += prefix + ' '.repeat(10) + element.map((x) => this.compress(x as Key)).join(',') + '\n';
      else result += this.visualizeNodeRepresentation(element, prefix + ' '.repeat(10));
    }
    result += prefix + '▔'.repeat(10) + '\n';
    return result;
  }

  private async getNodeRepresentation(node: OFBTNode<Key, Value>): Promise<NodeRepresentation<Key>> {
    if (await node.isLeaf()) return (await node.leafGetContents())[1];
    const [p, k] = await node.internalGetContents();
    const result: NodeRepresentation<Key> = new Array<Key | NodeRepresentation<Key>>(2 * k.length + 1);
    for (let i = 0; i < k.length; i++) {
      result[2 * i] = await this.getNodeRepresentation(p[i]);
      result[2 * i + 1] = k[i];
    }
    result[result.length - 1] = await this.getNodeRepresentation(p[p.length - 1]);
    return result;
  }

  private async getRootNode(): Promise<OFBTNode<Key, Value>> {
    if (this.root) return this.makeNode(this.root);
    let result = this.bytesToAddress(await this.file.read(this.location, 8))[0];
    if (result === 0) {
      // no root node
      result = await this.file.alloc();
      await this.file.write(this.location, this.addressToBytes(result));
    }
    this.root = result;
    return this.makeNode(this.root);
  }

  private addressToBytes(node: Node): ByteString {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(node);
    return b as ByteString;
  }

  private bytesToAddress(startBuffer: ByteString): [Node, number] {
    return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
  }

  private newDataBytes(key: Key, value?: Value): number {
    return this.config.keyToBytes(key).length + (value ? this.config.valueToBytes(value).length : 0);
  }

  /* FINDING */

  /**
   * @returns The leaf node where the given key should exist.
   * @param reverseIteration Set to true if calling from the context of prev. If true, will return the leaf node where the previous key should exist instead.
   */
  private async findLeaf(
    node: OFBTNode<Key, Value>,
    key?: Key,
    reverseIteration: boolean = false,
  ): Promise<OFBTNode<Key, Value>> {
    if (await node.isLeaf()) return node;
    const [p, k] = await node.internalGetContents();
    if (key === undefined)
      return await this.findLeaf(p[reverseIteration ? p.length - 1 : 0], undefined, reverseIteration); // find smallest (resp. biggest) value
    for (let i = 0; i < k.length - 1; i++) {
      if (reverseIteration) {
        if (this.config.compareKeys(k[i], key) < 0 && this.config.compareKeys(key, k[i + 1]) <= 0)
          return await this.findLeaf(p[i + 1], key, true);
      } else {
        if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
          return await this.findLeaf(p[i + 1], key);
      }
    }
    if (reverseIteration) {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) <= 0 ? p[0] : p[p.length - 1], key, true);
    } else {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key);
    }
  }

  /**
   * @returns The succession of nodes to the leaf where the given key should exist.
   */
  private async findPathToLeaf(node: OFBTNode<Key, Value>, key: Key): Promise<OFBTNode<Key, Value>[]> {
    if (await node.isLeaf()) return [node];
    const [p, k] = await node.internalGetContents();
    for (let i = 0; i < k.length - 1; i++) {
      if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
        return [node].concat(await this.findPathToLeaf(p[i + 1], key));
    }
    return [node].concat(
      await this.findPathToLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key),
    );
  }

  /* INSERTING */

  /**
   * Insert a key-value pair in a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be inserted.
   * @param value The value that should be inserted.
   */
  private async leafInsert(pathToTarget: OFBTNode<Key, Value>[], key: Key, value: Value) {
    const targetNode = pathToTarget.pop()!;
    if (await this.leafInsertNonFull(targetNode, key, value)) return;
    const [newNode, minKeyInNewNode] = await this.leafInsertAndSplit(targetNode, key, value);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-pointer pair in an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the internal node (including the internal node).
   * @param key The key that should be inserted.
   * @param childNode The pointer to the child that should be inserted.
   */
  private async internalInsert(pathToTarget: OFBTNode<Key, Value>[], key: Key, childNode: OFBTNode<Key, Value>) {
    const targetNode = pathToTarget.pop();
    if (!targetNode) {
      // Splitting root
      const newRootAddr = await this.file.alloc();
      const newRoot = this.makeNode(newRootAddr);
      await newRoot.internalWriteContents([await this.getRootNode(), childNode], [key]);
      await this.file.write(this.location, this.addressToBytes(newRootAddr));
      this.root = newRootAddr;
      return;
    }

    if (await this.internalInsertNonFull(targetNode, key, childNode)) return;
    const [newNode, minKeyInNewNode] = await this.internalInsertAndSplit(targetNode, key, childNode);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-value pair in a leaf, if the node is not full.
   *
   * @returns Whether the the key-value pair was inserted.
   */
  private async leafInsertNonFull(targetNode: OFBTNode<Key, Value>, key: Key, value: Value): Promise<boolean> {
    const [p, k, n, prev] = await targetNode.leafGetContentsWithNew(key, value);
    return await targetNode.leafWriteContents(p, k, n, prev, undefined, this.MAX_DATA_BYTES);
  }

  /**
   * Insert a key-pointer pair in an internal node, if the node is not full.
   *
   * @returns Whether the the key-pointer pair was inserted.
   */
  private async internalInsertNonFull(
    targetNode: OFBTNode<Key, Value>,
    key: Key,
    childNode: OFBTNode<Key, Value>,
  ): Promise<boolean> {
    const [p, k] = await targetNode.internalGetContentsWithNew(key, childNode);
    return await targetNode.internalWriteContents(p, k, undefined, this.MAX_DATA_BYTES);
  }

  /**
   * Insert a key-value pair in a leaf and split it into 2 leaves.
   *
   * @returns The newly created leaf node.
   */
  private async leafInsertAndSplit(
    node: OFBTNode<Key, Value>,
    key: Key,
    value: Value,
  ): Promise<[OFBTNode<Key, Value>, Key]> {
    const [p, k, n, prev] = await node.leafGetContentsWithNew(key, value);
    const newNode = this.makeNode(await this.file.alloc());
    // TODO: should this actually be -16 now that we use prev? (do CTRL+F in whole file to search for "8")
    const kvBytes = (await node.getDataBytes()) - 8; // -8 for the "next"
    let cumBytes = 0;
    let halfWay = 0;
    while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(k[halfWay], p[halfWay++]);
    await node.leafWriteContents(p.slice(0, halfWay), k.slice(0, halfWay), newNode, prev);
    await newNode.leafWriteContents(p.slice(halfWay, p.length), k.slice(halfWay, k.length), n, node);

    // update prev of next node
    if (n.getAddr() !== 0) {
      const [pNext, kNext, nNext] = await n.leafGetContents();
      await n.leafWriteContents(pNext, kNext, nNext, newNode);
    }

    return [newNode, k[halfWay]];
  }

  /**
   * Insert a key-pointer pair in an internal node and split the node in 2 nodes.
   *
   * @returns The newly created internal node.
   */
  private async internalInsertAndSplit(
    node: OFBTNode<Key, Value>,
    key: Key,
    childNode: OFBTNode<Key, Value>,
  ): Promise<[OFBTNode<Key, Value>, Key]> {
    const [p, k] = await node.internalGetContentsWithNew(key, childNode);
    const newNode = this.makeNode(await this.file.alloc());
    const kvBytes = await node.getDataBytes();
    let cumBytes = 0;
    let halfWay = 0;
    while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(k[halfWay++]) + 8;
    await node.internalWriteContents(p.slice(0, halfWay), k.slice(0, halfWay - 1));
    await newNode.internalWriteContents(p.slice(halfWay, p.length), k.slice(halfWay, k.length));
    return [newNode, k[halfWay - 1]];
  }

  /* REMOVING */

  /**
   * Remove a key-value pair from a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be removed.
   */
  private async leafRemove(pathToTarget: OFBTNode<Key, Value>[], key: Key) {
    const targetNode = pathToTarget.pop()!;
    const next = await this.next(key, targetNode.getAddr());
    if (await this.leafRemoveHalfFull(targetNode, key)) {
      if (next) await this.replaceKeyInPath(pathToTarget, key, next[0]); // fix keys in path
      return;
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode) {
      await this.leafRemoveAndRedistribute(pathToTarget.concat(targetNode), key, giverNode);

      // update path to target
      const keyInNewNode = (await targetNode.leafGetContents())[1][0];
      const updPathToTarget = (await this.findPathToLeaf(await this.getRootNode(), keyInNewNode)).slice(0, -1);
      if (next) await this.replaceKeyInPath(updPathToTarget, key, keyInNewNode); // fix keys in path
      return;
    }

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.leafRemoveAndMerge(targetNode, mergeWith, key);
    await this.file.free(deletedNode.getAddr());
    await this.internalRemove(pathToTarget, deletedNode);

    if (next) await this.replaceKeyInPath(await this.findPathToLeaf(await this.getRootNode(), next[0]), key, next[0]); // fix keys in (new) path
  }

  /**
   * Remove a key-pointer pair from an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the inernal node (including the internal node).
   * @param childToRemove The pointer that should be removed.
   */
  private async internalRemove(pathToTarget: OFBTNode<Key, Value>[], childToRemove: OFBTNode<Key, Value>) {
    const targetNode = pathToTarget.pop()!;
    if (await this.internalRemoveHalfFull(targetNode, childToRemove)) return;
    else if (targetNode.getAddr() === (await this.getRootNode()).getAddr()) {
      return await this.rootRemoveEmpty(childToRemove);
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode)
      return await this.internalRemoveAndRedistribute(pathToTarget.concat(targetNode), childToRemove, giverNode);

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.internalRemoveAndMerge(targetNode, mergeWith, parentNode, childToRemove);
    await this.file.free(deletedNode.getAddr());
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-value pair from an leaf node, if it is at least half-full or the root.
   *
   * @param key The key that should be removed.
   *
   * @returns Whether the key-value pair has been removed.
   */
  private async leafRemoveHalfFull(targetNode: OFBTNode<Key, Value>, key: Key): Promise<boolean> {
    const [p, k, n, prev] = await targetNode.leafGetContentsWithoutRemoved(key);
    return await targetNode.leafWriteContents(
      p,
      k,
      n,
      prev,
      (await this.getRootNode()).getAddr() === targetNode.getAddr() ? 0 : this.MAX_DATA_BYTES / 4,
    );
  }

  /**
   * Remove a key-pointer pair from an internal node, if it is at least half-full or the root that doesn't become entirely empty.
   *
   * @param childToRemove The pointer that should be removed.
   *
   * @returns Whether the key-pointer pair has been removed.
   */
  private async internalRemoveHalfFull(
    targetNode: OFBTNode<Key, Value>,
    childToRemove: OFBTNode<Key, Value>,
  ): Promise<boolean> {
    const [p, k] = await targetNode.internalGetContentsWithoutRemoved(childToRemove);
    return targetNode.internalWriteContents(
      p,
      k,
      (await this.getRootNode()).getAddr() === targetNode.getAddr() ? 9 : this.MAX_DATA_BYTES / 4,
    );
  }

  /**
   * Remove a key-pointer pair from the root, given that the root will become empty after this removal, and replace the root.
   *
   * @param childToRemove The pointer that should be removed
   */
  private async rootRemoveEmpty(childToRemove: OFBTNode<Key, Value>) {
    const oldRoot = await this.getRootNode();
    const [p] = await oldRoot.internalGetContentsWithoutRemoved(childToRemove);
    this.root = p[0].getAddr();
    await this.file.free(oldRoot.getAddr());
    await this.file.write(this.location, this.addressToBytes(this.root));
  }

  /**
   * Remove a key-value pair from a leaf, and redistribute contents from a neighboring leaf
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-value pair should be removed.
   * @param keyToRemove The key that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring leaf that is giving contents to targetNode (its parent should also be parentNode).
   */
  private async leafRemoveAndRedistribute(
    pathToTarget: OFBTNode<Key, Value>[],
    keyToRemove: Key,
    giverNode: OFBTNode<Key, Value>,
  ) {
    const targetNode = pathToTarget.pop()!;
    const parentNode = pathToTarget.at(-1)!;

    const [p, k, next, prev] = await targetNode.leafGetContents();
    const idxToRemove = k.findIndex((x) => this.config.compareKeys(x, keyToRemove) === 0);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove, 1);
    const [giverP, giverK, giverNext, giverPrev] = await giverNode.leafGetContents();
    const [parentP, parentK] = await parentNode.internalGetContents();

    let newKeyInParent: Key;
    let correspondingNodePointer: OFBTNode<Key, Value>;

    if (this.config.compareKeys(keyToRemove, giverK[0]) < 0) {
      // taking from right node
      k.push(giverK[0]);
      p.push(giverP[0]);
      giverK.splice(0, 1);
      giverP.splice(0, 1);
      parentK[parentP.findIndex((node) => node.getAddr() === giverNode.getAddr()) - 1] = giverK[0];
      newKeyInParent = giverK[0];
      correspondingNodePointer = giverNode;
    } else {
      // taking from left node
      const giverNodeIdx = parentP.findIndex((node) => node.getAddr() === giverNode.getAddr());
      parentK[giverNodeIdx] = giverK[giverK.length - 1];
      newKeyInParent = giverK[giverK.length - 1];
      correspondingNodePointer = parentP[giverNodeIdx + 1];
      k.splice(0, 0, giverK[giverK.length - 1]);
      p.splice(0, 0, giverP[giverP.length - 1]);
      giverK.pop();
      giverP.pop();
    }

    await targetNode.leafWriteContents(p, k, next, prev);
    await giverNode.leafWriteContents(giverP, giverK, giverNext, giverPrev);
    if (await parentNode.internalWriteContents(parentP, parentK, undefined, this.MAX_DATA_BYTES)) return;

    // If new key is too big, need to split
    await this.internalRemoveHalfFull(parentNode, correspondingNodePointer); // should always succeed
    await this.internalInsert(pathToTarget, newKeyInParent, correspondingNodePointer); // this will possibly split

    return;
  }

  /**
   * Remove a key-pointer pair from an internal node, and redistribute contents from a neighboring node
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-pointer pair should be removed.
   * @param childToRemove The pointer that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring node that is giving contents to targetNode (its parent should also be parentNode).
   */
  private async internalRemoveAndRedistribute(
    pathToTarget: OFBTNode<Key, Value>[],
    childToRemove: OFBTNode<Key, Value>,
    giverNode: OFBTNode<Key, Value>,
  ) {
    const targetNode = pathToTarget.pop()!;
    const parentNode = pathToTarget.at(-1)!;

    const [p, k] = await targetNode.internalGetContents();
    const idxToRemove = p.findIndex((node) => node.getAddr() === childToRemove.getAddr());
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove - 1, 1);
    const [giverP, giverK] = await giverNode.internalGetContents();
    const [parentP, parentK] = await parentNode.internalGetContents();

    let newKeyInParent: Key;
    let correspondingNodePointer: OFBTNode<Key, Value>;

    if (
      parentP.findIndex((node) => node.getAddr() === targetNode.getAddr()) <
      parentP.findIndex((node) => node.getAddr() === giverNode.getAddr())
    ) {
      // taking from right node
      k.push(parentK[parentP.findIndex((node) => node.getAddr() === giverNode.getAddr()) - 1]);
      p.push(giverP[0]);
      parentK[parentP.findIndex((node) => node.getAddr() === giverNode.getAddr()) - 1] = giverK[0];
      newKeyInParent = giverK[0];
      correspondingNodePointer = giverNode;
      giverK.splice(0, 1);
      giverP.splice(0, 1);
    } else {
      // taking from left node
      k.splice(0, 0, parentK[parentP.findIndex((node) => node.getAddr() === giverNode.getAddr())]);
      p.splice(0, 0, giverP[giverP.length - 1]);
      const giverNodeIdx = parentP.findIndex((node) => node.getAddr() === giverNode.getAddr());
      parentK[giverNodeIdx] = giverK[giverK.length - 1];
      newKeyInParent = giverK[giverK.length - 1];
      correspondingNodePointer = parentP[giverNodeIdx + 1];
      giverK.pop();
      giverP.pop();
    }

    await targetNode.internalWriteContents(p, k);
    await giverNode.internalWriteContents(giverP, giverK);
    if (await parentNode.internalWriteContents(parentP, parentK, undefined, this.MAX_DATA_BYTES)) return;

    // If new key is too big, need to split
    await this.internalRemoveHalfFull(parentNode, correspondingNodePointer); // should always succeed
    await this.internalInsert(pathToTarget, newKeyInParent, correspondingNodePointer); // this will possibly split

    return;
  }

  /**
   * Remove a key-value pair from a leaf node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param keyToRemove The key to remove.
   * @returns The deleted leaf.
   */
  private async leafRemoveAndMerge(
    nodeToRemoveFrom: OFBTNode<Key, Value>,
    otherNode: OFBTNode<Key, Value>,
    keyToRemove: Key,
  ): Promise<OFBTNode<Key, Value>> {
    const [pRem, kRem, nRem, prevRem] = await nodeToRemoveFrom.leafGetContentsWithoutRemoved(keyToRemove);
    const [pOther, kOther, nOther, prevOther] = await otherNode.leafGetContents();

    const [target, deleted, p, k, n, prev] =
      nRem.getAddr() === otherNode.getAddr()
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat(kOther), nOther, prevRem] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat(kRem), nRem, prevOther]; // merging rem into other

    // update prev of next node
    if (n.getAddr() !== 0) {
      const [pNext, kNext, nNext] = await n.leafGetContents();
      await n.leafWriteContents(pNext, kNext, nNext, target);
    }

    await target.leafWriteContents(p, k, n, prev);
    return deleted;
  }

  /**
   * Remove a key-pointer pair from an internal node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param parentNode The parent node of nodeToRemoveFrom and otherNode
   * @param childToRemove The pointer to remove.
   * @returns The deleted leaf.
   */
  private async internalRemoveAndMerge(
    nodeToRemoveFrom: OFBTNode<Key, Value>,
    otherNode: OFBTNode<Key, Value>,
    parentNode: OFBTNode<Key, Value>,
    childToRemove: OFBTNode<Key, Value>,
  ): Promise<OFBTNode<Key, Value>> {
    const [pRem, kRem] = await nodeToRemoveFrom.internalGetContentsWithoutRemoved(childToRemove);
    const [pOther, kOther] = await otherNode.internalGetContents();
    const [pParent, kParent] = await parentNode.internalGetContents();
    const remIndex = pParent.findIndex((node) => node.getAddr() === nodeToRemoveFrom.getAddr());
    const otherIndex = pParent.findIndex((node) => node.getAddr() === otherNode.getAddr());

    const [target, deleted, p, k] =
      remIndex < otherIndex
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat([kParent[remIndex]], kOther)] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat([kParent[remIndex - 1]], kRem)]; // merging rem into other

    await target.internalWriteContents(p, k);
    return deleted;
  }

  /**
   * Replace the mention of oldKey by newKey in the given succession of nodes (and write back).
   *
   * @param pathToTarget The path to the leaf node (excluding the leaf node itself)
   */
  private async replaceKeyInPath(pathToTarget: OFBTNode<Key, Value>[], oldKey: Key, newKey: Key) {
    for (let i = pathToTarget.length - 1; i >= 0; i--) {
      const node = pathToTarget[i];
      const [p, k] = await node.internalGetContents();
      const idx = k.findIndex((x) => this.config.compareKeys(x, oldKey) === 0);
      if (idx === -1) continue;
      k.splice(idx, 1, newKey);
      if (await node.internalWriteContents(p, k, undefined, this.MAX_DATA_BYTES)) {
        return;
      }

      // If new key is too big, need to split
      await this.internalRemoveHalfFull(node, p[idx + 1]); // should always succeed
      await this.internalInsert(pathToTarget.slice(0, i + 1), newKey, p[idx + 1]); // this will possibly split
      return;
    }
  }

  /**
   * @returns The sibling node that can give contents to targetNode, if any.
   */
  private async redistributionSource(
    targetNode: OFBTNode<Key, Value>,
    parentNode: OFBTNode<Key, Value>,
  ): Promise<OFBTNode<Key, Value> | undefined> {
    const [p] = await parentNode.internalGetContents();
    const idxTarget = p.findIndex((node) => node.getAddr() === targetNode.getAddr());

    let leftSibling = idxTarget - 1 >= 0 ? p.at(idxTarget - 1) : undefined;
    let dataBytesLeft = 0;
    if (leftSibling) {
      dataBytesLeft = (await leftSibling.getDataBytes()) - (await leftSibling.borrowedElementBytes(-1));
      if (dataBytesLeft < this.MAX_DATA_BYTES / 4) leftSibling = undefined;
    }

    let rightSibling = p.at(idxTarget + 1);
    let dataBytesRight = 0;
    if (rightSibling) {
      dataBytesRight = (await rightSibling.getDataBytes()) - (await rightSibling.borrowedElementBytes(0));
      if (dataBytesRight < this.MAX_DATA_BYTES / 4 || dataBytesLeft >= dataBytesRight) rightSibling = undefined;
    }

    return rightSibling || leftSibling;
  }

  /**
   * @returns The sibling node that can merge with targetNode
   */
  private async mergeCompanion(
    targetNode: OFBTNode<Key, Value>,
    parentNode: OFBTNode<Key, Value>,
  ): Promise<OFBTNode<Key, Value>> {
    const [p] = await parentNode.internalGetContents();
    const idxTarget = p.findIndex((node) => node.getAddr() === targetNode.getAddr());

    const leftSibling = idxTarget - 1 >= 0 && p.at(idxTarget - 1);
    const dataBytesLeft = leftSibling && (await leftSibling.getDataBytes());

    const rightSibling = p.at(idxTarget + 1);
    const dataBytesRight = rightSibling && (await rightSibling.getDataBytes());

    if (!dataBytesLeft) return rightSibling!;
    if (!dataBytesRight) return leftSibling;
    return dataBytesLeft < dataBytesRight ? leftSibling : rightSibling;
  }
}

export class OldOFBPTree<Key, Value> implements BTreeInterface<Key, Value> {
  private MAX_DATA_BYTES = BLOCK_SIZE - 5;

  /**
   * @param config BTreeConfig for this BTree
   * @param file The file where the btree is stored
   * @param location Where in the file the pointer to the root node should be stored.
   */
  constructor(
    private config: BTreeConfig<Key, Value>,
    private file: BlockFile,
    private location: VirtualAddress,
  ) {}

  getLocation(): VirtualAddress {
    return this.location;
  }

  async isEmpty(): Promise<boolean> {
    return (await this.numberOfKeys(await this.getRootNode())) === 0;
  }

  async free(): Promise<void> {
    await this.file.free(await this.getRootNode());
    await this.file.write(this.location, this.addressToBytes(0));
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

  async next(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key));
    const [values, keys, nextNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching first value
      if (keys.length) return [keys[0], values[0], keys.length > 1 ? leafNode : nextNode];
      else return undefined; // empty tree
    }
    const idx = keys.findIndex((x) =>
      inclusive ? this.config.compareKeys(key, x) <= 0 : this.config.compareKeys(key, x) < 0,
    );
    if (idx === -1) {
      if (!nextNode) return undefined; // reached the end
      const [nextValues, nextKeys, nextNextNode] = await this.leafGetContents(nextNode);
      return [nextKeys[0], nextValues[0], nextKeys.length > 1 ? nextNode : nextNextNode]; // in next node
    }
    return [keys[idx], values[idx], idx < keys.length - 1 ? leafNode : nextNode];
  }

  async prev(key?: Key, hint?: Node, inclusive?: boolean): Promise<[Key, Value, Node] | undefined> {
    const leafNode = hint || (await this.findLeaf(await this.getRootNode(), key, !inclusive));
    const [values, keys, _, prevNode] = await this.leafGetContents(leafNode);
    if (key === undefined) {
      // searching last value
      if (keys.length) return [keys[keys.length - 1], values[values.length - 1], keys.length > 1 ? leafNode : prevNode];
      else return undefined; // emtpy tree
    }
    const idx = keys
      .toReversed()
      .findIndex((x) => (inclusive ? this.config.compareKeys(key, x) >= 0 : this.config.compareKeys(key, x) > 0));
    if (idx === -1) {
      if (!prevNode) return undefined; // reached the end
      const [prevValues, prevKeys, _, prevPrevNode] = await this.leafGetContents(prevNode);
      return [prevKeys.at(-1)!, prevValues.at(-1)!, prevKeys.length > 1 ? prevNode : prevPrevNode]; // in prev node
    }
    return [keys.at(-1 - idx)!, values.at(-1 - idx)!, idx < keys.length - 1 ? leafNode : prevNode];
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
      result = await this.file.alloc();
      await this.file.write(this.location, this.addressToBytes(result));
    }
    return result;
  }

  private addressToBytes(node: Node): ByteString {
    const b = Buffer.alloc(8);
    b.writeDoubleLE(node);
    return b as ByteString;
  }

  private bytesToAddress(startBuffer: ByteString): [Node, number] {
    return [startBuffer.subarray(0, 8).readDoubleLE(), 8];
  }

  private async dataBytes(node: Node): Promise<number> {
    const buffer = await this.file.read(node, 5);
    return this.readInt2LE(buffer, 3);
  }

  private newDataBytes(key: Key, value?: Value): number {
    return this.config.keyToBytes(key).length + (value ? this.config.valueToBytes(value).length : 0);
  }

  private readInt2LE(b: ByteString, startIndex: number): number {
    return (b[startIndex] << 8) + b[startIndex + 1];
  }

  private writeInt2LE(b: Buffer, startIndex: number, data: number): void {
    b[startIndex] = data >> 8;
    b[startIndex + 1] = 0xff & data;
  }

  /*
   * NODE METADATA
   *
   * First byte: 0 if leaf, 1 if interior
   * 2-3 byte: number of keys that follow
   * 4-5 byte: number of bytes occupied afterwards (little endian)
   * From 6th byte: data
   */

  private async isLeaf(node: Node): Promise<boolean> {
    return (await this.file.read(node, 1))[0] === 0;
  }

  private async numberOfKeys(node: Node): Promise<number> {
    const b = await this.file.read(node, 3);
    return this.readInt2LE(b, 1);
  }

  /* GETTING CONTENTS
   *
   * Leaf node: repeating (Value, Key), followed with pointer to the next and previous leaf
   * Internal node:  Succession of child pointer and key, starting and ending with child pointer.
   *
   * The array of values/pointer is often referred to as p.
   * The array of keys is often referred to as k.
   *
   * For more information: see https://en.wikipedia.org/wiki/B%2B_tree
   */

  /**
   * @param
   * @returns [values, keys, pointer to the next leaf] (values and keys are the same length)
   */
  private async leafGetContents(node: Node): Promise<[Value[], Key[], Node, Node]> {
    const nK = await this.numberOfKeys(node);
    if (nK === 0) return [[], [], 0, 0]; // empty root
    const resultP = new Array<Value>(nK);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 5, BLOCK_SIZE - 5);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.config.bytesToValue(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    const next = this.bytesToAddress(nodeBuffer);
    nodeBuffer = nodeBuffer.subarray(next[1]);
    return [resultP, resultK, next[0], this.bytesToAddress(nodeBuffer)[0]];
  }

  /**
   * @param node An internal node
   * @returns [pointers to children, keys] (pointers has one more element than keys)
   */
  private async internalGetContents(node: Node): Promise<[Node[], Key[]]> {
    const nK = await this.numberOfKeys(node);
    const resultP = new Array<Node>(nK + 1);
    const resultK = new Array<Key>(nK);
    let nodeBuffer: ByteString = await this.file.read(node + 5, BLOCK_SIZE - 5);
    for (let i = 0; i < nK; i++) {
      let bytesRead: number;
      [resultP[i], bytesRead] = this.bytesToAddress(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
      [resultK[i], bytesRead] = this.config.bytesToKey(nodeBuffer);
      nodeBuffer = nodeBuffer.subarray(bytesRead);
    }
    [resultP[nK]] = this.bytesToAddress(nodeBuffer);
    return [resultP, resultK];
  }

  /* WRITING CONTENTS */

  /**
   * @param targetNode Leaf node to write to.
   * @param p Values (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param next Pointer to the next leaf.
   * @param prev Pointer to the previous leaf
   * @param minBytes Only write if there will be at least minBytes in the node (excluding metadata)
   * @param maxBytes Only write if there will be maximum maxBytes in the node (excluding metadata)
   *
   * @returns Whether it has written
   */
  private async leafWriteContents(
    targetNode: Node,
    p: Value[],
    k: Key[],
    next: Node,
    prev: Node,
    minBytes?: number,
    maxBytes?: number,
  ): Promise<boolean> {
    const toWrite = new Array<ByteString>(2 * p.length + 3);

    const metadata = Buffer.alloc(5);
    metadata[0] = 0;
    this.writeInt2LE(metadata, 1, k.length);
    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < p.length; i++) {
      toWrite[2 * i + 1] = this.config.valueToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }

    toWrite[2 * p.length + 1] = this.addressToBytes(next);
    toWrite[2 * p.length + 2] = this.addressToBytes(prev);

    const size = Buffer.concat(toWrite as Buffer[]).length - 5;
    this.writeInt2LE(metadata, 3, size);
    if ((minBytes !== undefined && size < minBytes) || (maxBytes !== undefined && maxBytes < size)) return false;

    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
    return true;
  }

  /**
   * @param targetNode Internal node to write to.
   * @param p Pointers to child nodes (should be the same length as k).
   * @param k Keys (should be the same length as p).
   * @param minBytes Only write if there will be at least minBytes in the node (excluding metadata)
   * @param maxBytes Only write if there will be maximum maxBytes in the node (excluding metadata)
   *
   * @returns Whether it has written
   */
  private async internalWriteContents(
    targetNode: Node,
    p: Node[],
    k: Key[],
    minBytes?: number,
    maxBytes?: number,
  ): Promise<boolean> {
    const toWrite = new Array<ByteString>(2 * k.length + 2);
    const metadata = Buffer.alloc(5);
    metadata[0] = 1;
    this.writeInt2LE(metadata, 1, k.length);

    toWrite[0] = metadata as ByteString;

    for (let i = 0; i < k.length; i++) {
      toWrite[2 * i + 1] = this.addressToBytes(p[i]);
      toWrite[2 * i + 2] = this.config.keyToBytes(k[i]);
    }
    toWrite[2 * k.length + 1] = this.addressToBytes(p[p.length - 1]);

    const size = Buffer.concat(toWrite as Buffer[]).length - 5;
    this.writeInt2LE(metadata, 3, size);

    if ((minBytes && size < minBytes) || (maxBytes && maxBytes < size)) return false;

    await this.file.write(targetNode, Buffer.concat(toWrite as Buffer[]) as ByteString);
    return true;
  }

  /* FINDING */

  /**
   * @returns The leaf node where the given key should exist.
   * @param reverseIteration Set to true if calling from the context of prev. If true, will return the leaf node where the previous key should exist instead.
   */
  private async findLeaf(node: Node, key?: Key, reverseIteration: boolean = false): Promise<Node> {
    if (await this.isLeaf(node)) return node;
    const [p, k] = await this.internalGetContents(node);
    if (key === undefined)
      return await this.findLeaf(p[reverseIteration ? p.length - 1 : 0], undefined, reverseIteration); // find smallest (resp. biggest) value
    for (let i = 0; i < k.length - 1; i++) {
      if (reverseIteration) {
        if (this.config.compareKeys(k[i], key) < 0 && this.config.compareKeys(key, k[i + 1]) <= 0)
          return await this.findLeaf(p[i + 1], key, true);
      } else {
        if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
          return await this.findLeaf(p[i + 1], key);
      }
    }
    if (reverseIteration) {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) <= 0 ? p[0] : p[p.length - 1], key, true);
    } else {
      return await this.findLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key);
    }
  }

  /**
   * @returns The succession of nodes to the leaf where the given key should exist.
   */
  private async findPathToLeaf(node: Node, key: Key): Promise<Node[]> {
    if (await this.isLeaf(node)) return [node];
    const [p, k] = await this.internalGetContents(node);
    for (let i = 0; i < k.length - 1; i++) {
      if (this.config.compareKeys(k[i], key) <= 0 && this.config.compareKeys(key, k[i + 1]) < 0)
        return [node].concat(await this.findPathToLeaf(p[i + 1], key));
    }
    return [node].concat(
      await this.findPathToLeaf(this.config.compareKeys(key, k[0]) < 0 ? p[0] : p[p.length - 1], key),
    );
  }

  /* INSERTING */

  /**
   * Insert a key-value pair in a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be inserted.
   * @param value The value that should be inserted.
   */
  private async leafInsert(pathToTarget: Node[], key: Key, value: Value) {
    const targetNode = pathToTarget.pop()!;
    if (await this.leafInsertNonFull(targetNode, key, value)) return;
    const [newNode, minKeyInNewNode] = await this.leafInsertAndSplit(targetNode, key, value);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-pointer pair in an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the internal node (including the internal node).
   * @param key The key that should be inserted.
   * @param childNode The pointer to the child that should be inserted.
   */
  private async internalInsert(pathToTarget: Node[], key: Key, childNode: Node) {
    const targetNode = pathToTarget.pop();
    if (!targetNode) {
      // Splitting root
      const newRoot = await this.file.alloc();
      await this.internalWriteContents(newRoot, [await this.getRootNode(), childNode], [key]);
      await this.file.write(this.location, this.addressToBytes(newRoot));
      return;
    }

    if (await this.internalInsertNonFull(targetNode, key, childNode)) return;
    const [newNode, minKeyInNewNode] = await this.internalInsertAndSplit(targetNode, key, childNode);
    await this.internalInsert(pathToTarget, minKeyInNewNode, newNode);
  }

  /**
   * Insert a key-value pair in a leaf, if the node is not full.
   *
   * @returns Whether the the key-value pair was inserted.
   */
  private async leafInsertNonFull(targetNode: Node, key: Key, value: Value): Promise<boolean> {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(targetNode, key, value);
    return await this.leafWriteContents(targetNode, p, k, n, prev, undefined, this.MAX_DATA_BYTES);
  }

  /**
   * Insert a key-pointer pair in an internal node, if the node is not full.
   *
   * @returns Whether the the key-pointer pair was inserted.
   */
  private async internalInsertNonFull(targetNode: Node, key: Key, childNode: Node): Promise<boolean> {
    const [p, k] = await this.internalGetContentsWithNew(targetNode, key, childNode);
    return await this.internalWriteContents(targetNode, p, k, undefined, this.MAX_DATA_BYTES);
  }

  /**
   * Insert a key-value pair in a leaf and split it into 2 leaves.
   *
   * @returns The newly created leaf node.
   */
  private async leafInsertAndSplit(node: Node, key: Key, value: Value): Promise<[Node, Key]> {
    const [p, k, n, prev] = await this.leafGetContentsWithNew(node, key, value);
    const newNode = await this.file.alloc();
    const kvBytes = (await this.dataBytes(node)) - 8; // -8 for the "next"
    let cumBytes = 0;
    let halfWay = 0;
    while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(k[halfWay], p[halfWay++]);
    await this.leafWriteContents(node, p.slice(0, halfWay), k.slice(0, halfWay), newNode, prev);
    await this.leafWriteContents(newNode, p.slice(halfWay, p.length), k.slice(halfWay, k.length), n, node);

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, newNode);
    }

    return [newNode, k[halfWay]];
  }

  /**
   * Insert a key-pointer pair in an internal node and split the node in 2 nodes.
   *
   * @returns The newly created internal node.
   */
  private async internalInsertAndSplit(node: Node, key: Key, childNode: Node): Promise<[Node, Key]> {
    const [p, k] = await this.internalGetContentsWithNew(node, key, childNode);
    const newNode = await this.file.alloc();
    const kvBytes = await this.dataBytes(node);
    let cumBytes = 0;
    let halfWay = 0;
    while (cumBytes < kvBytes / 2) cumBytes += this.newDataBytes(k[halfWay++]) + 8;
    await this.internalWriteContents(node, p.slice(0, halfWay), k.slice(0, halfWay - 1));
    await this.internalWriteContents(newNode, p.slice(halfWay, p.length), k.slice(halfWay, k.length));
    return [newNode, k[halfWay - 1]];
  }

  /**
   * @returns The contents of a leaf, with a new key-value pair inserted in the correct place (without writing back).
   */
  private async leafGetContentsWithNew(
    targetNode: Node,
    key: Key,
    value: Value,
  ): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    // find position where key fits, insert content in same pos
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) <= 0) positionKey++;
    if (positionKey && !this.config.compareKeys(k[positionKey - 1], key)) throw new Error('Duplicate key.');
    k.splice(positionKey, 0, key);
    p.splice(positionKey, 0, value);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, with a new key-pointer pair inserted in the correct place (without writing back).
   */
  private async internalGetContentsWithNew(targetNode: Node, key: Key, childNode: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    // find position where key fits, insert node in pos+1
    let positionKey = 0;
    while (positionKey < k.length && this.config.compareKeys(k[positionKey], key) < 0) positionKey++;
    k.splice(positionKey, 0, key);
    p.splice(positionKey + 1, 0, childNode);
    return [p, k];
  }

  /* REMOVING */

  /**
   * Remove a key-value pair from a leaf, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the leaf (including the leaf).
   * @param key The key that should be removed.
   */
  private async leafRemove(pathToTarget: Node[], key: Key) {
    const targetNode = pathToTarget.pop()!;
    const next = await this.next(key, targetNode);
    if (await this.leafRemoveHalfFull(targetNode, key)) {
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
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-pointer pair from an internal node, and make necessary updates to the ancestors.
   *
   * @param pathToTarget The succession of nodes that leads to the inernal node (including the internal node).
   * @param childToRemove The pointer that should be removed.
   */
  private async internalRemove(pathToTarget: Node[], childToRemove: Node) {
    const targetNode = pathToTarget.pop()!;
    if (await this.internalRemoveHalfFull(targetNode, childToRemove)) return;
    else if (targetNode === (await this.getRootNode())) {
      return await this.rootRemoveEmpty(childToRemove);
    }

    // try redistributing
    const parentNode = pathToTarget[pathToTarget.length - 1];
    const giverNode = await this.redistributionSource(targetNode, parentNode);
    if (giverNode) return await this.internalRemoveAndRedistribute(targetNode, childToRemove, parentNode, giverNode);

    // if fails, merge + call delete on parent
    const mergeWith = await this.mergeCompanion(targetNode, parentNode);
    const deletedNode = await this.internalRemoveAndMerge(targetNode, mergeWith, parentNode, childToRemove);
    await this.file.free(deletedNode);
    await this.internalRemove(pathToTarget, deletedNode);
  }

  /**
   * Remove a key-value pair from an leaf node, if it is at least half-full or the root.
   *
   * @param key The key that should be removed.
   *
   * @returns Whether the key-value pair has been removed.
   */
  private async leafRemoveHalfFull(targetNode: Node, key: Key): Promise<boolean> {
    const [p, k, n, prev] = await this.leafGetContentsWithoutRemoved(targetNode, key);
    return await this.leafWriteContents(
      targetNode,
      p,
      k,
      n,
      prev,
      (await this.getRootNode()) === targetNode ? 0 : this.MAX_DATA_BYTES / 3,
    );
  }

  /**
   * Remove a key-pointer pair from an internal node, if it is at least half-full or the root that doesn't become entirely empty.
   *
   * @param childToRemove The pointer that should be removed.
   *
   * @returns Whether the key-pointer pair has been removed.
   */
  private async internalRemoveHalfFull(targetNode: Node, childToRemove: Node): Promise<boolean> {
    const [p, k] = await this.internalGetContentsWithoutRemoved(targetNode, childToRemove);
    return this.internalWriteContents(
      targetNode,
      p,
      k,
      (await this.getRootNode()) === targetNode ? 9 : this.MAX_DATA_BYTES / 3,
    );
  }

  /**
   * Remove a key-pointer pair from the root, given that the root will become empty after this removal, and replace the root.
   *
   * @param childToRemove The pointer that should be removed
   */
  private async rootRemoveEmpty(childToRemove: Node) {
    const oldRoot = await this.getRootNode();
    const [p] = await this.internalGetContentsWithoutRemoved(oldRoot, childToRemove);
    const newRoot = p[0];
    await this.file.free(oldRoot);
    await this.file.write(this.location, this.addressToBytes(newRoot));
  }

  /**
   * Remove a key-value pair from a leaf, and redistribute contents from a neighboring leaf
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-value pair should be removed.
   * @param keyToRemove The key that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring leaf that is giving contents to targetNode (its parent should also be parentNode).
   */
  private async leafRemoveAndRedistribute(targetNode: Node, keyToRemove: Key, parentNode: Node, giverNode: Node) {
    const [p, k, next, prev] = await this.leafGetContents(targetNode);
    const idxToRemove = k.findIndex((x) => this.config.compareKeys(x, keyToRemove) === 0);
    p.splice(idxToRemove, 1);
    k.splice(idxToRemove, 1);
    const [giverP, giverK, giverNext, giverPrev] = await this.leafGetContents(giverNode);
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

    await this.leafWriteContents(targetNode, p, k, next, prev);
    await this.leafWriteContents(giverNode, giverP, giverK, giverNext, giverPrev);
    await this.internalWriteContents(parentNode, parentP, parentK);
  }

  /**
   * Remove a key-pointer pair from an internal node, and redistribute contents from a neighboring node
   * so that all nodes are at least half-full.
   *
   * @param targetNode The node from which the key-pointer pair should be removed.
   * @param childToRemove The pointer that should be removed.
   * @param parentNode The parent of targetNode.
   * @param giverNode The neighboring node that is giving contents to targetNode (its parent should also be parentNode).
   */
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

  /**
   * Remove a key-value pair from a leaf node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param keyToRemove The key to remove.
   * @returns The deleted leaf.
   */
  private async leafRemoveAndMerge(nodeToRemoveFrom: Node, otherNode: Node, keyToRemove: Key): Promise<Node> {
    const [pRem, kRem, nRem, prevRem] = await this.leafGetContentsWithoutRemoved(nodeToRemoveFrom, keyToRemove);
    const [pOther, kOther, nOther, prevOther] = await this.leafGetContents(otherNode);

    const [target, deleted, p, k, n, prev] =
      nRem === otherNode
        ? [nodeToRemoveFrom, otherNode, pRem.concat(pOther), kRem.concat(kOther), nOther, prevRem] // merging other into rem
        : [otherNode, nodeToRemoveFrom, pOther.concat(pRem), kOther.concat(kRem), nRem, prevOther]; // merging rem into other

    // update prev of next node
    if (n) {
      const [pNext, kNext, nNext] = await this.leafGetContents(n);
      await this.leafWriteContents(n, pNext, kNext, nNext, target);
    }

    await this.leafWriteContents(target, p, k, n, prev);
    return deleted;
  }

  /**
   * Remove a key-pointer pair from an internal node, and merge contents with a neighboring node.
   * One of the nodes gets deleted, the other has all the contents.
   *
   * @param nodeToRemoveFrom The node from which the key-pointer pair should be removed.
   * @param otherNode The neighboring node that is the partner in the merge (it should be a sibling of nodeToRemoveFrom)
   * @param parentNode The parent node of nodeToRemoveFrom and otherNode
   * @param childToRemove The pointer to remove.
   * @returns The deleted leaf.
   */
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

  /**
   * @returns The contents of a leaf, without a key-value pair (without writing back).
   *
   * @param key The key of the key-value pair that shouldn't appear in the result.
   */
  private async leafGetContentsWithoutRemoved(targetNode: Node, key: Key): Promise<[Value[], Key[], Node, Node]> {
    const [p, k, n, prev] = await this.leafGetContents(targetNode);
    const idx = k.findIndex((x) => this.config.compareKeys(x, key) === 0);
    if (idx === -1) throw Error('Trying to remove inexistant key.');
    p.splice(idx, 1);
    k.splice(idx, 1);
    return [p, k, n, prev];
  }

  /**
   * @returns The contents of an internal node, without a key-pointer pair (without writing back).
   *
   * @param childToRemove The pointer of the key-pointer pair that shouldn't appear in the result.
   */
  private async internalGetContentsWithoutRemoved(targetNode: Node, childToRemove: Node): Promise<[Node[], Key[]]> {
    const [p, k] = await this.internalGetContents(targetNode);
    const idx = p.indexOf(childToRemove);
    p.splice(idx, 1);
    k.splice(idx - 1, 1);
    return [p, k];
  }

  /**
   * Replace the mention of oldKey by newKey in the given succession of nodes (and write back).
   *
   * @param pathToTarget The path to the leaf node (excluding the leaf node itself)
   */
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

  /**
   * @returns The sibling node that can give contents to targetNode, if any.
   */
  private async redistributionSource(targetNode: Node, parentNode: Node): Promise<Node | undefined> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    let leftSibling = idxTarget - 1 >= 0 ? p.at(idxTarget - 1) : undefined;
    let dataBytesLeft = 0;
    if (leftSibling) {
      dataBytesLeft = (await this.dataBytes(leftSibling)) - (await this.borrowedElementBytes(leftSibling, -1));
      if (dataBytesLeft < this.MAX_DATA_BYTES / 3) leftSibling = undefined;
    }

    let rightSibling = p.at(idxTarget + 1);
    let dataBytesRight = 0;
    if (rightSibling) {
      dataBytesRight = (await this.dataBytes(rightSibling)) - (await this.borrowedElementBytes(rightSibling, 0));
      if (dataBytesRight < this.MAX_DATA_BYTES / 3 || dataBytesLeft >= dataBytesRight) rightSibling = undefined;
    }

    return rightSibling || leftSibling;
  }

  private async borrowedElementBytes(node: Node, at: number): Promise<number> {
    if (await this.isLeaf(node)) {
      const [p, k] = await this.leafGetContents(node);
      return this.config.keyToBytes(k.at(at)!).length + this.config.valueToBytes(p.at(at)!).length;
    } else {
      const [_, k] = await this.internalGetContents(node);
      return this.config.keyToBytes(k.at(at)!).length + 8;
    }
  }

  /**
   * @returns The sibling node that can merge with targetNode
   */
  private async mergeCompanion(targetNode: Node, parentNode: Node): Promise<Node> {
    const [p] = await this.internalGetContents(parentNode);
    const idxTarget = p.indexOf(targetNode);

    const leftSibling = idxTarget - 1 >= 0 && p.at(idxTarget - 1);
    const dataBytesLeft = leftSibling && (await this.dataBytes(leftSibling));

    const rightSibling = p.at(idxTarget + 1);
    const dataBytesRight = rightSibling && (await this.dataBytes(rightSibling));

    if (!dataBytesLeft) return rightSibling!;
    if (!dataBytesRight) return leftSibling;
    return dataBytesLeft < dataBytesRight ? leftSibling : rightSibling;
  }
}

export class BTree<Key, Value> extends OptimallyFilledBPlusTree<Key, Value> {}
