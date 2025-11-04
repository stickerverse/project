/**
 * Utility helpers to diagnose image extraction and creation issues.
 * These functions are meant to be imported into `code.ts` during debugging.
 */

type ExtractionNode = {
  id: string;
  type?: string;
  tag?: string;
  rect?: { width?: number; height?: number };
  image?: {
    url?: string;
    data?: string;
    naturalWidth?: number;
    naturalHeight?: number;
    needsProxy?: boolean;
  };
};

type ExtractionPayload = {
  nodes?: ExtractionNode[];
};

/**
 * Logs a quick overview of how many images were extracted on the scraper side.
 */
export function debugImageIssues(payload: ExtractionPayload) {
  const nodes = payload?.nodes ?? [];
  const totalNodes = nodes.length;
  const tagImgCount = nodes.filter((n) => n.tag?.toLowerCase() === 'img').length;
  const typeImageCount = nodes.filter((n) => n.type === 'IMAGE').length;
  const withImageProp = nodes.filter((n) => Boolean(n.image)).length;
  const withData = nodes.filter((n) => Boolean(n.image?.data)).length;
  const zeroSized = nodes.filter(
    (n) => !n.rect || !n.rect.width || !n.rect.height || n.rect.width <= 1 || n.rect.height <= 1
  );

  console.log('🖼️ IMAGE DIAGNOSTIC');
  console.log('Total nodes:', totalNodes);
  console.log('Nodes with tag="img":', tagImgCount);
  console.log('Nodes with type="IMAGE":', typeImageCount);
  console.log('Nodes with .image property:', withImageProp);
  console.log('Nodes with .image.data:', withData);

  if (withData > 0) {
    const sample = nodes.find((n) => n.image?.data);
    console.log('Sample image node:', {
      id: sample?.id,
      url: sample?.image?.url,
      dataLength: sample?.image?.data?.length,
      naturalSize: `${sample?.image?.naturalWidth}x${sample?.image?.naturalHeight}`,
      frameSize: `${sample?.rect?.width}x${sample?.rect?.height}`
    });
  }

  if (zeroSized.length > 0) {
    console.warn('⚠️ Nodes with zero/near-zero size:', zeroSized.slice(0, 5).map((n) => n.id));
  }

  if (typeImageCount && !withData) {
    console.warn('⚠️ Images detected but no base64 data found. Check scraper extraction.');
  }
}

/**
 * Reports how many image nodes were successfully created inside the Figma document.
 */
export function reportImageStats(
  createdNodes: Map<string, SceneNode> | SceneNode[],
  label: string = 'IMAGE STATS'
) {
  const nodesArray = Array.isArray(createdNodes)
    ? createdNodes
    : Array.from(createdNodes.values());

  const imageRects = nodesArray.filter(
    (node): node is RectangleNode =>
      node.type === 'RECTANGLE' &&
      'fills' in node &&
      Array.isArray(node.fills) &&
      node.fills.some((fill) => fill.type === 'IMAGE')
  );

  const failures = nodesArray.filter(
    (node) =>
      node.type === 'RECTANGLE' &&
      'fills' in node &&
      Array.isArray(node.fills) &&
      node.fills.every((fill) => fill.type !== 'IMAGE')
  );

  console.log(`📊 ${label}:`);
  console.log('Total created nodes:', nodesArray.length);
  console.log('✓ Success (image fills):', imageRects.length);
  console.log('❌ Failed (no image fill):', failures.length);

  if (failures.length > 0) {
    console.warn(
      '⚠️ Sample failures (first 3):',
      failures.slice(0, 3).map((node) => ({ name: node.name, type: node.type }))
    );
  }
}

/**
 * Drop-in replacement for `createImageNode` that adds verbose logging.
 */
export async function createImageNodeDebug(nodeData: any): Promise<RectangleNode> {
  const rect = figma.createRectangle();
  const { rect: bbox, image } = nodeData ?? {};

  if (bbox) {
    rect.resize(Math.max(1, bbox.width ?? 1), Math.max(1, bbox.height ?? 1));
  }

  console.log('🖼️ Creating image node', {
    id: nodeData?.id,
    size: bbox ? `${bbox.width}x${bbox.height}` : 'unknown',
    hasImage: Boolean(image),
    hasData: Boolean(image?.data),
    needsProxy: Boolean(image?.needsProxy),
    url: image?.url
  });

  if (!image) {
    console.warn('❌ No image payload found for node', nodeData?.id);
    rect.fills = [placeholderFill('No image payload')];
    return rect;
  }

  try {
    if (image.data) {
      console.log('→ Using embedded base64 data');
      const bytes = decodeBase64(image.data);
      console.log('✓ Decoded bytes:', bytes.length);
      const figmaImage = figma.createImage(bytes);
      rect.fills = [
        {
          type: 'IMAGE',
          imageHash: figmaImage.hash,
          scaleMode: 'FILL'
        }
      ];
    } else if (image.url) {
      console.log('→ Fetching image from URL (proxy status:', image.needsProxy, ')');
      const url = image.needsProxy
        ? `http://localhost:3000/proxy-image?url=${encodeURIComponent(image.url)}`
        : image.url;
      const response = await fetch(url);
      const buffer = await response.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      console.log('✓ Fetched bytes:', bytes.length);
      const figmaImage = figma.createImage(bytes);
      rect.fills = [
        {
          type: 'IMAGE',
          imageHash: figmaImage.hash,
          scaleMode: 'FILL'
        }
      ];
    } else {
      console.warn('❌ No data or URL available for image node', nodeData?.id);
      rect.fills = [placeholderFill('Missing data/url')];
    }
  } catch (error) {
    console.error('❌ Image creation failed:', error);
    rect.fills = [placeholderFill((error as Error)?.message ?? 'Unknown error')];
  }

  return rect;
}

function decodeBase64(data: string): Uint8Array {
  const clean = data.startsWith('data:image')
    ? data.replace(/^data:image\/[^;]+;base64,/, '')
    : data;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function placeholderFill(_reason: string): SolidPaint {
  return {
    type: 'SOLID',
    color: { r: 0.9, g: 0.9, b: 0.9 },
    opacity: 0.5
  };
}
