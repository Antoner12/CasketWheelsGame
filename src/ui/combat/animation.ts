export function reducedMotion(): boolean {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export async function playAnimation(
  element: HTMLElement,
  frames: Keyframe[],
  timing: KeyframeAnimationOptions,
  signal: AbortSignal,
): Promise<void> {
  if (signal.aborted) return;

  const animation = element.animate(frames, timing);
  const cancel = () => animation.cancel();
  signal.addEventListener('abort', cancel, { once: true });

  try {
    await animation.finished;
  } catch (error) {
    if (!signal.aborted) throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
