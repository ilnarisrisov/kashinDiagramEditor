import test from 'node:test';
import assert from 'node:assert/strict';

let pick;
globalThis.window = {showSaveFilePicker: options => pick(options)};
const {writeLocal, titleFromName} = await import('./src/localFile.ts');

function handle(name) {
  return {
    name, text: '', modified: 0,
    async getFile() { return {lastModified: this.modified}; },
    async createWritable() {
      return {
        write: text => { this.text = text; },
        close: () => { this.modified++; },
      };
    },
  };
}

test('dialog name, sibling save, cancellation and repeated saves', async () => {
  const doc = {title: 'Новая диаграмма', data: {schemaVersion: 1, triangles: []}};
  const first = handle('План.1.json');
  pick = () => first;
  const target = await writeLocal(false, doc, undefined, false, false);
  assert.equal(titleFromName(target.name), 'План.1');
  assert.equal(JSON.parse(first.text).title, 'План.1');
  const second = handle('План.2.json');
  doc.title = 'План.2';
  pick = options => {
    assert.equal(options.startIn, first);
    assert.equal(options.suggestedName, second.name);
    return second;
  };
  const next = await writeLocal(false, doc, target, false, true);
  assert.equal(JSON.parse(second.text).title, 'План.2');
  pick = () => { throw new DOMException('Cancel', 'AbortError'); };
  await assert.rejects(writeLocal(false, {...doc, title:'Другой'}, next, false, true), {name:'AbortError'});
  await writeLocal(false, doc, next, false, false);
  assert.equal(second.modified, 2);
  assert.equal(first.modified, 1);
  assert.equal(JSON.parse(first.text).title, 'План.1');
});

test('native dialog selects final title before encoding JSON', async () => {
  const bridge = new EventTarget();
  window.chrome = {webview: bridge};
  const calls = [];
  bridge.postMessage = request => {
    calls.push(request);
    bridge.dispatchEvent(new MessageEvent('message', {data:'file:Из диалога.json'}));
  };
  const doc = {title:'Исходное', data:{schemaVersion:1, triangles:[]}};
  const target = await writeLocal(true, doc, undefined, true, false);
  assert.equal(calls[0], 'choose-save\nИсходное.json');
  assert.ok(calls[1].startsWith('commit-save\n'));
  assert.equal(JSON.parse(calls[1].slice(12)).title, titleFromName(target.name));
});
