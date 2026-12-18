// Manual companion to ArtCraft's Markdown export. No Markdown rendering, IPC or persistence.
(() => {
  'use strict';
  const by = id => document.getElementById('craft' + id);
  const t = (key, vars) => I18N.t(key, vars);
  const maxBytes = 128 * 1024;
  const report = by('Report'), preview = by('Preview'), reportState = by('ReportState');
  const goal = by('Goal'), notes = by('Notes'), checks = by('Checks'), allowed = by('Allowed');
  const brief = by('Brief'), list = by('List'), state = by('State'), select = by('Select');
  let fileRevision = 0, review = null;
  function invalidate() {
    review = null; brief.value = ''; state.textContent = ''; list.replaceChildren(); select.disabled = true;
  }
  for (const field of [goal, notes, checks]) field.oninput = invalidate;
  allowed.onchange = invalidate;
  report.onchange = async () => {
    const revision = ++fileRevision, file = report.files && report.files[0];
    allowed.checked = false; invalidate();
    preview.value = ''; reportState.textContent = '';
    if (!file) return;
    if (!/\.md$/i.test(file.name) || !Number.isSafeInteger(file.size) || file.size < 1 || file.size > maxBytes) {
      reportState.textContent = t('craft.fileError'); return;
    }
    reportState.textContent = t('craft.reading');
    try {
      const buf = await file.arrayBuffer();
      if (revision !== fileRevision) return;
      if (buf.byteLength !== file.size || buf.byteLength > maxBytes) throw Error();
      const text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
      if (!text.trim() || text.includes('\0')) throw Error();
      preview.value = text;
      reportState.textContent = t('craft.previewReady');
    } catch {
      if (revision === fileRevision) reportState.textContent = t('craft.fileError');
    }
  };
  function renderBrief() {
    const done = review.items.filter(item => item.done).length;
    brief.value = ['# '+t('craft.title'), '', '## '+t('craft.goal'), review.goal, '',
      '## '+t('craft.notes'), review.notes, '', '## '+t('craft.checks'),
      ...review.items.map(item => '- ['+(item.done?'x':' ')+'] '+item.label)].join('\n');
    state.textContent = t('craft.count', { done, total: review.items.length });
  }
  by('Build').onclick = () => {
    invalidate();
    const g=goal.value.trim(), n=notes.value.trim(), c=checks.value.trim();
    const labels = c.split(/\r\n|\r|\n/).map(x => x.trim()).filter(Boolean);
    if (!allowed.checked || !g || !n || !labels.length || g.length > 2000 ||
        n.length > 8000 || c.length > 4000 || labels.length > 32) {
      state.textContent = t('craft.missing'); return;
    }
    review = { goal:g, notes:n, items:labels.map(label => ({label,done:false})) };
    for (const item of review.items) {
      const line=document.createElement('label'), box=document.createElement('input'), name=document.createElement('span');
      line.className='row-check'; box.type='checkbox'; name.textContent=item.label;
      box.onchange = () => {
        if (!review || !review.items.includes(item)) return;
        item.done=box.checked; renderBrief();
      };
      line.append(box, name); list.append(line);
    }
    select.disabled=false; renderBrief();
  };
  select.onclick=()=>{ if (review) { brief.focus(); brief.select(); } };
  by('Clear').onclick = () => {
    ++fileRevision; report.value=''; preview.value=''; reportState.textContent='';
    goal.value=''; notes.value=''; checks.value=''; allowed.checked=false; invalidate();
  };
})();
