import {
  rowAt,
  ordered,
  relocate,
  dropPosition,
  insertCopies,
  stepRows,
  canStep,
  replaceRows,
} from './layer-tree.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
const tree = [
  { name: 'A' },
  { name: 'B', children: [{ name: 'C' }, { name: 'D', children: [{ name: 'E' }, { name: 'F' }] }] },
  { name: 'G', children: [{ name: 'H' }] },
  { name: 'I' },
]
const all = (stack, path = []) =>
  stack.flatMap((l, i) => [[...path, i], ...all(l.children ?? [], [...path, i])])
const paths = all(tree)
function names(s) {
  return all(s.layers)
    .map((p) => rowAt(s, p).layer.name)
    .sort()
    .join('')
}
const make = (picked) => ({ layers: structuredClone(tree), picked, anchor: picked[0] })
test('Drag, duplicate, group and reorder every selection of a nested nine-row tree', () => {
  let count = 0
  for (let n = 1; n < 2 ** paths.length; n++) {
    const picks = paths.filter((_, i) => n & (1 << i))
    const start = make(picks)
    const selected = ordered(start).map((r) => r.layer.name)
    const test = (s) =>
      assert.deepEqual(
        ordered(s)
          .map((r) => r.layer.name)
          .sort(),
        selected.toSorted(),
      )
    for (const target of paths)
      for (const where of ['above', 'below', 'inside']) {
        const s = make(picks),
          rows = ordered(s)
        if (!dropPosition(s, rows, target, where)) continue
        relocate(s, rows, target, where)
        test(s)
        assert.equal(names(s), 'ABCDEFGHI')
        count++
      }
    for (const dir of [-1, 1]) {
      const s = make(picks),
        rows = ordered(s)
      if (!canStep(rows, dir)) continue
      stepRows(s, rows, dir)
      test(s)
      assert.equal(names(s), 'ABCDEFGHI')
    }
    const copies = make(picks)
    insertCopies(copies, ordered(copies), (l) => structuredClone(l))
    test(copies)
    const grouping = make(picks),
      rows = ordered(grouping)
    replaceRows(grouping, rows, [{ name: 'J', children: rows.map((r) => r.layer) }])
    assert.equal(names(grouping), 'ABCDEFGHIJ')
    assert.equal(rowAt(grouping).layer.name, 'J')
  }
  assert.ok(count > 0)
})
test('Reject cyclic moves and protect the locked background', () => {
  const s = make([[1]])
  s.layers[0].nameSource = 'bgnd'
  for (const placement of ['above', 'inside', 'below']) {
    assert.equal(dropPosition(s, ordered(s), [1, 1], placement), undefined)
    assert.equal(dropPosition(s, ordered(s, [[0]]), [2], placement), undefined)
  }
  assert.equal(dropPosition(s, ordered(s, [[2]]), [0], 'below'), undefined)
  assert.ok(dropPosition(s, ordered(s, [[2]]), [0], 'above'))
})
