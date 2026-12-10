(() => {
  'use strict';
  const APP_VERSION = 'v2.0.2';
  const WAVE_SAMPLE_RATE = 240;
  const STORAGE_KEY = 'sim-monitor-v2';
  const LEGACY_STORAGE_KEY = 'sim-monitor-v1';
  const SCENARIOS_KEY = 'sim-monitor-scenarios-v2';
  const PIN_KEY = 'sim-monitor-technician-pin-v2';
  const TEMP_UNIT_KEY = 'sim-monitor-temperature-unit-v1';
  const rhythmOptions = ['Normal sinus rhythm', 'Sinus tachycardia', 'Sinus bradycardia', 'Atrial fibrillation', 'Atrial flutter', 'PVCs', 'Monomorphic ventricular tachycardia', 'Ventricular fibrillation', 'Asystole'];
  const defaults = [
    { notes:'Baseline', hr:80, rhythm:rhythmOptions[0], spo2:98, sbp:120, dbp:80, etco2:5.0, rr:16, tempC:37.0, transition:'immediate', duration:0 },
    { notes:'Fast heart rate', hr:140, rhythm:rhythmOptions[1], spo2:96, sbp:118, dbp:72, etco2:5.0, rr:22, tempC:37.0, transition:'timed', duration:8 },
    { notes:'Low blood pressure', hr:105, rhythm:rhythmOptions[0], spo2:94, sbp:82, dbp:48, etco2:4.4, rr:24, tempC:36.8, transition:'timed', duration:10 },
    { notes:'Deterioration / A-fib', hr:150, rhythm:rhythmOptions[3], spo2:88, sbp:68, dbp:38, etco2:3.8, rr:30, tempC:36.5, transition:'timed', duration:10 },
    { notes:'Recovery', hr:92, rhythm:rhythmOptions[0], spo2:97, sbp:112, dbp:70, etco2:4.8, rr:18, tempC:36.9, transition:'timed', duration:8 }
  ];
  const defaultAlarmConfig = {enabled:true,hrLow:40,hrHigh:140,spo2Low:92,sbpLow:90,mapLow:65,rrLow:8,rrHigh:30,etco2Low:3.5,etco2High:6.5,tempLow:35.5,tempHigh:38.5};
  const blankPreset = () => ({ notes:'', hr:'', rhythm:rhythmOptions[0], spo2:'', sbp:'', dbp:'', etco2:'', rr:'', tempC:'', transition:'immediate', duration:8 });
  const $ = id => document.getElementById(id);
  let temperatureUnit = loadTemperatureUnit();
  let scenarios = loadScenarios();
  let activeScenarioId = scenarios[0].id;
  let metadata = {...scenarios[0].metadata};
  let alarmConfig = {...defaultAlarmConfig,...(scenarios[0].alarmConfig||{})};
  let presets = scenarios[0].presets.map(normalizePreset);
  let editingLocked = !!scenarios[0].locked, alarmSilenced = false, alarmLastTone = 0, activeAlarms = [];
  let state = vitalState(presets[0]), target = {...state}, transition = null;
  let activePreset = 0, paused = false, muted = true, audioContext = null, screenWakeLock = null, beat = null, afibSchedule = [], afibAudioIndex = 0, waveHistory = [], sampleClock = 0, waveClockT = 0, wavePhase = 0, waveBeatIndex = 0, respClockT = 0, respPhase = 0, previousRhythm = rhythmOptions[0], rhythmBlendStart = -Infinity, raf = 0, lastFrame = 0, simTime = 0, scenarioStart = 0, idleTimer = 0;
  const canvases = ['ecgCanvas','plethCanvas'].map($);

  function copyPreset(p) { return {...p}; }
  function normalizePreset(p) { return {...p, tempC:p.tempC ?? 37.0}; }
  function vitalState(p) { return { hr:+p.hr, spo2:+p.spo2, sbp:+p.sbp, dbp:+p.dbp, etco2:+p.etco2, rr:+p.rr, tempC:+p.tempC }; }
  function mapFor(s) { return Math.round((s.sbp + 2*s.dbp) / 3); }
  function newScenario(name='New simulation scenario') { return {id:crypto.randomUUID?.() || String(Date.now()), metadata:{name,description:'',author:'',course:''}, temperatureUnit:'C', alarmConfig:{...defaultAlarmConfig}, presets:defaults.map(copyPreset), locked:false}; }
  function loadScenarios() { try { const saved=JSON.parse(localStorage.getItem(SCENARIOS_KEY)); if(Array.isArray(saved)&&saved.length)return saved; const legacy=JSON.parse(localStorage.getItem(STORAGE_KEY)||localStorage.getItem(LEGACY_STORAGE_KEY)); return [{...newScenario('Imported scenario'),presets:Array.isArray(legacy)&&legacy.length?legacy:defaults.map(copyPreset)}]; } catch { return [newScenario('Example scenario')]; } }
  function loadTemperatureUnit() { return localStorage.getItem(TEMP_UNIT_KEY)==='F' ? 'F' : 'C'; }
  function save() { const s=scenarios.find(x=>x.id===activeScenarioId); if(!s)return; s.metadata={...metadata}; s.temperatureUnit=temperatureUnit; s.alarmConfig={...alarmConfig}; s.presets=currentPresets().map(copyPreset); s.locked=editingLocked; localStorage.setItem(SCENARIOS_KEY, JSON.stringify(scenarios)); localStorage.setItem(STORAGE_KEY, JSON.stringify(s.presets)); $('saveStatus').textContent='Saved on this device'; }
  function scenarioPayload() { return { format:'sim-monitor-scenario', version:2, appVersion:APP_VERSION, exportedAt:new Date().toISOString(), metadata:{...metadata}, temperatureUnit, alarmConfig:{...alarmConfig}, presets:currentPresets().map(copyPreset) }; }
  function installImportedPayload(payload) {
    if (payload?.format !== 'sim-monitor-scenario' || ![1,2].includes(payload?.version) || !Array.isArray(payload.presets) || payload.presets.length < 1 || payload.presets.length > 10 || !payload.presets.every(validImportedPreset)) throw new Error('Invalid scenario');
    presets=payload.presets.map(p=>normalizePreset({...p,hr:Number(p.hr),spo2:Number(p.spo2),sbp:Number(p.sbp),dbp:Number(p.dbp),etco2:Number(p.etco2),rr:Number(p.rr),tempC:Number(p.tempC),duration:Number(p.duration)}));
    metadata={name:payload.metadata?.name||'Imported scenario',description:payload.metadata?.description||'',author:payload.metadata?.author||'',course:payload.metadata?.course||''};
    $('presetCount').value=String(presets.length);
    if(payload.temperatureUnit==='C'||payload.temperatureUnit==='F'){temperatureUnit=payload.temperatureUnit;localStorage.setItem(TEMP_UNIT_KEY,temperatureUnit);}
    alarmConfig={...defaultAlarmConfig,...(payload.alarmConfig||{})};
    const imported={...newScenario(metadata.name),metadata,presets,temperatureUnit,alarmConfig}; scenarios.push(imported); selectScenario(imported.id); $('saveStatus').textContent=`Imported ${presets.length} stage${presets.length===1?'':'s'} successfully.`;
  }
  function exportScenario() {
    readEditor();
    const blob = new Blob([JSON.stringify(scenarioPayload(), null, 2)], {type:'application/json'});
    const url = URL.createObjectURL(blob), link = document.createElement('a');
    link.href = url;
    link.download = `sim-monitor-scenario-${new Date().toISOString().slice(0,10)}.json`;
    document.body.appendChild(link); link.click(); link.remove(); URL.revokeObjectURL(url);
    $('saveStatus').textContent='Scenario exported. Share the JSON file with the other devices.';
  }
  function validImportedPreset(p) {
    return p && typeof p === 'object' && typeof p.notes === 'string' && rhythmOptions.includes(p.rhythm)
      && ['hr','spo2','sbp','dbp','etco2','rr','tempC','duration'].every(key => Number.isFinite(Number(p[key])))
      && (p.transition === 'immediate' || p.transition === 'timed');
  }
  function renderScenarioLibrary() {
    $('scenarioSelect').innerHTML=scenarios.map(s=>`<option value="${s.id}">${escapeHtml(s.metadata?.name||'Unnamed scenario')}</option>`).join('');
    $('scenarioSelect').value=activeScenarioId; $('scenarioName').value=metadata.name||''; $('scenarioDescription').value=metadata.description||''; $('scenarioAuthor').value=metadata.author||''; $('scenarioCourse').value=metadata.course||'';
    const locked=editingLocked; document.querySelectorAll('.scenario-meta input,.scenario-meta textarea,.alarm-settings input,#presetCount,#tempUnit,#presetEditor input,#presetEditor textarea,#presetEditor select,#clearButton,#importButton,#newScenarioButton,#duplicateScenarioButton,#deleteScenarioButton').forEach(el=>el.disabled=locked);
    $('lockStatus').textContent=locked?'🔒 Locked for simulation':'✎ Editing enabled'; $('lockButton').textContent=locked?'Scenario locked':'Lock for simulation'; $('unlockButton').disabled=!locked;
  }
  function selectScenario(id) { save(); const s=scenarios.find(x=>x.id===id); if(!s)return; activeScenarioId=id; metadata={...s.metadata}; alarmConfig={...defaultAlarmConfig,...(s.alarmConfig||{})}; temperatureUnit=s.temperatureUnit||'C'; presets=(s.presets||defaults).map(normalizePreset); editingLocked=!!s.locked; $('presetCount').value=String(presets.length); makeEditor(); renderScenarioLibrary(); renderAlarmSettings(); updateSetupStatus(); }
  function updateSetupStatus() { $('saveStatus').textContent=`${metadata.name||'Unnamed scenario'} · ${presets.length} stage${presets.length===1?'':'s'}`; }
  function readMetadata() { metadata={name:$('scenarioName').value||'Unnamed scenario',description:$('scenarioDescription').value,author:$('scenarioAuthor').value,course:$('scenarioCourse').value}; save(); const option=$('scenarioSelect').selectedOptions[0]; if(option) option.textContent=metadata.name||'Unnamed scenario'; updateSetupStatus(); }
  function renderAlarmSettings() { const ids=['alarmEnabled','alarmHrLow','alarmHrHigh','alarmSpo2Low','alarmSbpLow','alarmMapLow','alarmRrLow','alarmRrHigh','alarmEtco2Low','alarmEtco2High','alarmTempLow','alarmTempHigh']; ids.forEach(id=>$(id).type==='checkbox'?$(id).checked=!!alarmConfig[id.replace('alarm','').replace(/^./,c=>c.toLowerCase())]:$(id).value=alarmConfig[id.replace('alarm','').replace(/^./,c=>c.toLowerCase())] ?? ''); }
  function readAlarmSettings() { const keys=['enabled','hrLow','hrHigh','spo2Low','sbpLow','mapLow','rrLow','rrHigh','etco2Low','etco2High','tempLow','tempHigh']; keys.forEach(key=>{const el=$('alarm'+key[0].toUpperCase()+key.slice(1)); alarmConfig[key]=el.type==='checkbox'?el.checked:Number(el.value);}); save(); }
  function createScenario() { save(); const s=newScenario('New simulation scenario'); scenarios.push(s); selectScenario(s.id); }
  function duplicateScenario() { readEditor(); readMetadata(); const s={...newScenario(`${metadata.name||'Scenario'} copy`),metadata:{...metadata,name:`${metadata.name||'Scenario'} copy`},presets:currentPresets().map(copyPreset),temperatureUnit}; scenarios.push(s); selectScenario(s.id); }
  function deleteScenario() { if(scenarios.length===1){toast('Keep at least one scenario.');return;} if(!confirm(`Delete “${metadata.name}”?`))return; scenarios=scenarios.filter(s=>s.id!==activeScenarioId); selectScenario(scenarios[0].id); toast('Scenario deleted.'); }
  function toast(message) { const el=$('toast'); el.textContent=message; el.classList.add('visible'); clearTimeout(toast.timer); toast.timer=setTimeout(()=>el.classList.remove('visible'),2800); }
  function lockScenario() { const entered=$('pinInput').value.trim(), stored=localStorage.getItem(PIN_KEY); if(!stored){if(entered.length<4){toast('Set a technician PIN of at least 4 characters first.');return;}localStorage.setItem(PIN_KEY,entered);} else if(entered!==stored){toast('Enter the technician PIN to lock this scenario.');return;} editingLocked=true; save(); renderScenarioLibrary(); toast('Scenario locked.'); }
  function unlockScenario() { const entered=$('pinInput').value.trim(), stored=localStorage.getItem(PIN_KEY); if(stored&&entered!==stored){toast('Incorrect technician PIN.');return;} editingLocked=false; save(); renderScenarioLibrary(); toast('Editing unlocked.'); }
  function importScenarioFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        installImportedPayload(JSON.parse(reader.result));
      } catch { $('saveStatus').textContent='Could not import that file. Choose a valid Sim Monitor scenario JSON file.'; }
      $('importFile').value='';
    };
    reader.onerror = () => { $('saveStatus').textContent='Could not read the selected scenario file.'; $('importFile').value=''; };
    reader.readAsText(file);
  }
  function toDisplayTemp(tempC) { return temperatureUnit==='F' ? tempC*9/5+32 : tempC; }
  function toCelsius(value) { return temperatureUnit==='F' ? (value-32)*5/9 : value; }
  function tempUnitLabel() { return temperatureUnit==='F' ? '°F' : '°C'; }
  function formatTemp(value) { return Number.isFinite(value) ? toDisplayTemp(value).toFixed(1) : ''; }
  function currentPresets() { return presets.slice(0, Math.max(1, Math.min(10, +$('presetCount').value))); }
  function makeEditor() {
    const count = Math.max(1, Math.min(10, +$('presetCount').value));
    while (presets.length < count) presets.push(copyPreset(defaults[Math.min(presets.length, defaults.length-1)]));
    $('tempUnit').value=temperatureUnit;
    const tempMin=temperatureUnit==='F' ? 86 : 30, tempMax=temperatureUnit==='F' ? 113 : 45;
    $('presetEditor').innerHTML = `<div class="table-header"><span>State</span><span>Notes</span><span>HR</span><span>Rhythm</span><span>SpO₂ (%)</span><span>Sys</span><span>Dia</span><span>ETCO₂</span><span>RR</span><span>Temp</span><span>Transition</span></div>` + currentPresets().map((p,i) => `<section class="preset-form" data-index="${i}"><h2>State ${i+1}</h2><div class="field-grid"><label class="field notes-field">Operator notes<textarea data-key="notes">${escapeHtml(p.notes || '')}</textarea></label><label class="field">Heart rate<input data-key="hr" type="number" min="20" max="240" value="${p.hr}" required></label><label class="field">Rhythm<select data-key="rhythm">${rhythmOptions.map(r=>`<option ${r===p.rhythm?'selected':''}>${r}</option>`).join('')}</select></label><label class="field">SpO₂ (%)<input data-key="spo2" type="number" min="0" max="100" step="1" value="${p.spo2}" aria-label="SpO2 percentage" required></label><label class="field">Systolic BP<input data-key="sbp" type="number" min="30" max="260" value="${p.sbp}" required></label><label class="field">Diastolic BP<input data-key="dbp" type="number" min="0" max="180" value="${p.dbp}" required></label><label class="field">ETCO₂ (kPa)<input data-key="etco2" type="number" min="0" max="15" step="0.1" value="${p.etco2}" required></label><label class="field">Respiratory rate<input data-key="rr" type="number" min="4" max="60" value="${p.rr}" required></label><label class="field">Temperature (${tempUnitLabel()})<input data-key="tempC" type="number" min="${tempMin}" max="${tempMax}" step="0.1" value="${formatTemp(p.tempC)}" required></label></div><div class="transition-row"><strong>Transition:</strong><label><input type="radio" name="transition-${i}" value="immediate" ${p.transition==='immediate'?'checked':''}> Immediate</label><label><input type="radio" name="transition-${i}" value="timed" ${p.transition!=='immediate'?'checked':''}> Over <input data-key="duration" type="number" min="1" max="120" value="${p.duration || 8}" required> sec</label></div></section>`).join('');
  }
  function readEditor() { document.querySelectorAll('.preset-form').forEach((form,i) => { form.querySelectorAll('[data-key]').forEach(el => { const key=el.dataset.key, value=el.type==='number' ? +el.value : el.value; presets[i][key] = key==='tempC' ? toCelsius(value) : value; }); presets[i].transition = form.querySelector(`input[name="transition-${i}"]:checked`).value; }); save(); }
  function validateEditor() { const invalid=document.querySelector('.preset-form :invalid'); if (!invalid) return true; invalid.focus(); $('saveStatus').textContent='Enter valid values for every state before starting.'; return false; }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
  async function requestScreenWakeLock() {
    if (!('wakeLock' in navigator) || document.hidden) return;
    try {
      if (!screenWakeLock) screenWakeLock = await navigator.wakeLock.request('screen');
      screenWakeLock.addEventListener('release', () => { screenWakeLock = null; });
    } catch {}
  }
  async function releaseScreenWakeLock() {
    if (!screenWakeLock) return;
    try { await screenWakeLock.release(); } catch {}
    screenWakeLock = null;
  }
  function showMonitor() { if (!validateEditor()) return; readEditor(); readAlarmSettings(); alarmSilenced=false; activeAlarms=[]; $('setupView').classList.add('hidden'); $('monitorView').classList.remove('hidden'); $('monitorScenario').textContent=metadata.name||'SIMULATION ONLY'; buildPresetButtons(); activePreset=0; state=vitalState(presets[0]); target={...state}; scenarioStart=performance.now(); simTime=0; sampleClock=0; waveClockT=0; wavePhase=0; waveBeatIndex=0; respClockT=0; respPhase=0; previousRhythm=presets[0].rhythm; rhythmBlendStart=-Infinity; waveHistory=[]; beat=null; resetAfibSchedule(); resizeAll(); updateDisplay(); updateAlarms(); startLoop(); requestScreenWakeLock(); }
  function buildPresetButtons() { $('presetButtons').innerHTML=currentPresets().map((_,i)=>`<button class="preset-button" data-preset="${i}" title="Select preset ${i+1} — press ${i===9?'0':i+1}">${i+1}</button>`).join(''); markPreset(); }
  function markPreset() { document.querySelectorAll('.preset-button').forEach((b,i)=>b.classList.toggle('active',i===activePreset)); }
  function selectPreset(index) { if (!presets[index]) return; readEditor(); const oldRhythm=presets[activePreset]?.rhythm||rhythmOptions[0]; activePreset=index; const p=presets[index]; if(oldRhythm!==p.rhythm){previousRhythm=oldRhythm;rhythmBlendStart=simTime;} target=vitalState(p); state=transition && transition.active ? {...state} : {...state}; if (p.transition==='immediate' || !p.duration) { state={...target}; transition=null; } else transition={active:true,start:performance.now(),duration:p.duration*1000,from:{...state},to:{...target}}; beat=null; resetAfibSchedule(); markPreset(); updateDisplay(); }
  function evaluateAlarms() { if(!alarmConfig.enabled)return []; const checks=[['hr',state.hr,alarmConfig.hrLow,alarmConfig.hrHigh,'HR','hrPanel'],['spo2',state.spo2,alarmConfig.spo2Low,null,'SpO₂','spo2Panel'],['sbp',state.sbp,alarmConfig.sbpLow,null,'SBP','bpPanel'],['map',mapFor(state),alarmConfig.mapLow,null,'MAP','bpPanel'],['rr',state.rr,alarmConfig.rrLow,alarmConfig.rrHigh,'RR','respPanel'],['etco2',state.etco2,alarmConfig.etco2Low,alarmConfig.etco2High,'ETCO₂','respPanel'],['tempC',state.tempC,alarmConfig.tempLow,alarmConfig.tempHigh,'TEMP','respPanel']]; return checks.filter(([,value,low,high])=>(Number.isFinite(low)&&value<low)||(Number.isFinite(high)&&value>high)).map(([,value,low,high,label,panel])=>({label,value,low,high,panel})); }
  function updateAlarms(now=performance.now()) { const next=evaluateAlarms(), changed=next.map(a=>a.label).join('|')!==activeAlarms.map(a=>a.label).join('|'); activeAlarms=next; ['hrPanel','spo2Panel','bpPanel','respPanel'].forEach(id=>$(id).classList.remove('alarm-active')); next.forEach(a=>$(a.panel).classList.add('alarm-active')); const banner=$('alarmBanner'); if(next.length){banner.classList.remove('hidden');$('alarmBannerText').textContent=`ALARM · ${next.map(a=>a.label).join(' · ')}`; if(changed)alarmSilenced=false; if(!alarmSilenced&&!muted&&now-alarmLastTone>900){alarmTone();alarmLastTone=now;}}else{banner.classList.add('hidden');alarmSilenced=false;}}
  function alarmTone(){try{audioContext ||= new (window.AudioContext||window.webkitAudioContext)();if(audioContext.state==='suspended')audioContext.resume();const now=audioContext.currentTime;[880,660].forEach((freq,i)=>{const o=audioContext.createOscillator(),g=audioContext.createGain();o.frequency.value=freq;o.type='square';g.gain.setValueAtTime(.0001,now+i*.12);g.gain.exponentialRampToValueAtTime(.06,now+i*.12+.01);g.gain.exponentialRampToValueAtTime(.0001,now+i*.12+.09);o.connect(g).connect(audioContext.destination);o.start(now+i*.12);o.stop(now+i*.12+.1);});}catch{}}
  function silenceAlarms(){alarmSilenced=true;$('alarmSilenceButton').textContent='Alarms silenced';$('alarmSilenceButton2').textContent='Alarms silenced';}
  function updateDisplay() { $('hrValue').textContent=Math.round(state.hr); $('spo2Value').textContent=Math.round(state.spo2); $('sbpValue').textContent=Math.round(state.sbp); $('dbpValue').textContent=Math.round(state.dbp); $('mapValue').textContent=mapFor(state); $('etco2Value').textContent=state.etco2.toFixed(1); $('rrValue').textContent=Math.round(state.rr); $('tempValue').textContent=toDisplayTemp(state.tempC).toFixed(1); $('tempUnitLabel').textContent=tempUnitLabel(); }
  function resizeCanvas(canvas) { const rect=canvas.getBoundingClientRect(), dpr=window.devicePixelRatio||1; if (!rect.width||!rect.height) return; const w=Math.round(rect.width*dpr), h=Math.round(rect.height*dpr); if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h; const ctx=canvas.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);} }
  function resizeAll() { canvases.forEach(resizeCanvas); }
  function lerp(a,b,t){return a+(b-a)*t;}
  function updateTransition(now) { if(!transition?.active) return; const t=Math.min(1,(now-transition.start)/transition.duration); Object.keys(state).forEach(k=>state[k]=lerp(transition.from[k],transition.to[k],t)); if(t>=1) transition=null; }
  function gaussian(x, center, width) { const d=(x-center)/width; return Math.exp(-d*d*2); }
  function phaseAt(t, period) { return ((t%period)+period)%period/period; }
  function sinusEcg(phase) { return gaussian(phase,.18,.04)*.16 - gaussian(phase,.285,.024)*.16 + gaussian(phase,.30,.026)*1.0 - gaussian(phase,.335,.028)*.28 + gaussian(phase,.52,.095)*.3; }
  function afibEcg(phase,t) { return Math.sin(t*31)*.025 + Math.sin(t*47)*.018 + gaussian(phase,.30,.017)*1.0 - gaussian(phase,.335,.022)*.28 + gaussian(phase,.52,.095)*.25; }
  function flutterEcg(phase,t) { const saw=((t*5.2)%1+1)%1; return (saw<.82?saw*.055:(1-saw)*.055) + gaussian(phase,.30,.017)*1.0 - gaussian(phase,.335,.022)*.28 + gaussian(phase,.52,.095)*.25; }
  function pvcEcg(phase) { return -gaussian(phase,.24,.045)*.35 + gaussian(phase,.34,.05)*.78 - gaussian(phase,.47,.055)*.42 + gaussian(phase,.68,.11)*.18; }
  function vtEcg(phase) { return gaussian(phase,.28,.065)*.75 - gaussian(phase,.48,.08)*.58 + gaussian(phase,.68,.08)*.3; }
  function vfEcg(t) { return Math.sin(t*18)*.13 + Math.sin(t*31)*.09 + Math.sin(t*43)*.055 + Math.sin(t*67)*.035; }
  function asystoleEcg(t) { return Math.sin(t*17)*.008 + Math.sin(t*29)*.005; }
  function resetAfibSchedule() { afibSchedule=[]; afibAudioIndex=0; if (presets[activePreset]?.rhythm !== 'Atrial fibrillation') return; const base=60/Math.max(20,state.hr); let t=simTime-20; while(t<simTime+35){ t += base*(.68+Math.random()*.64); afibSchedule.push(t); } while(afibAudioIndex<afibSchedule.length && afibSchedule[afibAudioIndex]<=simTime) afibAudioIndex++; }
  function ensureAfibSchedule() { if (presets[activePreset]?.rhythm !== 'Atrial fibrillation') return; if (!afibSchedule.length) resetAfibSchedule(); const base=60/Math.max(20,state.hr); while (afibSchedule[afibSchedule.length-1] < simTime+35) { const last=afibSchedule[afibSchedule.length-1]; afibSchedule.push(last+base*(.68+Math.random()*.64)); } }
  function previousAfibBeat(t) { ensureAfibSchedule(); let previous=-Infinity; for (const event of afibSchedule) { if (event>t) break; previous=event; } return previous; }
  function afibTrace(t) { const previous=previousAfibBeat(t), since=t-previous; return (since>=0 && since<.8) ? afibEcg(.30+since,state.hr*t) : Math.sin(t*31)*.025 + Math.sin(t*47)*.018; }
  function afibPulsePhase(t) { const previous=previousAfibBeat(t), since=t-previous, period=60/Math.max(20,state.hr); return since>=0 && since<period ? since/period : 1; }
  function isNoPulseRhythm(rhythm) { return rhythm==='Ventricular fibrillation' || rhythm==='Asystole'; }
  function rhythmEcgAt(t, phase, rhythm) { if(rhythm==='Atrial fibrillation')return afibTrace(t); if(rhythm==='Atrial flutter')return flutterEcg(phase,t); if(rhythm==='PVCs')return waveBeatIndex%3===2?pvcEcg(phase):sinusEcg(phase); if(rhythm==='Monomorphic ventricular tachycardia')return vtEcg(phase); if(rhythm==='Ventricular fibrillation')return vfEcg(t); if(rhythm==='Asystole')return asystoleEcg(t); return sinusEcg(phase); }
  function pulseShape(phase, arterial=false) { if (phase < .10) return phase / .10; if (phase < .22) return 1 - (phase-.10)/.12*.18; if (phase < .62) return .82 - (phase-.22)/.40*.47; if (phase < .72) return .35 - (phase-.62)/.10*.10; return 0; }
  function smoothstep(x) { return x*x*(3-2*x); }
  function plethShape(phase) {
    if (phase<0 || phase>=1) return 0;
    if (phase<.085) return smoothstep(phase/.085);
    const elapsed=phase-.085;
    const primary=.98*Math.exp(-elapsed*3.35);
    const notch=.15*Math.exp(-Math.pow((phase-.31)/.032,2));
    const shoulder=.105*Math.exp(-Math.pow((phase-.37)/.055,2));
    const taper=phase>.78 ? 1-smoothstep((phase-.78)/.22) : 1;
    return Math.max(0,(primary-notch+shoulder)*taper);
  }
  function advanceWavePhase(t) { if(t<waveClockT){return wavePhase;} const dt=t-waveClockT; waveClockT=t; const period=60/Math.max(20,state.hr), previous=wavePhase; wavePhase=(wavePhase+dt/period)%1; if(wavePhase<previous)waveBeatIndex++; return wavePhase; }
  function peripheralPlethAt(t,rhythm,cardiacPhase) { if(isNoPulseRhythm(rhythm))return 0; const pulseDelay=.16, period=60/Math.max(20,state.hr), phase=rhythm==='Atrial fibrillation'?afibPulsePhase(t-pulseDelay):((cardiacPhase-pulseDelay/period)+1)%1; let amplitude=.72; if(rhythm==='PVCs'&&waveBeatIndex%3===2)amplitude=.08; if(rhythm==='Monomorphic ventricular tachycardia')amplitude=.48; return plethShape(phase)*amplitude; }
  function advanceRespPhase(t) { if(t<respClockT)return respPhase; const dt=t-respClockT; respClockT=t; respPhase=(respPhase+dt/(60/Math.max(4,state.rr)))%1; return respPhase; }
  function sampleWaves(t) { const rhythm=presets[activePreset]?.rhythm||rhythmOptions[0], p=advanceWavePhase(t), currentEcg=rhythmEcgAt(t,p,rhythm), oldEcg=previousRhythm!==rhythm?rhythmEcgAt(t,p,previousRhythm):currentEcg, currentPulse=peripheralPlethAt(t,rhythm,p), oldPulse=previousRhythm!==rhythm?peripheralPlethAt(t,previousRhythm,p):currentPulse, blend=previousRhythm!==rhythm?Math.min(1,Math.max(0,(t-rhythmBlendStart)/.45)):1, ecg=lerp(oldEcg,currentEcg,blend), pulse=lerp(oldPulse,currentPulse,blend), rp=advanceRespPhase(t); if(blend>=1)previousRhythm=rhythm; return {ecg,pleth:pulse,arterial:pulse,capno:rp<.12?rp/.12*.82:rp<.58?.82:rp<.7?.82*(1-(rp-.58)/.12):0}; }
  function addWaveSamples() { const interval=1/WAVE_SAMPLE_RATE; while(sampleClock<=simTime){ waveHistory.push({t:sampleClock,...sampleWaves(sampleClock)}); sampleClock+=interval; } const cutoff=simTime-16; while(waveHistory.length && waveHistory[0].t<cutoff) waveHistory.shift(); }
  function drawTrace(canvas, kind) { const ctx=canvas.getContext('2d'), w=canvas.clientWidth, h=canvas.clientHeight; if(!w||!h)return; const speed=kind==='capno'?70:95, start=simTime-w/speed; ctx.clearRect(0,0,w,h); ctx.strokeStyle='rgba(130,165,158,.11)';ctx.lineWidth=1;ctx.beginPath();for(let x=0;x<w;x+=64){ctx.moveTo(x,0);ctx.lineTo(x,h);}for(let y=0;y<h;y+=32){ctx.moveTo(0,y);ctx.lineTo(w,y);}ctx.stroke();ctx.strokeStyle=kind==='ecg'?'#4bea91':kind==='pleth'?'#eadb54':kind==='arterial'?'#ff796e':'#edf3f0'; ctx.lineWidth=1.8; ctx.lineCap='round'; ctx.lineJoin='round'; ctx.shadowBlur=kind==='ecg'?4:2;ctx.shadowColor=ctx.strokeStyle;ctx.beginPath(); let started=false; for(const sample of waveHistory){ if(sample.t<start)continue; const x=(sample.t-start)*speed, y=h/2-sample[kind]*h*.38; if(!started){ctx.moveTo(x,y);started=true;}else ctx.lineTo(x,y); } if(started)ctx.stroke();ctx.shadowBlur=0; }
  function nextBeat(now) { const rhythm=presets[activePreset]?.rhythm||rhythmOptions[0]; if(rhythm==='Ventricular fibrillation'||rhythm==='Asystole')return; if(rhythm==='Atrial fibrillation'){ ensureAfibSchedule(); while(afibAudioIndex<afibSchedule.length && simTime>=afibSchedule[afibAudioIndex]){if(!muted)beep();afibAudioIndex++;} return; } const base=60/Math.max(20,state.hr); if(!beat || now>=beat.next){ const count=beat?.count||0; beat={next:now+base*1000,count:count+1}; if(!muted) beep(rhythm==='PVCs'&&count%3===2?'pvc':rhythm==='Monomorphic ventricular tachycardia'?'vt':'normal'); } }
  function beep(kind='normal'){ try{ audioContext ||= new (window.AudioContext||window.webkitAudioContext)(); if(audioContext.state==='suspended')audioContext.resume(); const o=audioContext.createOscillator(),g=audioContext.createGain();o.frequency.value=kind==='pvc'?620:kind==='vt'?560:760;o.type='sine';g.gain.setValueAtTime(.0001,audioContext.currentTime);g.gain.exponentialRampToValueAtTime(.045,audioContext.currentTime+.005);g.gain.exponentialRampToValueAtTime(.0001,audioContext.currentTime+.075);o.connect(g).connect(audioContext.destination);o.start();o.stop(audioContext.currentTime+.08);}catch{} }
  function animate(now){ raf=requestAnimationFrame(animate); if(!lastFrame)lastFrame=now; const dt=Math.min(.1,(now-lastFrame)/1000);lastFrame=now;if(!paused){simTime+=dt;updateTransition(now);updateDisplay();updateAlarms(now);nextBeat(now);addWaveSamples();canvases.forEach((c,i)=>drawTrace(c,['ecg','pleth'][i])); $('clock').textContent=formatTime((now-scenarioStart)/1000);} }
  function startLoop(){ if(!raf)raf=requestAnimationFrame(animate); }
  function formatTime(s){s=Math.max(0,Math.floor(s));return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`;}
  function wakeControls(){const controls=$('monitorView').querySelector('.monitor-controls');controls.classList.remove('idle');clearTimeout(idleTimer);idleTimer=setTimeout(()=>controls.classList.add('idle'),5000);}
  function toggleMute(){muted=!muted;$('muteButton').innerHTML=`<span id="muteIcon" aria-hidden="true">${muted?'🔇':'🔊'}</span> ${muted?'Unmute':'Mute'}`;if(!muted)beep();wakeControls();}
  function togglePause(){paused=!paused;$('pauseButton').textContent=paused?'Resume':'Pause';wakeControls();}
  $('presetCount').onchange=()=>{readEditor();makeEditor();save();};
  $('tempUnit').onchange=()=>{readEditor();temperatureUnit=$('tempUnit').value;localStorage.setItem(TEMP_UNIT_KEY,temperatureUnit);makeEditor();save();};
  $('presetEditor').addEventListener('input',readEditor);
  $('presetEditor').addEventListener('change',readEditor);
  document.querySelectorAll('.alarm-settings input').forEach(el=>el.addEventListener('input',readAlarmSettings));
  $('startButton').onclick=showMonitor;
  $('scenarioSelect').onchange=e=>selectScenario(e.target.value);
  $('newScenarioButton').onclick=createScenario; $('duplicateScenarioButton').onclick=duplicateScenario; $('deleteScenarioButton').onclick=deleteScenario;
  ['scenarioName','scenarioDescription','scenarioAuthor','scenarioCourse'].forEach(id=>$(id).addEventListener('input',readMetadata));
  $('lockButton').onclick=lockScenario; $('unlockButton').onclick=unlockScenario;
  $('exportButton').onclick=exportScenario;
  $('importButton').onclick=()=>$('importFile').click();
  $('importFile').onchange=e=>importScenarioFile(e.target.files[0]);
  $('clearButton').onclick=()=>{presets=Array.from({length:+$('presetCount').value},blankPreset);makeEditor();save();$('saveStatus').textContent='Presets cleared. Enter new values to start over.';};
  $('presetButtons').onclick=e=>{const b=e.target.closest('[data-preset]');if(b){selectPreset(+b.dataset.preset);wakeControls();}};
  $('previousButton').onclick=()=>{selectPreset((activePreset-1+currentPresets().length)%currentPresets().length);wakeControls();};
  $('nextButton').onclick=()=>{selectPreset((activePreset+1)%currentPresets().length);wakeControls();};
  $('muteButton').onclick=toggleMute; $('pauseButton').onclick=togglePause;
  $('alarmSilenceButton').onclick=silenceAlarms; $('alarmSilenceButton2').onclick=silenceAlarms;
  $('resetButton').onclick=()=>{cancelAnimationFrame(raf);raf=0;paused=false;activeAlarms=[];clearTimeout(idleTimer);releaseScreenWakeLock();$('monitorView').classList.add('hidden');$('setupView').classList.remove('hidden');makeEditor();renderScenarioLibrary();renderAlarmSettings();};
  $('monitorView').addEventListener('pointermove',wakeControls); $('monitorView').addEventListener('keydown',wakeControls);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden&&!$('monitorView').classList.contains('hidden'))requestScreenWakeLock();});
  window.addEventListener('keydown',e=>{if($('monitorView').classList.contains('hidden')||['INPUT','TEXTAREA','SELECT'].includes(document.activeElement?.tagName))return; if(/^[1-9]$/.test(e.key)){const i=+e.key-1;if(presets[i])selectPreset(i);}else if(e.key==='0'&&presets[9])selectPreset(9);else if(e.key.toLowerCase()==='m')toggleMute();else if(e.code==='Space'){e.preventDefault();togglePause();}else if(e.key.toLowerCase()==='r')$('resetButton').click();wakeControls();});
  window.addEventListener('resize',resizeAll);
  $('setupVersion').textContent=APP_VERSION;
  $('monitorVersion').textContent=APP_VERSION;
  makeEditor();
  renderScenarioLibrary();
  renderAlarmSettings();
  if('serviceWorker' in navigator) window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
