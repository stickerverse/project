/**
 * Hardened image creation helpers for the Figma plugin.
 * Import `createImageNodeWithFallbacks` into `code.ts` to replace the existing
 * `createImageNode` implementation. The function covers all identified failure
 * modes: missing base64 payloads, proxy fetching, zero-sized frames, and silent
 * decoding errors.
 */

type ImagePayload = {
  data?: string | null;
  url?: string | null;
  naturalWidth?: number | null;
  naturalHeight?: number | null;
  needsProxy?: boolean;
};

type NodePayload = {
  id?: string;
  rect?: { width?: number; height?: number };
  name?: string;
  image?: ImagePayload | null;
};

type CreateImageNodeOptions = {
  proxyEndpoint?: string;
  fallbackFill?: SolidPaint;
  onSuccess?: (meta: { id?: string; bytes: number; hash: string }) => void;
  onFailure?: (meta: { id?: string; reason: string; error?: any }) => void;
};

const DEFAULT_PROXY = 'http://localhost:3000/proxy-image';
const DEFAULT_PLACEHOLDER: SolidPaint = {
  type: 'SOLID',
  color: { r: 0.92, g: 0.92, b: 0.92 }
};

/**
 * Primary entry point: drop-in replacement for the plugin's `createImageNode`.
 */
export async function createImageNodeWithFallbacks(
  nodeData: NodePayload,
  options: CreateImageNodeOptions = {}
): Promise<RectangleNode> {
  const rect = figma.createRectangle();
  const placeholder = options.fallbackFill ?? DEFAULT_PLACEHOLDER;
  const payload = nodeData?.image ?? null;

  const width = Math.max(
    1,
    nodeData?.rect?.width ?? payload?.naturalWidth ?? 1
  );
  const height = Math.max(
    1,
    nodeData?.rect?.height ?? payload?.naturalHeight ?? 1
  );
  rect.resize(width, height);

  if (!payload) {
    console.warn('IMAGE: Missing image payload', nodeData?.id);
    rect.fills = [placeholder];
    options.onFailure?.({ id: nodeData?.id, reason: 'MISSING_PAYLOAD' });
    return rect;
  }

  try {
    const bytes = await resolveImageBytes(payload, options.proxyEndpoint);
    if (!bytes || !bytes.length) {
      console.warn('IMAGE: No image bytes resolved', nodeData?.id, payload);
      rect.fills = [placeholder];
      options.onFailure?.({ id: nodeData?.id, reason: 'EMPTY_BYTES' });
      return rect;
    }

    const image = figma.createImage(bytes);
    rect.fills = [
      {
        type: 'IMAGE',
        imageHash: image.hash,
        scaleMode: 'FILL'
      }
    ];

    options.onSuccess?.({
      id: nodeData?.id,
      bytes: bytes.length,
      hash: image.hash
    });
  } catch (error) {
    console.error('IMAGE: Failed to create image node', {
      id: nodeData?.id,
      error,
      payload
    });
    rect.fills = [placeholder];
    options.onFailure?.({
      id: nodeData?.id,
      reason: (error as Error)?.message ?? 'UNKNOWN_ERROR',
      error
    });
  }

  return rect;
}

/**
 * Batch helper that can be used to prefetch image byte arrays while emitting progress.
 */
export async function loadImagesInBatch(
  imageNodes: NodePayload[],
  progress?: (loaded: number, total: number) => void,
  options: { proxyEndpoint?: string } = {}
) {
  let loaded = 0;
  const total = imageNodes.length;

  const payloads = await Promise.all(
    imageNodes.map(async (node) => {
      try {
        const bytes = await resolveImageBytes(node.image ?? null, options.proxyEndpoint);
        loaded += 1;
        progress?.(loaded, total);
        return { id: node.id, bytes };
      } catch (error) {
        loaded += 1;
        progress?.(loaded, total);
        return { id: node.id, error };
      }
    })
  );

  return payloads;
}

async function resolveImageBytes(
  payload: ImagePayload | null,
  proxyEndpoint?: string
): Promise<Uint8Array | null> {
  if (!payload) return null;

  if (payload.data) {
    return decodeBase64ToBytes(payload.data);
  }

  if (payload.url) {
    return fetchImageBytes(payload.url, payload.needsProxy ?? false, proxyEndpoint);
  }

  return null;
}

function decodeBase64ToBytes(data: string): Uint8Array {
  const normalized = data.startsWith('data:image/')
    ? data.replace(/^data:image\/[^;]+;base64,/, '')
    : data;

  try {
    const binary = atob(normalized);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
  } catch (error) {
    console.error('IMAGE: Base64 decode failed', error, { length: normalized.length });
    throw new Error('BASE64_DECODE_FAILED');
  }
}

async function fetchImageBytes(
  url: string,
  needsProxy: boolean,
  proxyEndpoint?: string
): Promise<Uint8Array> {
  const endpoint = needsProxy
    ? `${proxyEndpoint ?? DEFAULT_PROXY}?url=${encodeURIComponent(url)}`
    : url;

  const response = await fetch(endpoint);
  if (!response.ok) {
    throw new Error(`HTTP_${response.status}`);
  }

  const arrayBuffer = await response.arrayBuffer();
  if (!arrayBuffer.byteLength) {
    throw new Error('EMPTY_RESPONSE');
  }

  return new Uint8Array(arrayBuffer);
}
