// The sidebar tree: what rows are drawn, at what level, and what a folded folder
// hides. The DOM is browser-only, but this shape is not, so the nesting and the
// aria numbers are checked here rather than by eye.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { loadFns } from './helpers/load-app-fns.mjs';

const { sidebarView, folderTree, folderLookup } = loadFns(
  ['sidebarView', 'folderTree', 'folderLookup', 'mapOrder'],
  { MAX_FOLDER_DEPTH: 10 },
);

// Pre-order lines, as "id@level" with a folded folder marked: "a@1! / a/b@2 / a:m@2".
function lines(nodes) {
  const out = [];
  const walk = (node, prefix) => {
    const path = prefix ? prefix + '/' + node.id : node.id;
    out.push(path + '@' + node.level + (node.kind === 'folder' && !node.expanded ? '!' : ''));
    for (const child of node.children) walk(child, path);
  };
  for (const n of nodes) walk(n, '');
  return out;
}

const folder = (id, over = {}) => ({ id, name: 'F ' + id, parentId: null, updated: 100, ...over });
const map = (id, folderId, over = {}) => ({ id, title: 'M ' + id, updated: 100, ...(folderId ? { folderId } : {}), ...over });
const tree = (folders, maps) => folderTree(folders, maps);
const none = () => false;

describe('sidebarView - nesting and levels', () => {
  test('folders come before the maps inside them, and the level counts from one', () => {
    const view = sidebarView(tree(
      [folder('a'), folder('b', { parentId: 'a' })],
      [map('m1', 'a'), map('m2', 'b'), map('loose')],
    ), none, null);
    assert.deepEqual(lines(view), ['a@1', 'a/b@2', 'a/b/m2@3', 'a/m1@2', 'loose@1']);
  });

  test('a map filed in a deleted folder is drawn where the tree puts it', () => {
    const view = sidebarView(tree(
      [folder('a'), folder('dead', { parentId: 'a', deletedAt: 5 })],
      [map('m1', 'dead')],
    ), none, null);
    assert.deepEqual(lines(view), ['a@1', 'a/m1@2'], 'under the live folder above it');
  });

  test('a map in no folder sits at the top level, after the folders', () => {
    const view = sidebarView(tree([folder('a')], [map('m1'), map('m2', 'a')]), none, null);
    assert.deepEqual(lines(view), ['a@1', 'a/m2@2', 'm1@1']);
  });
});

describe('sidebarView - what a fold hides', () => {
  test('a collapsed folder keeps its children out of the list, and says it has some', () => {
    const view = sidebarView(tree(
      [folder('a'), folder('b', { parentId: 'a' })],
      [map('m1', 'a'), map('m2', 'b')],
    ), id => id === 'a', null);
    assert.deepEqual(lines(view), ['a@1!'], 'nothing under it is drawn');
    assert.equal(view[0].hasKids, true);
    assert.equal(view[0].expanded, false);
  });

  test('a leaf folder is not markable as expandable', () => {
    const view = sidebarView(tree([folder('empty')], []), none, null);
    assert.equal(view[0].hasKids, false);
    assert.equal(view[0].expanded, true, 'a leaf is never folded');
  });

  test('folding a child leaves its parent open', () => {
    const view = sidebarView(tree(
      [folder('a'), folder('b', { parentId: 'a' })],
      [map('m1', 'b')],
    ), id => id === 'b', null);
    assert.deepEqual(lines(view), ['a@1', 'a/b@2!']);
  });
});

describe('sidebarView - row state', () => {
  test('the open map is the active row, wherever it is filed', () => {
    const view = sidebarView(tree([folder('a')], [map('m1', 'a'), map('m2')]), none, 'm1');
    const active = [];
    const walk = n => { if (n.active) active.push(n.id); n.children.forEach(walk); };
    view.forEach(walk);
    assert.deepEqual(active, ['m1']);
  });

  test('a pinned map keeps its pin, so the row can show it', () => {
    const view = sidebarView(tree([], [map('m1', null, { pinned: true })]), none, null);
    assert.equal(view[0].pinned, true);
    assert.equal(view[0].kind, 'map');
  });

  test('a row without a title or a name still has a label', () => {
    const view = sidebarView(tree([folder('a', { name: '' })], [map('m1', 'a', { title: '' })]), none, null);
    assert.equal(view[0].label, 'Folder');
    assert.equal(view[0].children[0].label, 'Untitled');
  });
});
