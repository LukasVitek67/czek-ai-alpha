'use strict';
// Mock-only reference consumer for the pinned schema subset in ../codex-app-server-mock.js.
// No SDK, system transport, credentials, subprocess or application imports.
function referenceTextClient({ write, complete }) {
  const maxBytes = 65536;
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const own = (value, key) => Object.hasOwn(value, key);
  const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const send = frame => write(JSON.stringify(frame) + '\n');
  const id = value => typeof value === 'string' && value.length > 0;
  let phase = 'new', threadId, turnId;
  let chunks = [], bytes = 0, early = [];
  const items = new Map();

  function end(state, text) {
    if (phase === 'done') return;
    phase = 'done';
    chunks = []; bytes = 0; early = []; items.clear();
    complete(text === undefined ? { state } : { state, text });
  }
  function stop(state) {
    if (phase === 'done') return;
    if (phase === 'active') send({ id: 3, method: 'turn/interrupt', params: { threadId, turnId } });
    end(state);
  }

  function deny(frame) {
    const { id, method } = frame;
    if (method === 'item/commandExecution/requestApproval' || method === 'item/fileChange/requestApproval') {
      send({ id, result: { decision: 'decline' } });
    } else if (method === 'mcpServer/elicitation/request') {
      send({ id, result: { action: 'decline', content: null } });
    } else {
      send({ id, error: { code: -32601, message: 'Method not permitted in text fixture' } });
    }
  }

  function notification({ method, params }) {
    if (!object(params) || params.threadId !== threadId) return;
    // The server can stream before it answers turn/start. Until the reply
    // provides the turn ID, nothing from this bounded queue can become output.
    if (phase === 'turn' && (/^item\//.test(method) || method === 'turn/completed' || method === 'model/rerouted')) {
      if (early.length >= 16) return end('protocol');
      early.push({ method, params });
      return;
    }
    if (phase !== 'active') return;
    if (method === 'turn/completed') {
      const turn = params.turn;
      if (turn?.id !== turnId) return;
      if (turn.status === 'failed' || turn.status === 'interrupted') return end(turn.status);
      if (turn.status !== 'completed' || turn.error !== null) return end('protocol');
      const final = [...items.values()].map(item => item.final).filter(text => text !== undefined);
      if (final.length > 1) return end('protocol');
      return final.length === 1 ? end('answer', final[0]) : end('empty');
    }
    if (params.turnId !== turnId) return;
    if (method === 'model/rerouted') return stop('policy');
    if (method === 'item/agentMessage/delta') {
      // Provisional text is intentionally not displayed in this mock-only slice.
      return;
    }
    if (method !== 'item/started' && method !== 'item/completed') return;
    const item = params.item;
    if (!object(item) || !id(item.id)) return end('protocol');
    if (['reasoning', 'plan', 'userMessage'].includes(item.type)) return;
    if (item.type !== 'agentMessage') return stop('policy');
    // The text fixture never renders a withheld answer or a replacement payload.
    const display = item.moderation?.display?.mode;
    if (display === 'hide' || display === 'block') return stop('policy');
    const eligible = item.phase == null || item.phase === 'final_answer';
    if (method === 'item/started') {
      if (items.has(item.id) || items.size >= 16) return end('protocol');
      items.set(item.id, { eligible, completed: false });
      return;
    }
    const seen = items.get(item.id);
    if (!seen || seen.completed) return;
    seen.completed = true;
    if (!eligible || !seen.eligible) return;
    if (typeof item.text !== 'string') return end('protocol');
    if (item.text.trim()) seen.final = item.text;
  }

  let userText;
  function response(frame) {
    const waiting = { init: 0, thread: 1, turn: 2 }[phase];
    if (frame.id !== waiting) return;
    const result = frame.result;
    if (frame.error != null || !object(result)) return end('protocol');
    if (phase === 'init') {
      if (!id(result.userAgent)) return end('protocol');
      phase = 'thread';
      send({ method: 'initialized', params: {} });
      send({ id: 1, method: 'thread/start', params: {
        cwd: '/fixture/work', model: 'fixture-model', sandbox: 'read-only', approvalPolicy: 'on-request', ephemeral: true,
      } });
    } else if (phase === 'thread') {
      if (!id(result.thread?.id) || result.thread.ephemeral !== true ||
          result.model !== 'fixture-model' || result.modelProvider !== 'fixture' ||
          result.thread.modelProvider !== 'fixture' || result.cwd !== '/fixture/work' ||
          result.thread.cwd !== '/fixture/work' || result.approvalPolicy !== 'on-request' ||
          result.sandbox?.type !== 'readOnly' || result.sandbox.networkAccess !== false) return end('protocol');
      threadId = result.thread.id;
      phase = 'turn';
      send({ id: 2, method: 'turn/start', params: { threadId, input: [{ type: 'text', text: userText }] } });
    } else if (phase === 'turn') {
      if (!id(result.turn?.id) || result.turn.status !== 'inProgress') return end('protocol');
      turnId = result.turn.id;
      phase = 'active';
      const pending = early; early = [];
      for (const event of pending) notification(event);
    }
  }

  function dispatch(frame) {
    if (!object(frame)) return end('protocol');
    if (own(frame, 'id') && !Number.isSafeInteger(frame.id) && !id(frame.id)) return end('protocol');
    if (own(frame, 'method')) {
      if (!id(frame.method)) return end('protocol');
      if (own(frame, 'id')) deny(frame); else notification(frame);
    } else if (own(frame, 'id')) {
      response(frame);
    } else {
      end('protocol');
    }
  }
  function feed(input) {
    if (phase === 'done') return;
    if (!Buffer.isBuffer(input) || phase === 'new') return end('protocol');
    for (let at = 0; at < input.length && phase !== 'done';) {
      const nl = input.indexOf(10, at);
      const until = nl < 0 ? input.length : nl;
      bytes += until - at;
      if (bytes > maxBytes) return end('protocol');
      chunks.push(input.subarray(at, until));
      if (nl < 0) return;
      let frame;
      try { frame = JSON.parse(decoder.decode(Buffer.concat(chunks, bytes))); }
      catch { return end('protocol'); }
      chunks = []; bytes = 0; at = nl + 1;
      dispatch(frame);
    }
  }
  function start(prompt) {
    if (phase !== 'new') return;
    if (typeof prompt !== 'string' || Buffer.byteLength(prompt) > 16384 || !prompt.trim()) return end('invalid');
    userText = prompt;
    phase = 'init';
    send({ id: 0, method: 'initialize', params: { clientInfo: { name: 'czek_fixture', title: 'Czek fixture', version: '0.0.0' } } });
  }
  return { start, feed, cancel: () => stop('cancelled'), eof: () => end('eof') };
}

module.exports = { referenceTextClient };
