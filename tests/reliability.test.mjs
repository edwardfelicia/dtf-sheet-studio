import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {checkpointRecord,snapshotLocal,newProject,parseProject,CHECKPOINT_LIMIT} from '../src/storage.js';
import {diagnosticEvent,APP_VERSION,browserSummary} from '../src/reliability.js';
test('stable autosave keeps previous distinct checkpoint and can omit it for quota',()=>{
  const p=newProject(),a=snapshotLocal(p);
  p.settings.ppi=150;
  const b=snapshotLocal(p),saved=checkpointRecord(b,a);
  assert.equal(saved.previousProject,a.project);
  assert.strictEqual(checkpointRecord(snapshotLocal(p),saved),saved);
  assert.equal(checkpointRecord(b,a,false).previousProject,undefined);
  assert.equal(checkpointRecord({...b,project:'x'.repeat(CHECKPOINT_LIMIT+1)},a).previousProject,undefined);
});
test('portable backups reject inherited asset references and unsafe identifiers',()=>{
  const p=newProject();
  p.assets=JSON.parse('{"__proto__":{"src":"data:image/png;base64,AAAA","pixelW":1,"pixelH":1}}');
  assert.throws(()=>parseProject(JSON.stringify(p)),/Invalid image asset/);
  p.assets={};
  p.bundles=[{id:'b1',name:'Example',qty:1,parts:{front:{assetId:'toString',widthIn:1}}}];
  assert.throws(()=>parseProject(JSON.stringify(p)),/Invalid front artwork/);
});
test('diagnostics contain only allowlisted codes and error types',()=>{
  const e=new Error('private-file.png data:image/png;base64,PRIVATE');
  assert.deepEqual(diagnosticEvent('export-failed',e),{code:'export-failed',type:'Error'});
  assert.equal(diagnosticEvent('private filename',e),null);
  assert.deepEqual(diagnosticEvent('save-failed',{name:'secret-user-name'}),{code:'save-failed',type:'OtherError'});
});
test('release marker, cache version and package version agree; runtime has no npm dependencies',async()=>{
  const [pkg,html,sw]=await Promise.all(['package.json','index.html','sw.js'].map(path=>readFile(new URL('../'+path,import.meta.url),'utf8')));
  const p=JSON.parse(pkg);
  assert.equal(p.version,APP_VERSION);
  assert.equal(Object.keys(p.dependencies||{}).length,0);
  assert.ok(html.includes('id="releaseVersion" data-shell-version="'+APP_VERSION+'">v'+APP_VERSION));
  assert.ok(html.includes('id="appVersion">v'+APP_VERSION));
  assert.ok(html.includes("object-src 'none'"));
  assert.ok(sw.includes(APP_VERSION));
  assert.ok(sw.includes('key.startsWith(PREFIX)'));
  assert.ok(sw.includes('./src/reliability.js'));
  assert.ok(!sw.includes('self.skipWaiting()'));
});

test('browser summary keeps only coarse browser, OS and in-app categories',()=>{
  assert.deepEqual(browserSummary('Mozilla/5.0 (Linux; Android 14; Device; wv) Version/4.0 Chrome/131.0.0.0 Mobile Safari/537.36'),{os:'Android',family:'Chrome',major:131,embedded:'Android WebView'});
  assert.deepEqual(browserSummary('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0) Version/18.0 Mobile Safari/604.1'),{os:'iOS/iPadOS',family:'Safari',major:18,embedded:'Not detected'});
  assert.equal(browserSummary('Mozilla/5.0 Android Chrome/129.0 FB_IAB').embedded,'In-app browser');
  assert.doesNotMatch(JSON.stringify(browserSummary('Private device identifier')),/Private/);
});
