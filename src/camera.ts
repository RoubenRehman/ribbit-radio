/** Small on purpose: every viewer gets their own copy from your upload. */
export function openCamera(): Promise<MediaStream> {
  return navigator.mediaDevices.getUserMedia({
    video: {width: {ideal: 640}, height: {ideal: 360}, frameRate: {ideal: 24, max: 30}, facingMode: 'user'}
  })
}

export function describeCameraError(error: unknown): string {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError':
      return 'Your browser is blocking the camera. Allow it for this site in the address bar, then try again.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'No camera found. Plug one in, then try again.'
    case 'NotReadableError':
      return 'Another program is using your camera. Close it, then try again.'
    default:
      return 'The camera couldn’t be started. Voice still works.'
  }
}
