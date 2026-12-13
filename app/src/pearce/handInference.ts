import type { DetectorReply, HandDetection } from './handDetector.worker'

type Detect = (video: HTMLVideoElement, timestamp: number) => Promise<HandDetection>

async function startWorker(signal: AbortSignal): Promise<Detect> {
  const worker = new Worker(new URL('./handDetector.worker.ts', import.meta.url))
  // HandTracker only submits a new frame when the previous request has settled.
  let rejectPending: ((error: Error) => void) | undefined
  function close() {
    worker.terminate()
    rejectPending?.(new Error('Hand detection interrupted'))
    signal.removeEventListener('abort', close)
  }
  signal.addEventListener('abort', close, { once: true })
  worker.onerror = close
  worker.onmessageerror = close

  function nextReply(timeoutMs: number): Promise<DetectorReply> {
    return new Promise<DetectorReply>((resolve, reject) => {
      const timer = setTimeout(close, timeoutMs)
      rejectPending = error => {
        clearTimeout(timer)
        reject(error)
      }
      worker.onmessage = ({ data }: MessageEvent<DetectorReply>) => {
        clearTimeout(timer)
        rejectPending = undefined
        resolve(data)
      }
    })
  }

  try {
    if ((await nextReply(30000)).type !== 'ready') throw new Error('Detector unavailable')
  } catch (error) {
    close()
    throw error
  }

  return async (video, timestamp) => {
    try {
      const frame = typeof VideoFrame === 'function'
        ? new VideoFrame(video, { timestamp: Math.round(timestamp * 1000) })
        : await createImageBitmap(video)
      try {
        signal.throwIfAborted()
        worker.postMessage({ frame, timestamp }, [frame])
      } catch (error) {
        frame.close()
        throw error
      }
      const reply = await nextReply(2000)
      if (reply.type !== 'result') throw new Error('Frame detection failed')
      return reply.result
    } catch (error) {
      close()
      throw error
    }
  }
}

// Some browsers lack worker WebGL, transferable frames, or OffscreenCanvas.
// Fall back once to the same local model without reopening the webcam.
export async function startHandInference(signal: AbortSignal): Promise<Detect> {
  async function startLocal(): Promise<Detect> {
    signal.throwIfAborted()
    const { createHandDetector } = await import('./handDetector')
    const detector = await createHandDetector()
    if (signal.aborted) {
      detector.close()
      signal.throwIfAborted()
    }
    signal.addEventListener('abort', () => detector.close(), { once: true })
    return async (video, timestamp) => detector.detectForVideo(video, timestamp)
  }

  if (typeof OffscreenCanvas === 'undefined' || typeof Worker === 'undefined') return startLocal()
  let detect: Detect
  try {
    detect = await startWorker(signal)
  } catch {
    return startLocal()
  }
  let local: Detect | undefined
  return async (video, timestamp) => {
    if (local) return local(video, timestamp)
    try {
      return await detect(video, timestamp)
    } catch {
      local = await startLocal()
      return local(video, timestamp)
    }
  }
}
