// @author Petar Vitorac
// @date 2024-11-10

import assert from 'node:assert';
import { BLOCK_SIZE, type ByteString, type VirtualAddress } from './freeblockfile.mjs';
import type { File } from './mockfile.mjs';

/**
 * Represents the interface for configuring a BTree.
 */
export interface BTreeConfig<Key, Value> {
  /**
   * Returns a number less than zero, equal to zero,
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
   * Converts the given ByteString to a key.
   */
  bytesToKey(bytes: ByteString): Key;

  /**
   * Converts the given ByteString to a value.
   */
  bytesToValue(bytes: ByteString): Value;

  /**
   * The maximal size of the ByteString that
   * keyToBytes can return.
   */
  readonly keySize: number;

  /**
   * The maximal size of the ByeString that
   * valueToBytes can return.
   */
  readonly valueSize: number;
}

export type NodePointer = VirtualAddress;

export class BTree<Key, Value> {
  private config: BTreeConfig<Key, Value>;
  private mockStorage: [Key, Value][] = [];
  private root: NodePointer | undefined;

  /**
   * Creates the BTree object that lives in the provided file.
   * If root is provided, this BTree handles the already-existing
   * BTree at that location. Otherwise, it starts form an empty BTree.
   *
   * The following should hold:
   * 3 * config.keySize + 3 * config.valueSize <= BLOCK_SIZE
   */
  constructor(config: BTreeConfig<Key, Value>, _file: File, root?: NodePointer) {
    assert(3 * config.keySize + 3 * config.valueSize <= BLOCK_SIZE);
    this.config = config;
    this.root = root;
  }

  /**
   * Returns the address of the root of the BTree in its file, if not empty.
   */
  getRoot(): NodePointer | undefined {
    return this.root;
  }

  /**
   * Inserts a key-value pair in the BTree.
   * The key can't already be present in the BTree.
   */
  insert(key: Key, value: Value): void {
    if (this.mockStorage.filter((kv) => kv[0] === key).length) throw new Error('key already present');
    this.mockStorage.push([key, value]);
    this.mockStorage.sort((a, b) => this.config.compareKeys(a[0], b[0]));
  }

  /**
   * Removes the key-value pair having the given key.
   */
  remove(key: Key): void {
    this.mockStorage = this.mockStorage.filter((kv) => kv[0] !== key);
  }

  /**
   * Gets the key-value tree having the given key.
   * If the given key is not present, returns undefined.
   */
  get(key: Key): Value | undefined {
    return this.mockStorage.filter((kv) => kv[0] === key)[0]?.[1];
  }

  /**
   * Gets the key-value pair whose key is the smallest key in the btree
   * that is bigger than the given key.
   */
  next(key?: Key): [Key, Value] | undefined {
    if (!key) return this.mockStorage[0];
    let pos = -1;
    for (let i = 0; i < this.mockStorage.length; i++) {
      if (this.config.compareKeys(this.mockStorage[i][0], key) > 0) {
        pos = i;
        break;
      }
    }
    return this.mockStorage[pos];
  }
}

/*

This file provides an outline and test suite for an implementation of a 2-3-tree algorithm. Completing this algorithm is a
good way to bootstrap your B-tree implementation. (A 2-3-tree is a special case of a B-tree.)

Note: this outline and test suite is for an implementation where the values in the interior nodes are duplicates of values
that also appear in leaf nodes. It therefore corresponds to a B+-tree rather than a B-tree. For this project, you may choose
to implement either a B-tree or a B+-tree (or any other data structure that offers the specified performance). In the material
we provide, we often use "B-tree" and "B+-tree" interchangeably. Both are perfectly balanced trees with a variable number of
children per interior node.

*/

type LeafNode = string;
/**
 * An interior node is an array of odd length, where the elements at even indices are either string values (i.e. leaf nodes)
 * or child interior nodes, and each element at odd index i is a string value v such that the values in the subtree rooted
 * at index i - 1 are not greater than v, and the values in the subtree rooted at index i + 1 are greater than v.
 *
 * In a 2-3-tree, all interior nodes have either two or three children.
 */
type InteriorNode = (Node | string)[];
type Node = LeafNode | InteriorNode;
/**
 * `null` represents the empty tree.
 */
type Tree = Node | null;

/**
 * Returns an updated version of the interior node, which may be overfull (more than 3 children/5 elements).
 *
 * If the node's children are themselves interior nodes, this function calls itself recursively on the appropriate child.
 * Then, it replaces the child by the recursive call's result (after splitting it if it is overfull).
 */
function insertIntoSubtree(_node: InteriorNode, _value: string): InteriorNode {
  throw new Error('Not yet implemented');
}

/**
 * If the tree is an interior node, calls insertIntoSubtree on it. Then, if the result is overfull, it splits it into multiple nodes.
 */
function insert(_tree: Tree, _value: string): Tree {
  throw new Error('Not yet implemented');
}

/**
 * Returns an updated version of the interior node, which may be underfull (just 1 child/element).
 *
 * If the node's children are themselves interior nodes, this function calls itself recursively on the appropriate child.
 * Then, if the child is underfull:
 * - if it has a predecessor and the predecessor has size 2, it is merged with the predecessor
 * - if it has a predecessor and the predecessor has size 3, the predecessor's last child is split off and added to the front of the child.
 * - otherwise, it must have a successor. If it has size 2, it is merged with the successor.
 * - otherwise, the successor has size 3. The successor's first child is split off and added to the end of the child.
 */
function deleteFromSubtree(_node: InteriorNode, _value: string): InteriorNode {
  throw new Error('Not yet implemented');
}

/**
 * If the tree is an interior node, calls deleteFromSubtree on it. Then, if the result is underfull,
 * it uses the sole child node as the new root node.
 */
function delete_(_tree: Tree, _value: string): Tree {
  throw new Error('Not yet implemented');
}

<<<<<<< HEAD
export const _unusedForNow = [deleteFromSubtree, insertIntoSubtree];

process.nextTick(() => {
  let tree: Tree = null;
  tree = insert(tree, 'hello');
  assert.deepEqual(tree, 'hello');
  tree = insert(tree, 'world');
  assert.deepEqual(tree, ['hello', 'hello', 'world']);
  tree = insert(tree, 'zzz');
  assert.deepEqual(tree, ['hello', 'hello', 'world', 'world', 'zzz']);
  tree = insert(tree, 'lazy');
  assert.deepEqual(tree, [['hello', 'hello', 'lazy'], 'lazy', ['world', 'world', 'zzz']]);
  tree = insert(tree, 'my');
  assert.deepEqual(tree, [['hello', 'hello', 'lazy'], 'lazy', ['my', 'my', 'world', 'world', 'zzz']]);
  tree = insert(tree, 'sweet');
  assert.deepEqual(tree, [
    ['hello', 'hello', 'lazy'],
    'lazy',
    ['my', 'my', 'sweet'],
    'sweet',
    ['world', 'world', 'zzz'],
  ]);
  tree = insert(tree, 'so');
  assert.deepEqual(tree, [
    ['hello', 'hello', 'lazy'],
    'lazy',
    ['my', 'my', 'so', 'so', 'sweet'],
    'sweet',
    ['world', 'world', 'zzz'],
  ]);
  tree = insert(tree, 'oh');
  assert.deepEqual(tree, [
    [['hello', 'hello', 'lazy'], 'lazy', ['my', 'my', 'oh']],
    'oh',
    [['so', 'so', 'sweet'], 'sweet', ['world', 'world', 'zzz']],
  ]);
=======
export const _unusedForNow = [deleteFromSubtree, insertIntoSubtree, delete_, insert];
>>>>>>> main

import { fileURLToPath } from 'url';
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.nextTick(() => {
    let tree: Tree = null;
    tree = insert(tree, 'hello');
    assert.deepEqual(tree, 'hello');
    tree = insert(tree, 'world');
    assert.deepEqual(tree, ['hello', 'hello', 'world']);
    tree = insert(tree, 'zzz');
    assert.deepEqual(tree, ['hello', 'hello', 'world', 'world', 'zzz']);
    tree = insert(tree, 'lazy');
    assert.deepEqual(tree, [['hello', 'hello', 'lazy'], 'lazy', ['world', 'world', 'zzz']]);
    tree = insert(tree, 'my');
    assert.deepEqual(tree, [['hello', 'hello', 'lazy'], 'lazy', ['my', 'my', 'world', 'world', 'zzz']]);
    tree = insert(tree, 'sweet');
    assert.deepEqual(tree, [
      ['hello', 'hello', 'lazy'],
      'lazy',
      ['my', 'my', 'sweet'],
      'sweet',
      ['world', 'world', 'zzz'],
    ]);
    tree = insert(tree, 'so');
    assert.deepEqual(tree, [
      ['hello', 'hello', 'lazy'],
      'lazy',
      ['my', 'my', 'so', 'so', 'sweet'],
      'sweet',
      ['world', 'world', 'zzz'],
    ]);
    tree = insert(tree, 'oh');
    assert.deepEqual(tree, [
      [['hello', 'hello', 'lazy'], 'lazy', ['my', 'my', 'oh']],
      'oh',
      [['so', 'so', 'sweet'], 'sweet', ['world', 'world', 'zzz']],
    ]);

    tree = delete_(tree, 'oh');
    assert.deepEqual(tree, [
      ['hello', 'hello', 'lazy', 'lazy', 'my'],
      'oh',
      ['so', 'so', 'sweet'],
      'sweet',
      ['world', 'world', 'zzz'],
    ]);
    tree = delete_(tree, 'so');
    assert.deepEqual(tree, [
      ['hello', 'hello', 'lazy'],
      'lazy',
      ['my', 'oh', 'sweet'],
      'sweet',
      ['world', 'world', 'zzz'],
    ]);
  });
}
