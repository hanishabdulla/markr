import test from 'node:test'
import assert from 'node:assert/strict'
import { HandTracker } from './handTracker'
import { classifyHandSample } from './pose'

function hand(x = 0.5, pose: 'pinch' | 'open' | 'fist' = 'pinch') {
  const points = Array.from({ length: 21 }, () => ({ x, y: 0.5, z: 0, visibility: 1 }))
  points[0].y = 0.8
  points[5].x -= 0.1
  points[17].x += 0.1
  for (const i of [5, 9, 17]) points[i].y = 0.6
  for (const i of [4, 8, 12, 16, 20]) points[i].y = pose === 'open' ? 0.3 : 0.75
  if (pose === 'pinch') points[4].y = points[8].y = 0.53
  points[4].x += pose === 'open' ? 0.16 : 0.01
  return points
}

function fixture() {
  const tracker = new HandTracker({} as HTMLVideoElement)
  const input = tracker as unknown as {
    reconcileSlots(samples: ReturnType<typeof classifyHandSample>[], image: ReturnType<typeof hand>[],
      world: ReturnType<typeof hand>[], now: number): void
  }
  const feed = (now: number, ...hands: ReturnType<typeof hand>[]) => {
    input.reconcileSlots(hands.map((p, id) => classifyHandSample(id, p, p, false)), hands, hands, now)
  }
  return { tracker, feed }
}

test('Fists cannot engage a pinch, while a pinched index forward of the knuckles can', () => {
  const { tracker, feed } = fixture()
  for (const t of [100, 133, 166, 200]) feed(t, hand(0.5, 'fist'))
  const fist = tracker.getSnapshot(200).hands[0]
  assert.equal(fist.pose, 'fist')
  assert.equal(fist.pinching, false)
  feed(233, hand())
  feed(266, hand())
  assert.equal(tracker.getSnapshot(266).hands[0].pinching, true)
})

test('Motion progresses even when every display tick coincides with a new detection', () => {
  const { tracker, feed } = fixture()
  feed(100, hand())
  const start = tracker.getSnapshot(100).hands[0].x
  for (let i = 1; i <= 10; i++) {
    feed(100 + 33 * i, hand(0.5 - i * 0.015))
    tracker.getSnapshot(100 + 33 * i)
  }
  const moved = tracker.getSnapshot(430).hands[0]
  assert.ok(moved.x - start > 0.15)
  assert.equal(moved.id, 1)
})

test('A missed camera sample holds the grip still, a stalled camera expires it and reacquires cleanly', () => {
  const { tracker, feed } = fixture()
  for (const t of [100, 133, 166, 200]) feed(t, hand())
  const { id, x } = tracker.getSnapshot(215).hands[0]
  feed(233)
  const held = tracker.getSnapshot(240).hands[0]
  assert.equal(held.present, true)
  assert.equal(held.x, x)
  feed(266, hand())
  assert.equal(tracker.getSnapshot(266).hands[0].id, id)
  assert.equal(tracker.getSnapshot(460).activeCount, 0)
  feed(466, hand())
  const fresh = tracker.getSnapshot(467).hands.find(h => h.present)!
  assert.notEqual(fresh.id, id)
  assert.equal(fresh.pinching, false)
})

test('Opening the pinch does not drag the model during the release grace period', () => {
  const { tracker, feed } = fixture()
  for (const t of [100, 133, 166, 200]) feed(t, hand())
  const { x, y } = tracker.getSnapshot(220).hands[0]
  for (const t of [233, 266, 300]) {
    feed(t, hand(0.5, 'open'))
    const current = tracker.getSnapshot(t + 15).hands[0]
    assert.equal(current.x, x)
    assert.equal(current.y, y)
  }
  assert.equal(tracker.getSnapshot(315).hands[0].pinching, false)
})

test('A new hand across the image cannot turn a lost pinch into a two-hand gesture', () => {
  const { tracker, feed } = fixture()
  for (const t of [100, 133, 166, 200]) feed(t, hand(0.25))
  feed(233, hand(0.75))
  assert.equal(tracker.getSnapshot(240).activeCount, 1)
  assert.equal(tracker.getSnapshot(240).hands.find(h => h.present)?.pinching, false)
})
