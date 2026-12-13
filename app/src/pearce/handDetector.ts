import { FilesetResolver, HandLandmarker } from '@mediapipe/tasks-vision'

// Keep the GPU available for the CAD scene. The WASM CPU delegate can run
// independently of WebGL rendering, including during the first inference.
export async function createHandDetector(): Promise<HandLandmarker> {
  const vision = await FilesetResolver.forVisionTasks('/mediapipe/wasm')
  return HandLandmarker.createFromOptions(vision, {
    baseOptions: { modelAssetPath: '/mediapipe/hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numHands: 2,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.6,
    minTrackingConfidence: 0.5,
  })
}
