const { app, BrowserWindow } = require('electron')
const fs = require('fs'), path = require('path'), assert = require('assert/strict')
const root = path.resolve(__dirname, '..')
const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'snail-desktop-'))
app.setPath('userData', path.join(dir, 'profile'))
app.commandLine.appendSwitch('disable-background-networking')
if (process.platform === 'linux' && process.env.SNAIL_GPU_SOFTWARE === '1') {
  app.commandLine.appendSwitch('use-angle', 'swiftshader')
  app.commandLine.appendSwitch('enable-unsafe-swiftshader')
  app.commandLine.appendSwitch('disable-gpu-compositing')
}
const pause = ms => new Promise(resolve => setTimeout(resolve, ms))
app.whenReady().then(async () => {
  const { buildSync } = require(path.join(root, 'node_modules/esbuild'))
  const bundle = buildSync({ stdin: { contents: `
    import React from 'react'; import {createRoot} from 'react-dom/client';
    import App from './src/renderer/App'; import {useStore} from './src/renderer/state/store';
    import {ErrorBoundary} from './src/renderer/components/ErrorBoundary';
    import {PartialImportDialog} from './src/renderer/components/PartialImportDialog';
    window.errors=[]; window.addEventListener('error', e=>window.errors.push(e.message));
    window.fftUpdates=0;
    window.project={schemaVersion:1,sourceKey:'smoke',source:{},revision:0,proposals:[],runs:[]};
    window.snailRun=null;window.scanCalls=0;
    const snapshot = id => ({recordingId:id,project:structuredClone(window.project),progress:window.snailRun});
    window.datasetJob=null;
    window.snailAPI={
      getColorMap: async () => 'plasma-dark',
      setColorMap: async value => { window.savedColorMap=value },
      getDatasetState: async () => window.datasetJob,
      exportDataset: async request => {
        window.lastDatasetRequest=request;
        window.datasetJob={id:'export-1',recordingId:request.recordingId,status:'complete',stage:'complete',completed:1,total:1,eventCount:1,outputPath:'/synthetic/dataset'};
        return window.datasetJob;
      },
      cancelDataset: async () => {},
      getDetectionState: async id => snapshot(id),
      resetDetection: async (id, revision) => {
        window.lastResetRevision=revision;
        window.project={...window.project,revision:revision+1,proposals:[],runs:[]};window.snailRun=null;
        return snapshot(id);
      },
      startDetection: async req => {
        window.scanCalls++;window.lastDetectionRequest=req;
        window.snailRun={id:'run-1',status:'complete',startSample:req.startSample,endSample:req.endSample,processedUntil:req.endSample,candidateCount:1};
        window.project={...window.project,revision:window.project.revision+1,proposals:[{id:'event-1',fingerprint:'fp',runId:'run-1',revision:1,status:'proposed',
          label:'',comment:'',sampleStart:req.startSample+10000,sampleCount:10000,freqLowerEdge:10000,freqUpperEdge:30000,peakAboveNoiseDb:20,frames:20,touchesBoundary:false,history:[]}]};
        return snapshot(req.recordingId);
      },
      reviewProposal: async req => {
        window.lastReview=req;
        window.project={...window.project,revision:window.project.revision+1,proposals:window.project.proposals.map(p=>({...p,...req.patch,revision:p.revision+1,status:req.action==='accept'?'accepted':'proposed'}))};
        return {project:structuredClone(window.project),sigmfMetaJson:JSON.stringify({global:{},captures:[{'core:sample_start':0,'core:frequency':100000000}],annotations:[{
          'core:sample_start':req.patch.sampleStart,'core:sample_count':req.patch.sampleCount,'core:freq_lower_edge':100000000+req.patch.freqLowerEdge,
          'core:freq_upper_edge':100000000+req.patch.freqUpperEdge,'core:label':req.patch.label}]})};
      },
      sendFFTUpdate(range){window.fftUpdates++;window.fftRange=range},sendConstellationUpdate(range){window.iqRange=range},
      openFFTWindow(){window.fftOpened=true}, openConstellationWindow(){window.iqOpened=true},
      computeFFTTile: async req => { window.lastFFTRequest=req; return new Float32Array(req.fftSize*256).fill(-40) },
      getSamples: async (start,count) => new Float32Array(count*2),
      computeFFT: async ()=>({data:new Float32Array(512),minPower:-120,maxPower:0}) };
    window.store=useStore;
    useStore.getState().setFileInfo({recordingId:'smoke-A',path:'/smoke.cf32',sampleRate:1000000,totalSamples:2000000,fileSize:16000000,format:'cf32',centerFrequency:100000000});
    const root = createRoot(document.getElementById('root'));
    root.render(<ErrorBoundary><App/></ErrorBoundary>);
    window.showImportProbe = () => root.render(<PartialImportDialog filePath="/synthetic.cf32"
      probe={{sampleRate:1000000,totalSamples:2000000,fileSize:16000000,format:'cf32'}}
      onConfirm={(start,count)=>{window.importResult={start,count}}} onCancel={()=>{}}/>);
  `, resolveDir: root, loader: 'tsx' }, bundle: true, write: false, platform: 'browser', format: 'iife', define: { 'process.env.NODE_ENV': '"development"' } }).outputFiles[0].text
  const css = require('node:url').pathToFileURL(path.join(root, 'src/renderer/styles/global.css')).href
  fs.writeFileSync(path.join(dir,'index.html'), `<!doctype html><html><head><link rel="stylesheet" href="${css}"></head><body><div id="root"></div><script>${bundle.replace(/<\/script/gi,'<\\/script')}</script></body></html>`)
  const win = new BrowserWindow({ width: 1400, height: 900, show: false, webPreferences: { offscreen: true, backgroundThrottling: false } })
  const js = script => win.webContents.executeJavaScript(script)
  const waitFor = async condition => {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      if (await js(condition)) return
      await pause(50)
    }
    throw new Error('Desktop renderer did not reach ' + condition + ': ' + await js(`JSON.stringify({
      errors:window.errors, cursors:window.store.getState().cursors, range:window.fftRange,
      power:document.querySelector('[aria-label="Absolute power trace"] [role="status"]')?.textContent
    })`))
  }
  await win.loadFile(path.join(dir,'index.html'))
  await waitFor(`document.querySelector('[aria-label="Bottom trace mode"]') && window.store.getState().eventProject !== null`)
  assert.equal(await js(`getComputedStyle(document.body).backgroundColor`), 'rgb(30, 30, 30)')
  assert.equal(await js(`(async () => (await document.fonts.load('12px Departure')).length)()`), 1, 'Departure Mono loads offline')
  assert.match(await js(`getComputedStyle(document.querySelector('button')).fontFamily`), /Departure/)
  assert.equal(await js(`document.querySelector('[aria-label="Bottom trace mode"] [aria-pressed=true]').textContent`), 'I/Q')
  await js(`Array.from(document.querySelectorAll('label')).find(x=>x.textContent.includes('Enable cursors')).querySelector('input').click()`)
  await waitFor(`document.getElementById('root').textContent.includes('Cursor Info') && document.querySelector('[data-spectrogram-overlay]') !== null`)
  assert.deepEqual(await js('window.errors'), [])
  // Wait for Chromium to deliver each pointer event, including capture in the hidden window.
  await js('new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))')
  const rect = await js(`document.querySelector('[data-spectrogram-overlay]').getBoundingClientRect().toJSON()`)
  const input = win.webContents.debugger
  input.attach('1.3')
  const mouse = (type, x, y, buttons) => input.sendCommand('Input.dispatchMouseEvent', {
    type, x:rect.x+x, y:rect.y+y, button:'left', buttons, clickCount:type === 'mouseMoved' ? 0 : 1
  })
  await mouse('mousePressed', 60, 60, 1)
  await waitFor('window.store.getState().cursors.x1 === 60')
  await mouse('mouseMoved', 200, 140, 1)
  await waitFor('window.store.getState().cursors.x2 === 200')
  await mouse('mouseReleased', 200, 140, 0)
  input.detach()
  await waitFor('window.fftRange?.start === 60 * 512 && window.fftRange?.length === 140 * 512')
  const selected = await js('window.store.getState().selection')
  assert.equal(selected.sample1,60*512); assert.equal(selected.sample2,200*512)
  assert.notEqual(selected.frequency1, selected.frequency2)
  const fftUpdates = await js('window.fftUpdates')
  // Offscreen windows may not own OS wheel focus. Exercise Chromium's wheel dispatch on the real plot.
  await js(`(() => {
    const overlay=document.querySelector('[data-spectrogram-overlay]')
    const r=overlay.getBoundingClientRect()
    overlay.dispatchEvent(new WheelEvent('wheel',{clientX:r.x+150,clientY:r.y+110,
      deltaY:30,ctrlKey:true,bubbles:true,cancelable:true}))
  })()`)
  await waitFor('window.store.getState().zoomLevel !== 1')
  assert.deepEqual(await js('window.store.getState().selection'), selected)
  assert.notEqual(await js('window.store.getState().zoomLevel'),1)
  win.setSize(1100,700)
  await waitFor('innerWidth === 1100 && window.store.getState().viewWidth < 900')
  assert.equal(await js('window.fftUpdates'), fftUpdates, 'Viewport changes must not rerun selection FFTs')
  assert.deepEqual(await js('window.store.getState().selection'), selected)
  await js(`window.gl=document.querySelector('[data-spectrogram-overlay]').parentElement.querySelector('canvas').getContext('webgl2');window.lose=gl.getExtension('WEBGL_lose_context'); if(lose)lose.loseContext()`)
  await pause(150)
  assert.equal(await js('!!window.lose'), true, 'This smoke test requires WebGL context-loss support')
  if (await js('!!window.lose')) {
    await waitFor(`document.getElementById('root').textContent.includes('graphics context was lost')`)
    await js('window.lose.restoreContext()');
    await waitFor(`!document.getElementById('root').textContent.includes('graphics context was lost')`)
    assert.equal(await js(`document.getElementById('root').textContent.includes('graphics context was lost')`), false)
  }
  const clickText = async text => { await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`); await pause(120) }
  await js('window.store.getState().setCursorsEnabled(false)')
  await pause(80)
  await clickText('FFT')
  await clickText('IQ')
  assert.equal(await js('window.fftOpened && window.iqOpened && window.store.getState().cursors.enabled'), true)
  assert.deepEqual(await js('window.fftRange'), await js('window.iqRange'))
  assert.equal(await js('window.fftRange.start'), selected.sample1)
  assert.equal(await js('window.fftRange.length'), selected.sample2 - selected.sample1)
  await clickText('Detect & label')
  const draftValue = label => js(`document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]').value`)
  const beginTyping = async label => { await js(`(()=>{const el=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]');el.focus();el.select()})()`) }
  const typeCharacters = async text => { for(const character of text){await win.webContents.insertText(character);await pause(20)} }
  await beginTyping('Minimum power (dB)')
  await typeCharacters('-')
  assert.equal(await draftValue('Minimum power (dB)'), '-', 'Minus sign must survive as an editable draft')
  await clickText('Find transmissions')
  assert.equal(await js('window.scanCalls'), 0, 'Invalid draft must block scanning instead of submitting an old value')
  await beginTyping('Minimum power (dB)')
  await typeCharacters('-100')
  assert.equal(await draftValue('Minimum power (dB)'), '-100')
  await beginTyping('Sample rate (Hz)')
  await typeCharacters('1e')
  assert.equal(await draftValue('Sample rate (Hz)'), '1e')
  assert.equal(await js('window.store.getState().sampleRate'), 1000000)
  await typeCharacters('6')
  await js(`document.querySelector('[aria-label="Sample rate (Hz)"]').blur()`)
  assert.equal(await js('window.store.getState().sampleRate'), 1000000)
  await clickText('Find transmissions')
  await waitFor('!!window.lastDetectionRequest')
  assert.equal(await js('window.lastDetectionRequest.config.minimumPowerDb'), -100)
  assert.equal(await js('window.lastDetectionRequest.config.bandwidthMode'), 'occupied')
  await js(`(()=>{const input=document.querySelector('[aria-label="Bandwidth measurement"]');input.value='threshold';input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await pause(80)
  assert.equal(await js('window.store.getState().detectionConfig.bandwidthMode'), 'threshold')
  await js(`(()=>{const input=document.querySelector('[aria-label="Bandwidth measurement"]');input.value='occupied';input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await pause(80)
  assert.equal(await js(`document.querySelector('[aria-label="Review candidate 1"]')!==null`), true)
  const setNumber = async (label, value) => {
    await js(`(()=>{const input=document.querySelector('[aria-label="'+${JSON.stringify(label)}+'"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)});input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
    await pause(80)
  }
  await beginTyping('Min pulse width (ms)')
  await typeCharacters('0.')
  assert.equal(await draftValue('Min pulse width (ms)'), '0.', 'Decimal point must not be normalized away')
  await typeCharacters('125')
  assert.equal(await draftValue('Min pulse width (ms)'), '0.125')
  await setNumber('Min pulse width (ms)', '')
  assert.equal(await draftValue('Min pulse width (ms)'), '', 'Optional bounds must remain clearable')
  await setNumber('Min pulse width (ms)', '11')
  assert.equal(await js(`document.querySelector('[aria-label="Review candidate 1"]')!==null`), false)
  await setNumber('Min pulse width (ms)', '10')
  await setNumber('Max bandwidth (kHz)', '19')
  assert.equal(await js(`document.querySelector('[aria-label="Review candidate 1"]')!==null`), false)
  await setNumber('Max bandwidth (kHz)', '20')
  assert.equal(await js(`document.querySelector('[aria-label="Review candidate 1"]')!==null`), true)
  await js(`document.querySelector('[aria-label="Review candidate 1"]').click()`); await pause(100)
  assert.equal(await js('window.store.getState().selection.sample1'), 10000)
  assert.equal(await js('window.store.getState().selection.frequency1'), 30000)
  await setNumber('Max bandwidth (kHz)', '19')
  assert.equal(await js(`document.querySelector('[aria-label="Cursor size comparison"]').textContent.includes('bandwidth exceeds the 19.000 kHz maximum')`), true)
  await setNumber('Min pulse width (ms)', '300')
  assert.equal(await js(`document.querySelector('[aria-label="Cursor size comparison"]').textContent.includes('width is below the 300.00 ms minimum')`), true)
  await clickText('Clear size limits')
  assert.equal(await js(`document.querySelector('[aria-label="Cursor size comparison"] [role="alert"]') === null`), true)
  assert.equal(await draftValue('Min pulse width (ms)'), '')
  assert.equal(await draftValue('Max bandwidth (kHz)'), '')
  assert.equal(await js(`document.querySelector('[aria-label="Review candidate 1"]')!==null`), true)
  await js(`(()=>{const input=document.querySelector('[aria-label="Event label"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,'test beacon');input.dispatchEvent(new Event('input',{bubbles:true}))})()`)
  await pause(100)
  assert.equal(await js(`Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Accept label').disabled`), false)
  await clickText('Accept label')
  assert.equal(await js('window.lastReview.patch.label'), 'test beacon')
  assert.equal(await js('window.store.getState().eventProject.proposals[0].status'), 'accepted')
  assert.equal(await js('window.store.getState().annotations[0].label'), 'test beacon')
  assert.equal(await js('window.store.getState().detectionError'), null)
  await js(`(()=>{const input=document.querySelector('[aria-label="Dataset contents"]');input.value='channelized';input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await pause(80)
  await clickText('Export accepted dataset')
  assert.equal(await js('window.lastDatasetRequest.mode'), 'channelized')
  assert.equal(await js('window.lastDatasetRequest.expectedRevision'), 2)
  assert.equal(await js(`document.querySelector('[aria-label="Dataset export"]').textContent.includes('/synthetic/dataset')`), true)
  await js(`Array.from(document.querySelectorAll('summary')).find(s=>s.textContent==='Queue management').click()`)
  await clickText('Reset review queue')
  assert.equal(await js('window.lastResetRevision'), 2)
  assert.equal(await js('window.store.getState().eventProject.proposals.length'), 0)
  assert.equal(await js('window.store.getState().annotations[0].label'), 'test beacon')
  // Keep detection open during successive opens: sibling keys must not collide.
  for (const id of ['smoke-B', 'smoke-C', 'smoke-D']) {
    await js(`window.store.getState().setFileInfo({recordingId:'${id}',path:'/${id}.cf32',sampleRate:1000000,totalSamples:2000000,fileSize:16000000,format:'cf32'})`)
    await waitFor(`window.store.getState().fileInfo.recordingId === '${id}' && !!window.store.getState().eventProject`)
    assert.equal(await js(`document.querySelectorAll('[aria-label="Sample rate (Hz)"]').length`), 1, 'Opening another file must leave exactly one controls panel')
    assert.equal(await js(`document.querySelectorAll('[aria-label="Detection and review"]').length`), 1)
  }
  assert.equal(await js('window.store.getState().selection'), null)
  assert.deepEqual(await js('window.errors'), [])
  await js(`window.store.getState().setShowDetectionPanel(true);window.store.setState({cursors:{...window.store.getState().cursors,enabled:false},scrollOffset:500000,zoomLevel:2,yZoomLevel:4,yScrollOffset:80})`)
  await pause(200)
  await js(`(()=>{const input=document.querySelector('[aria-label="Power threshold mode"]');input.value='absolute';input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
  await pause(80)
  await beginTyping('Absolute threshold (dB)')
  await typeCharacters('-100')
  assert.equal(await draftValue('Absolute threshold (dB)'), '-100')
  await setNumber('Absolute threshold (dB)', '-50')
  await clickText('Find transmissions')
  assert.equal(await js('window.lastDetectionRequest.config.thresholdMode'), 'absolute')
  assert.equal(await js('window.lastDetectionRequest.config.minimumPowerDb'), -50)
  assert.equal(await js('window.lastDetectionRequest.startSample'), 500000)
  assert.equal(await js('window.lastDetectionRequest.endSample'), await js('Math.min(2000000,Math.ceil(500000+window.store.getState().viewWidth*256))'))
  assert.deepEqual(await js('window.lastDetectionRequest.frequencyRange'), {low:-62500,high:187500})
  const highlightPixels = () => js(`(()=>{const c=document.querySelector('[data-spectrogram-overlay] canvas');if(!c)return 0;const p=c.getContext('2d').getImageData(0,0,c.width,c.height).data;let count=0;for(let i=3;i<p.length;i+=4)if(p[i]>100)count++;return count})()`)
  assert.ok(await highlightPixels() > 0, 'Current-view candidates must paint before selecting one, with cursors off')
  await js(`window.store.setState({eventProject:{...window.store.getState().eventProject,proposals:window.store.getState().eventProject.proposals.map(p=>({...p,sampleStart:510000,sampleCount:1,freqLowerEdge:20000,freqUpperEdge:20001}))}})`)
  await pause(100)
  assert.ok(await highlightPixels() >= 16, 'Subpixel candidates must remain visible at the current zoom')
  await setNumber('Min pulse width (ms)', '1')
  assert.equal(await highlightPixels(), 0, 'Filtered proposals must not remain on the plot')
  await setNumber('Min pulse width (ms)', '')
  assert.ok(await highlightPixels() >= 16)
  await js(`document.querySelector('[aria-label="Close detection panel"]').click()`)
  await pause(100)
  assert.equal(await highlightPixels(), 0, 'Closing review hides unapproved proposals')
  assert.doesNotMatch(await js('document.body.innerText'), /Classifier|Extract Features|Load Existing Model/)
  await js(`window.store.setState({detectionConfig:{...window.store.getState().detectionConfig,fftSize:1024}})`)
  await clickText('Absolute power')
  await waitFor(`document.querySelector('[aria-label="Absolute power trace"]') !== null && window.lastFFTRequest?.fftSize === 1024`)
  assert.equal(await js(`document.querySelector('[aria-label="Absolute power trace"]')!==null`), true)
  assert.equal(await js('window.lastFFTRequest.fftSize'), 1024, 'Power trace must use the detector FFT size')
  assert.equal(await js('window.lastFFTRequest.stride'), 256, 'Power trace must align with the spectrogram time axis')
  await js(`(()=>{const c=document.querySelector('[aria-label="Absolute power trace"] canvas');const r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+100,clientY:r.top+50}))})()`)
  await waitFor(`document.querySelector('[aria-label="Absolute power trace"] [role="status"]').textContent.includes('peak -40.0 dB')`)
  await js(`(()=>{const c=document.querySelector('[aria-label="Absolute power trace"] canvas');const r=c.getBoundingClientRect();c.dispatchEvent(new MouseEvent('click',{bubbles:true,clientX:r.left+100,clientY:r.top+50}))})()`)
  assert.equal(await js('window.store.getState().detectionConfig.thresholdMode'), 'absolute')
  assert.equal(await js('window.store.getState().detectionConfig.minimumPowerDb'), -45, 'Clicking the midpoint uses the displayed dB scale')
  await clickText('I/Q')
  assert.equal(await js(`document.querySelector('[aria-label="Absolute power trace"]')`), null)
  assert.equal(await js(`document.querySelector('[aria-label="I/Q trace"]')!==null`), true)
  fs.writeFileSync(path.join(dir,'smoke.png'), (await win.webContents.capturePage()).toPNG())
  await js('window.showImportProbe()'); await pause(100)
  await setNumber('Import end (seconds)', '')
  await clickText('Load Selection')
  assert.equal(await js('window.importResult'), undefined, 'Blank import bounds must not submit stale values')
  await setNumber('Import start (seconds)', '1')
  await setNumber('Import end (seconds)', '0.5')
  await clickText('Load Selection')
  assert.equal(await js('window.importResult'), undefined, 'Reversed ranges must not submit')
  await setNumber('Import start (seconds)', '1.25e-1')
  await setNumber('Import end (seconds)', '0.25')
  await clickText('Load Selection')
  assert.deepEqual(await js('window.importResult'), {start:125000,count:125000})
  console.log('PASS: Electron cursor toggle, rectangle drag, wheel zoom, resize, WebGL loss/recovery, detection review/acceptance, dataset export controls, width/bandwidth filters, queue reset, current-view ROI and canvas highlights, file switch, numeric keyboard entry and import validation.')
  win.destroy(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); app.exit(0)
}).catch(error => { console.error(error); console.error('Smoke artifacts:', dir); app.exit(1) })
