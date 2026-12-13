import type { HandLandmarkerResult } from '@mediapipe/tasks-vision'

export type HandDetection = Pick<HandLandmarkerResult, 'landmarks' | 'worldLandmarks'>
export type DetectorReply = { type: 'ready' } | { type: 'error' } | { type: 'result'; result: HandDetection }

// MediaPipe loads its WASM glue with importScripts, which requires a classic
// worker. Dynamic import also works in Vite dev, before the production bundle.
async function initialize() {
  const { createHandDetector } = await import('./handDetector')
  const detector = await createHandDetector()
  self.onmessage = ({ data }: MessageEvent<{ frame: ImageBitmap | VideoFrame; timestamp: number }>) => {
    try {
      const { landmarks, worldLandmarks } = detector.detectForVideo(data.frame, data.timestamp)
      self.postMessage({ type: 'result', result: { landmarks, worldLandmarks } } satisfies DetectorReply)
    } catch {
      self.postMessage({ type: 'error' } satisfies DetectorReply)
    } finally {
      data.frame.close()
    }
  }
  self.postMessage({ type: 'ready' } satisfies DetectorReply)
}

void initialize().catch(() => self.postMessage({ type: 'error' } satisfies DetectorReply))
