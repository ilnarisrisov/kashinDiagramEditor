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

export const maxBytes = 16 * 1024 * 1024;
export const validId = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;

export function suggestedName(title: string) {
  let base = title.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim().replace(/\.json$/i, '').slice(0,100).replace(/[. ]+$/, '');
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(base)) base = '_' + base;
  return (base || 'Диаграмма') + '.json';
}

export function serialize(file: DiagramFile) {
  const text = JSON.stringify(file, null, 2);
  if (new Blob([text]).size > maxBytes) throw new Error('Файл превышает 16 МБ');
  parseDiagram(text);
  return text;
}

export function native(command: string, channel = 'file'): Promise<string> {
  const bridge = window.chrome.webview;
  return new Promise((resolve, reject) => {
    function receive(event: Event) {
      const data = (event as MessageEvent).data;
      if (typeof data !== 'string' || !data.startsWith(channel + ':')) return;
      bridge.removeEventListener('message', receive);
      const result = data.slice(channel.length + 1);
      if (result.startsWith('error:')) reject(new Error(result.slice(6)));
      else if (!result) reject(new DOMException('Отменено', 'AbortError'));
      else resolve(result);
    }
    bridge.addEventListener('message', receive);
    try { bridge.postMessage(command); }
    catch (e) { bridge.removeEventListener('message', receive); reject(e); }
  });
}

const picker = window as Window & {
  showOpenFilePicker?: (options: object) => Promise<FileSystemFileHandle[]>;
  showSaveFilePicker?: (options: object) => Promise<FileSystemFileHandle>;
};
const options = {
  id: 'kashin-json', excludeAcceptAllOption: true,
  types: [{description: 'Диаграмма Кашина', accept: {'application/json': ['.json']}}],
};
export const directWrite = !!picker.showSaveFilePicker;
export type Target = {name: string; handle?: FileSystemFileHandle; modified?: number};

function chooseInput(): Promise<File> {
  return new Promise((resolve,reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json';
    input.onchange = () => resolve(input.files![0]);
    input.oncancel = () => reject(new DOMException('Отменено', 'AbortError'));
    input.click();
  });
}

export async function readLocal(desktop: boolean) {
  if (desktop) {
    const result = await native('open');
    const split = result.indexOf('\n');
    const file = parseDiagram(result.slice(split+1));
    await native('accept-open');
    return {file, target: {name: result.slice(0, split)} as Target};
  }
  const handle = picker.showOpenFilePicker ? (await picker.showOpenFilePicker(options))[0] : undefined;
  const source = handle ? await handle.getFile() : await chooseInput();
  if (source.size > maxBytes) throw new Error('Файл превышает 16 МБ');
  if (!/\.json$/i.test(source.name)) throw new Error('Выберите файл .json');
  return {file: parseDiagram(await source.text()), target: {name: source.name, handle, modified: source.lastModified}};
}

export function titleFromName(name: string) {
  const title = name.replace(/\.json$/i, '');
  if (!title.trim() || title === name) throw new Error('Укажите имя файла с расширением .json');
  return title;
}

export async function writeLocal(desktop: boolean, file: DiagramFile, current: Target | undefined,
  as: boolean, titleChanged: boolean) {
  const name = suggestedName(file.title);
  const rename = !!current && !as && titleChanged && file.title !== titleFromName(current.name);
  const quick = !!current && !as && !rename;
  // Validate before a picker can create an empty file. Encode the final title after selection.
  const text = serialize(file);
  const encode = (chosen: string) => {
    const title = titleFromName(chosen);
    return title === file.title ? text : serialize({...file, title});
  };
  if (desktop) {
    if (quick) {
      const saved = await native('save\n' + current.name + '\n' + encode(current.name));
      return {name: saved} as Target;
    }
    const chosen = await native((rename ? 'rename' : 'choose-save') + '\n' + name);
    const saved = await native('commit-save\n' + encode(chosen));
    return {name: saved} as Target;
  }
  if (!picker.showSaveFilePicker) {
    const a = document.createElement('a');
    a.download = name;
    a.href = URL.createObjectURL(new Blob([encode(name)], {type:'application/json'}));
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    return null;
  }
  // An existing file handle only authorizes writing that file, not its siblings.
  const handle = quick && current.handle ? current.handle : await picker.showSaveFilePicker({
    ...options, suggestedName: name,
    ...(current?.handle ? {startIn: current.handle, id: undefined} : {}),
  });
  const contents = encode(handle.name);
  if (quick && current.handle && current.modified !== (await handle.getFile()).lastModified)
    throw new Error('Файл изменён извне. Используйте «Сохранить как…»');
  const writer = await handle.createWritable();
  try { await writer.write(contents); await writer.close(); }
  catch (e) { await writer.abort().catch(() => {}); throw e; }
  return {name: handle.name, handle, modified: (await handle.getFile()).lastModified};
}

export async function serverFile(desktop: boolean, id: string, file?: DiagramFile) {
  if ((!file || id) && !validId.test(id)) throw new Error('Проверьте идентификатор');
  const body = file && JSON.stringify(file);
  const method = file ? (id ? 'PATCH' : 'POST') : 'GET';
  let text: string;
  if (desktop) text = await native('server\n' + method + '\n' + id + '\n' + (body ?? ''), 'server');
  else {
    const res = await fetch('/api/diagrams' + (id ? '/' + id : ''), {
      method, body, headers: {'Content-Type':'application/json'}, signal: AbortSignal.timeout(10000),
      redirect: 'error', cache: 'no-store',
    });
    if (!res.ok) throw new Error('Ошибка сервера ' + res.status);
    text = await res.text();
  }
  const result = parseDiagram(text) as DiagramFile & {id: string};
  if (!validId.test(result.id) || (id && result.id !== id)) throw new Error('Неверный ответ сервера');
  return result;
}
