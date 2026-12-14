import * as THREE from 'three';

/**
 * Probes WebGL context for SwiftShader / software rasterizer so Three.js viewports
 * stay responsive in headless or CPU-only environments without altering scene content.
 */
export function detectSoftwareWebGL(renderer: THREE.WebGLRenderer): boolean {
  try {
    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg
      ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) || '')
      : String(gl.getParameter(gl.RENDERER) || '');
    return /SwiftShader|llvmpipe|Software|Mesa OffScreen/i.test(rendererStr);
  } catch {
    return false;
  }
}

/**
 * Waits for WebGL2 GPU/SwiftShader command completion via fenceSync before invoking callback,
 * preventing software-WebGL frame backlog.
 */
export function paceAfterDraw(
  renderer: THREE.WebGLRenderer,
  isSoftwareGl: boolean,
  onReady: () => void
): () => void {
  if (!isSoftwareGl) {
    const rafId = requestAnimationFrame(onReady);
    return () => cancelAnimationFrame(rafId);
  }

  let cancelled = false;
  let timerId: number | null = null;
  const gl = renderer.getContext();

  if (typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext) {
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (cancelled) {
        if (sync) gl.deleteSync(sync);
        return;
      }
      if (!sync) {
        onReady();
        return;
      }
      const status = gl.clientWaitSync(sync, 0, 0);
      if (status === gl.ALREADY_SIGNALED || status === gl.CONDITION_SATISFIED || status === gl.WAIT_FAILED) {
        gl.deleteSync(sync);
        onReady();
      } else {
        timerId = window.setTimeout(poll, 16);
      }
    };
    timerId = window.setTimeout(poll, 16);
    return () => {
      cancelled = true;
      if (timerId !== null) clearTimeout(timerId);
    };
  }

  timerId = window.setTimeout(() => {
    if (!cancelled) onReady();
  }, 32);

  return () => {
    cancelled = true;
    if (timerId !== null) clearTimeout(timerId);
  };
}
