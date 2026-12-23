import type { DiagramDocument, Triangle } from './domain/triangle';

type DiagramFile = { title: string; data: DiagramDocument };

export function parseDiagram(text: string): DiagramFile {
  const file = JSON.parse(text);
  const ids = new Set<string>();
  if (typeof file?.title !== 'string' || file.data?.schemaVersion !== 1 ||
      !Array.isArray(file.data.triangles) ||
      !file.data.triangles.every((item: Triangle) => {
        if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) return false;
        ids.add(item.id);
        return Number.isSafeInteger(item.q) && Number.isSafeInteger(item.r) &&
          Number.isFinite(item.side) && item.side >= 1 && item.side <= 100 &&
          typeof item.label === 'string' && typeof item.color === 'string' &&
          /^#[0-9a-f]{6}$/i.test(item.color);
      })) {
    throw new Error('Неверный формат диаграммы');
  }
  return file;
}

export interface WebView extends EventTarget {
  postMessage(message: string): void;
}

declare global {
  interface Window {
    chrome: { webview: WebView };
    kashinResume?: string;
    kashinDemo?: string;
  }
}

export function fileDialog(file?: DiagramFile): Promise<string | null> {
  const { chrome } = window;
  return new Promise((resolve, reject) => {
    chrome.webview.addEventListener('message', event => {
      const result: string = (event as MessageEvent).data;
      if (result.startsWith('error:')) reject(new Error(result.slice(6)));
      else resolve(result || null);
    }, { once: true });
    chrome.webview.postMessage(file ? JSON.stringify(file, null, 2) : 'open');
  });
}
