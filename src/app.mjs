import { decodeScore, example, key as scoreKey } from './score.mjs';
import { ticksPerBeat, wrapTicks } from './clock.mjs';
import { toWave } from './wave.mjs';
import {
  buildWorkbench,
  normalizeLimit,
  normalizeDraft,
  DEFAULT_LIMIT,
} from './mixing.mjs';

const read = id => document.getElementById(id);
const fields = Object.keys(example);
const audio = read('audio');
const canvas = read('timeline');
const STORE_KEY = 'meter-strip/workbench-v2';

let workbench = null;
let selectedDraft = 'sequential';
let monitor = null;
let listenUrl;
let hoverLimitFrame = null;

function edit() {
  return Object.fromEntries(fields.map(name => {
    const field = read(name);
    const value = name === 'rate' ? Number(field.value) : typeof example[name] === 'number' ? field.valueAsNumber : field.value;
    return [name, value];
  }));
}

function readLimit() {
  return normalizeLimit(read('limit').value);
}

function readDraft() {
  const checked = document.querySelector('input[name="draft"]:checked');
  return normalizeDraft(checked ? checked.value : selectedDraft);
}

function setDraft(value) {
  selectedDraft = normalizeDraft(value);
  const radio = document.querySelector(`input[name="draft"][value="${selectedDraft}"]`);
  if (radio) radio.checked = true;
}

function fill(values) {
  for (const [name, value] of Object.entries(values)) {
    const field = read(name);
    if (field) field.value = value;
  }
}

function note(text, error = false) {
  read('status').textContent = text;
  read('status').dataset.error = String(error);
}

function clearAudio() {
  audio.pause();
  audio.removeAttribute('src');
  audio.load();
  if (listenUrl) URL.revokeObjectURL(listenUrl);
  listenUrl = null;
}

function currentDraft() {
  return workbench ? workbench.drafts[selectedDraft] : null;
}

function trackFor(mode) {
  if (!workbench) return null;
  const drafts = workbench.drafts;
  if (mode === 'uniform-mix') return drafts.uniform.mix;
  if (mode === 'sequential-mix') return drafts.sequential.feasible ? drafts.sequential.mix : null;
  if (mode === 'adopted-a') return currentDraft()?.stems[0] ?? null;
  if (mode === 'adopted-b') return currentDraft()?.stems[1] ?? null;
  return null;
}

const MONITOR_TEXT = {
  'uniform-mix': '正在试听：档一 · 两声部同一比例的合奏（WAV 由当前计算实时生成）',
  'sequential-mix': '正在试听：档二 · A 参照不动、B 逐击限幅的合奏',
  'adopted-a': '正在试听：采用稿的 A 分轨',
  'adopted-b': '正在试听：采用稿的 B 分轨',
};

function hear(mode) {
  monitor = mode;
  clearAudio();
  updateUI();
  const label = read('monitor-label');
  if (!workbench) {
    label.textContent = '尚未加载音频';
    return;
  }
  const track = trackFor(mode);
  if (!track) {
    label.textContent = '这个混音在当前谱与上限下无法交付，请查看报告说明。';
    return;
  }
  listenUrl = URL.createObjectURL(new Blob([toWave(workbench.settings.rate, track)], { type: 'audio/wav' }));
  audio.src = listenUrl;
  label.textContent = MONITOR_TEXT[mode] ?? '';
  audio.play().catch(() => { /* the native control stays usable if autoplay is blocked */ });
}

function updateUI() {
  for (const button of document.querySelectorAll('[data-hear]')) {
    const mode = button.dataset.hear;
    let disabled = !workbench;
    if (mode === 'sequential-mix' && workbench && !workbench.drafts.sequential.feasible) disabled = true;
    button.disabled = disabled;
    button.setAttribute('aria-pressed', String(monitor === mode));
  }
  const adoptedBlocked = selectedDraft === 'sequential' && workbench && !workbench.drafts.sequential.feasible;
  for (const button of document.querySelectorAll('[data-download]')) {
    button.disabled = !workbench || adoptedBlocked;
  }
  read('adopted-name').textContent = selectedDraft === 'uniform' ? '档一 · 统一比例' : '档二 · B 逐击限幅';
  read('summary-uniform').classList.toggle('adopted', Boolean(workbench && selectedDraft === 'uniform'));
  read('summary-sequential').classList.toggle('adopted', Boolean(workbench && selectedDraft === 'sequential'));
}

function cell(text, className = '') {
  const td = document.createElement('td');
  if (className) td.className = className;
  td.textContent = text;
  return td;
}

function renderEmptyReport() {
  const alert = read('seq-alert');
  alert.hidden = true;
  alert.textContent = '';
  read('sum-uniform-gain').textContent = '尚未计算';
  read('sum-uniform-pre').textContent = '';
  read('sum-uniform-post').textContent = '';
  read('sum-seq-ref').textContent = '尚未计算';
  read('sum-seq-final').textContent = '';
  read('sum-seq-count').textContent = '';
  read('breport-body').innerHTML =
    '<tr class="placeholder"><td colspan="8">Render 后这里列出每一次 B 起点、音量、限制帧，以及限前 / 限后的实际 PCM 峰。</td></tr>';
}

function reportRow(row, rate) {
  const tr = document.createElement('tr');
  if (row.ratio < 1) tr.classList.add('row-limited');
  tr.dataset.step = String(row.step);
  tr.dataset.limitFrame = row.limitFrame === null ? '' : String(row.limitFrame);

  tr.appendChild(cell(`B${row.step}`, 'step-cell'));
  const frameCell = cell(String(row.startFrame), 'frame-cell');
  frameCell.title = `B 第 ${row.step} 击实际开始帧（力度 ${row.strength}，声尾 ${row.duration} 采样）`;
  tr.appendChild(frameCell);
  tr.appendChild(cell(`${(row.startFrame / rate * 1000).toFixed(2)} ms`));
  tr.appendChild(cell(row.strength === 2 ? '2 · 重' : '1 · 常'));

  const ratioTd = document.createElement('td');
  const ratioSpan = document.createElement('span');
  ratioSpan.className = `ratio-cell${row.ratio < 1 ? ' attenuated' : ''}`;
  ratioSpan.textContent = `${row.ratio.toFixed(4)} · ${(row.ratio * 100).toFixed(1)}%`;
  ratioSpan.title = row.ratio < 1
    ? `该击统一比例 ${row.ratio.toFixed(6)}；比例约束帧 ${row.ratioFrame ?? '—'}`
    : '未越限，保持原始响度（比例 1）';
  const bar = document.createElement('span');
  bar.className = 'ratio-bar';
  const barFill = document.createElement('i');
  barFill.style.width = `${Math.round(row.ratio * 100)}%`;
  bar.appendChild(barFill);
  ratioTd.append(ratioSpan, bar);
  tr.appendChild(ratioTd);

  tr.appendChild(row.limitFrame === null
    ? cell('—', 'dash')
    : (() => {
        const td = cell(String(row.limitFrame), 'limit-frame');
        td.title = `按实际 16 位 PCM 扫描，该击在第 ${row.limitFrame} 帧首次越限（限前码值 ${row.preCode}）`;
        return td;
      })());

  const pre = cell(String(row.prePeak));
  pre.title = `限前：该击以原比例叠加当前声部，扫描段最大 |PCM|=${row.prePeak}，峰值在第 ${row.preFrame} 帧，码值 ${row.preCode}`;
  tr.appendChild(pre);

  const post = cell(String(row.postPeak), 'peak-after');
  post.title = `限后：采用比例 ${row.ratio.toFixed(4)} 后，扫描段最大 |PCM|=${row.postPeak}，峰值在第 ${row.postFrame} 帧，码值 ${row.postCode}`;
  tr.appendChild(post);

  tr.addEventListener('mouseenter', () => {
    if (row.limitFrame !== null) { hoverLimitFrame = row.limitFrame; draw(); }
  });
  tr.addEventListener('mouseleave', () => { hoverLimitFrame = null; draw(); });
  return tr;
}

function renderReport() {
  const { drafts, settings, limit } = workbench;
  const uniform = drafts.uniform;
  const seq = drafts.sequential;

  read('sum-uniform-gain').textContent =
    `共同比例 g = ${uniform.gain.toFixed(4)}（${(uniform.gain * 100).toFixed(1)}%）`;
  read('sum-uniform-pre').textContent =
    `限前整混实际峰：${uniform.rawPeak.peak} 码 @ 第 ${uniform.rawPeak.frame} 帧（码值 ${uniform.rawPeak.code}）`;
  read('sum-uniform-post').textContent =
    `档一输出实际峰：${uniform.peak.peak} 码 @ 第 ${uniform.peak.frame} 帧 · 上限 ±${limit}`;

  const alert = read('seq-alert');
  if (!seq.feasible) {
    alert.hidden = false;
    alert.textContent = `第二档无法交付：${seq.reason}`;
    read('sum-seq-ref').textContent =
      `A 参照峰 ${seq.referencePeak.peak} 码 @ 第 ${seq.referencePeak.frame} 帧（码值 ${seq.referencePeak.code}）超过 ±${limit}`;
    read('sum-seq-final').textContent = '档二不产生受限混音；请改用档一，或调高峰值上限后重新 Render。';
    read('sum-seq-count').textContent = '';
    read('breport-body').innerHTML =
      '<tr class="placeholder"><td colspan="8">A 参照自身已经越界，档二没有可交的逐击方案。</td></tr>';
    return;
  }

  alert.hidden = true;
  alert.textContent = '';
  read('sum-seq-ref').textContent =
    `A 参照实际峰：${seq.referencePeak.peak} 码 @ 第 ${seq.referencePeak.frame} 帧 · A 全程未改动`;
  read('sum-seq-final').textContent =
    `档二整混实际峰：${seq.peak.peak} 码 @ 第 ${seq.peak.frame} 帧 · 上限 ±${limit}`;
  read('sum-seq-count').textContent =
    `B 共 ${seq.rows.length} 击，其中 ${seq.limitedCount} 击按重叠采样降低；其余保持原响度。`;

  const body = read('breport-body');
  body.replaceChildren(...seq.rows.map(row => reportRow(row, settings.rate)));
}

function draw() {
  const w = canvas.clientWidth, h = canvas.clientHeight, scale = window.devicePixelRatio || 1;
  if (!w || !h) return;
  canvas.width = Math.round(w * scale);
  canvas.height = Math.round(h * scale);
  const c = canvas.getContext('2d');
  c.scale(scale, scale);
  const clear = '#f3efeb', colors = ['#8b4e60', '#24766e'];
  c.fillStyle = clear;
  c.fillRect(0, 0, w, h);
  const view = workbench?.stems ?? null;
  if (!view) return;
  const left = 47, right = w - 27, top = 28, lower = h - 32, wide = right - left;
  const x = (num, den = 1) => left + (num / den) / view.span * wide;
  const line = (a, b, x2, y, color, width = 1) => {
    c.lineWidth = width; c.strokeStyle = color;
    c.beginPath(); c.moveTo(a, b); c.lineTo(x2, y); c.stroke();
  };
  c.font = '11px system-ui'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (let beat = 0; beat <= view.settings.beats; beat++) {
    const a = x(beat * ticksPerBeat);
    line(a, top, a, lower, '#d4c9c3', beat === 0 ? 2 : 1);
    c.fillStyle = '#5e5654';
    c.fillText(String(beat + 1), a, lower + 15);
  }
  for (let voice = 0; voice < 2; voice++) {
    const lane = top + (lower - top) * (voice === 0 ? 0.30 : 0.69);
    line(left, lane, right, lane, '#bcaeaa');
    c.fillStyle = colors[voice];
    c.fillText(voice === 0 ? 'A' : 'B', 22, lane);
    const sequence = view.settings[voice === 0 ? 'sequenceA' : 'sequenceB'];
    const phase = view.settings[voice === 0 ? 'phaseA' : 'phaseB'];
    const count = sequence.trim().split(/\s+/).length;
    for (let i = 0; i < count; i++) {
      const position = x(wrapTicks(i * view.span + phase * count, view.span * count), count);
      const event = view.events.find(item => item.voice === voice && item.step === i + 1);
      c.beginPath(); c.arc(position, lane, event?.strength === 2 ? 7 : 5, 0, 2 * Math.PI);
      c.fillStyle = event ? colors[voice] : clear;
      c.fill(); c.strokeStyle = colors[voice]; c.lineWidth = 1; c.stroke();
    }
  }
  // Actual frame-level limit markers for the sequential B report.
  const seq = workbench.drafts.sequential;
  if (seq.feasible) {
    const laneB = top + (lower - top) * 0.69;
    for (const row of seq.rows) {
      if (row.limitFrame === null) continue;
      const mx = left + (row.limitFrame / view.length) * wide;
      const hot = hoverLimitFrame === row.limitFrame;
      c.save();
      c.strokeStyle = hot ? '#7a1f27' : 'rgba(150,40,48,.55)';
      c.lineWidth = hot ? 2.4 : 1.4;
      c.setLineDash([4, 3]);
      c.beginPath(); c.moveTo(mx, top - 3); c.lineTo(mx, lower); c.stroke();
      c.setLineDash([]);
      c.fillStyle = '#962830';
      c.beginPath();
      c.moveTo(mx, laneB - 7); c.lineTo(mx + 7, laneB); c.lineTo(mx, laneB + 7); c.lineTo(mx - 7, laneB);
      c.closePath(); c.fill();
      c.font = `${hot ? '700 ' : ''}10px system-ui`;
      c.fillStyle = '#962830';
      c.fillText(`B${row.step} 限帧 ${row.limitFrame}`, mx, 11);
      c.restore();
    }
  }
}

function invalidate() {
  workbench = null;
  monitor = null;
  hoverLimitFrame = null;
  clearAudio();
  read('monitor-label').textContent = '设置已改：重新 Render 后才能试听或下载新音频。';
  read('readout').textContent = 'Score, limit or draft changed — render again to recompute.';
  renderEmptyReport();
  updateUI();
  draw();
}

function render() {
  try {
    const settings = edit();
    const limit = readLimit();
    selectedDraft = readDraft();
    workbench = buildWorkbench(settings, limit);
    monitor = null;
    read('readout').textContent =
      `${workbench.stems.length} samples · ${settings.rate} Hz · 上限 ±${limit} · 两稿来自同一谱`;
    renderReport();
    draw();
    updateUI();
    hear(selectedDraft === 'uniform' ? 'uniform-mix' : 'sequential-mix');
    const seq = workbench.drafts.sequential;
    note(`已计算两档混音：档一比例 ${workbench.drafts.uniform.gain.toFixed(4)}；档二${
      seq.feasible ? ` ${seq.limitedCount} 次 B 击被降低，其余保持原响度` : ' A 参照越界，无法交付'
    }。可试听两套合奏与选中稿两条声部。`);
  } catch (error) {
    invalidate();
    note(error.message, true);
  }
}

function downloadTrack(which) {
  if (!workbench) return;
  const draft = currentDraft();
  if (!draft || (draft.kind === 'sequential' && !draft.feasible)) {
    note('当前选用稿在该上限下无法交付，请换档或调高上限后重新 Render。', true);
    return;
  }
  const rate = workbench.settings.rate;
  let track;
  let suffix;
  let label;
  if (which === 'mix') {
    track = draft.mix; suffix = 'mix'; label = '混音';
  } else if (which === 'a') {
    track = draft.stems[0]; suffix = 'voice-A'; label = 'A 分轨';
  } else {
    track = draft.stems[1]; suffix = 'voice-B'; label = 'B 分轨';
  }
  const url = URL.createObjectURL(new Blob([toWave(rate, track)], { type: 'audio/wav' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `meter-strip-${draft.kind}-${suffix}.wav`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  note(`已下载采用稿（${draft.label}）的${label} WAV：${track.length} 样本 · ${rate} Hz · ${anchor.download}。`);
}

read('settings').addEventListener('input', () => {
  invalidate();
  note('谱或峰值上限已修改：之前的音频已失效，请重新 Render。');
});
read('settings').addEventListener('submit', event => {
  event.preventDefault();
  render();
});
document.querySelectorAll('[data-hear]').forEach(button => {
  button.addEventListener('click', () => hear(button.dataset.hear));
});
document.querySelectorAll('[data-download]').forEach(button => {
  button.addEventListener('click', () => downloadTrack(button.dataset.download));
});
document.querySelectorAll('input[name="draft"]').forEach(radio => {
  radio.addEventListener('change', () => {
    selectedDraft = normalizeDraft(radio.value);
    updateUI();
    if (monitor === 'adopted-a' || monitor === 'adopted-b') hear(monitor);
    note(`已选用${selectedDraft === 'uniform' ? '档一 · 统一比例' : '档二 · B 逐击限幅'}；下载目标与选中稿声部已切换（两稿仍来自同一次 Render 的同一谱）。`);
  });
});
read('save').addEventListener('click', () => {
  try {
    const settings = edit();
    const limit = readLimit();
    const draft = readDraft();
    // Validate the full score before persisting.
    buildWorkbench(settings, limit);
    localStorage.setItem(STORE_KEY, JSON.stringify({ version: 2, settings, limit, draft, savedAt: new Date().toISOString() }));
    note(`已保存谱、峰值上限 ±${limit} 与选用${draft === 'uniform' ? '档一' : '档二'}。点 Open saved 可恢复并复核。`);
  } catch (error) {
    note(error.message, true);
  }
});
read('open').addEventListener('click', () => {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved?.version !== 2) throw new Error('This saved workbench uses a different version.');
      fill(saved.settings);
      read('limit').value = saved.limit ?? DEFAULT_LIMIT;
      setDraft(saved.draft ?? 'sequential');
      note('已恢复保存的谱、上限与选用稿，正在重新计算两档…');
      render();
      return;
    }
    const legacy = decodeScore(localStorage.getItem(scoreKey));
    fill(legacy);
    read('limit').value = DEFAULT_LIMIT;
    setDraft('sequential');
    note('打开了旧版保存的谱；上限已置为 14300、选用档二，正在重新计算…');
    render();
  } catch (error) {
    note(error.message, true);
  }
});

fill(example);
setDraft('sequential');
renderEmptyReport();
updateUI();
new ResizeObserver(draw).observe(canvas);
draw();

// Read-only hook for in-browser review / automated checks of the computed drafts.
window.MeterStrip = {
  getWorkbench: () => workbench,
  getSelectedDraft: () => selectedDraft,
};
