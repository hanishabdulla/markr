// Run against a local production build with VITE_AUTH0_DOMAIN and VITE_AUTH0_CLIENT_ID empty.
// Chrome's test camera feeds real MediaPipe. Scripted gestures exercise the renderer concurrently.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { chromium } from 'playwright'

const base = process.env.BASE_URL || 'http://localhost:4173'
const chrome = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
const browser = await chromium.launch({
  executablePath: existsSync(chrome) ? chrome : undefined,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])],
})
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 } })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (/violates.*Content Security Policy/i.test(message.text())) errors.push(message.text())
  })
  await page.goto(new URL('/?pearce=1', base).href)
  await page.waitForFunction(() => window.__pearceCopilot?.getState().partCount > 0)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  const toggle = page.locator('.markr-header').getByRole('button', { name: /hands/i })
  const tracking = () => page.waitForFunction(() => window.__pearcePerf.getSnapshot().trackingFps >= 3)
  const worker = () => page.workers().find(w => w.url().includes('handDetector.worker'))
  const track = () => page.locator('.pearce-hidden-video').evaluateHandle(video => video.srcObject.getVideoTracks()[0])
  await toggle.click()
  await tracking()
  assert.ok(worker(), 'MediaPipe should run in the dedicated worker')
  const first = await track()
  await page.evaluate(() => {
    window.__pearcePerf.reset()
    window.__pearcePerf.setSyntheticGesture('rotate')
  })
  await page.waitForTimeout(3500)
  const stats = await page.evaluate(() => window.__pearcePerf.getSnapshot())
  console.log('Camera and rotation', stats)
  assert.ok(stats.fps > 0 && stats.trackingFps > 0 && stats.triangles > 0)
  await page.evaluate(() => window.__pearcePerf.setSyntheticGesture('none'))
  await toggle.click()
  assert.equal(await first.evaluate(track => track.readyState), 'ended')
  await page.evaluate(() => window.__pearcePerf.reset())

  // Reopen from the service worker cache, then simulate an interrupted webcam.
  await page.context().setOffline(true)
  await toggle.click()
  await tracking()
  assert.ok(worker(), 'Worker should restart offline')
  const second = await track()
  await second.evaluate(track => track.dispatchEvent(new Event('ended')))
  await page.getByText(/Camera disconnected/).waitFor()
  assert.equal(await second.evaluate(track => track.readyState), 'ended')
  assert.equal(await toggle.getAttribute('aria-pressed'), 'false')

  // Exercise the compatibility path without a worker or video frame callbacks.
  await page.context().setOffline(false)
  await page.evaluate(() => {
    window.__pearcePerf.reset()
    window.Worker = undefined
    HTMLVideoElement.prototype.requestVideoFrameCallback = undefined
  })
  await toggle.click()
  await tracking()
  assert.equal(worker(), undefined)
  const third = await track()
  await page.getByRole('button', { name: 'Close viewer', exact: true }).click()
  await page.locator('.markr-workspace').waitFor({ state: 'detached' })
  assert.equal(await third.evaluate(track => track.readyState), 'ended')
  assert.deepEqual(errors, [])
  console.log('Worker, offline restart, camera interruption, fallback and cleanup passed')
} finally {
  await browser.close()
}
