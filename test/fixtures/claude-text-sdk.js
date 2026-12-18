'use strict';
// Mock-only projection of Claude Agent SDK TS v0.3.280 / CLI v2.1.280.
// https://code.claude.com/docs/en/agent-sdk/typescript#user_message_uuid
// Only the subset exercised here is recognized. No SDK, transport, process, or app imports.
const UUID = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const isUuid = value => typeof value === 'string' && UUID.test(value);
const own = (value, key) => Object.hasOwn(value, key);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const MAX_TEXT_BYTES = 8192;
const humanOrigin = frame => !own(frame, 'origin') || (
  record(frame.origin) && own(frame.origin, 'kind') && frame.origin.kind === 'human'
  && Object.keys(frame.origin).length === 1
);
const INTERRUPTED = Symbol('interrupted');

// A fresh opaque ticket belongs to one app-local activation, not to the selected model.
// Bind the session announced by this injected iterator and the caller's user UUID.
// This mock cannot attest that a runtime created a globally fresh session.
async function readMockTextTurn({ openFixture, userId, text, expectedModel, ticket, isCurrent, signal, timeoutMs = 1000 }) {
  if (!isUuid(userId) || typeof expectedModel !== 'string' || !expectedModel.trim()
    || typeof text !== 'string' || !text.trim()
    || Buffer.byteLength(text) > MAX_TEXT_BYTES || !ticket
    || !(signal instanceof AbortSignal) || typeof isCurrent !== 'function'
    || !Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 2000) return { state: 'invalid' };
  const deadline = Date.now() + timeoutMs;
  const interruption = () => signal.aborted ? 'cancelled'
    : !isCurrent(ticket) ? 'stale' : Date.now() >= deadline ? 'timeout' : null;
  let wake;
  const interrupted = new Promise(resolve => { wake = () => resolve(INTERRUPTED); });
  let timer, iterator, finished = false;
  const seen = new Set([userId]);
  let phase = 'init', session, answer;
  // Match independently chosen mock IDs; this does not verify real runtime identity or alias resolution.
  const forModel = frame => record(frame) && own(frame, 'model') && frame.model === expectedModel;
  const forUser = frame => frame.user_message_uuid === userId
    && (!own(frame, 'user_message_uuids') || (Array.isArray(frame.user_message_uuids)
      && frame.user_message_uuids.length === 1 && frame.user_message_uuids[0] === userId));
  try {
    let stop = interruption();
    if (stop) return { state: stop };
    signal.addEventListener('abort', wake, { once: true });
    timer = setTimeout(wake, Math.max(0, deadline - Date.now()));
    // One literal user message only. Mock stays in memory; no options or handles are passed.
    iterator = openFixture({
      type: 'user', uuid: userId, parent_tool_use_id: null, client_composed: true,
      message: { role: 'user', content: text },
    })[Symbol.asyncIterator]();
    // Exactly three projected events followed by EOF; extra and partial streams fail closed.
    for (let count = 0; count <= 3; count++) {
      stop = interruption();
      if (stop) return { state: stop };
      const next = await Promise.race([iterator.next(), interrupted]);
      stop = interruption();
      if (stop || next === INTERRUPTED) return { state: stop || 'timeout' };
      if (!record(next) || typeof next.done !== 'boolean') return { state: 'invalid' };
      if (next.done) {
        finished = true;
        return phase === 'end' ? { state: 'complete', text: answer } : { state: 'invalid' };
      }
      const frame = next.value;
      // The later agent_id annotation is out-of-projection and never main-thread text here.
      if (!record(frame) || !isUuid(frame.uuid) || seen.has(frame.uuid) || !humanOrigin(frame)
        || own(frame, 'agent_id') || own(frame, 'resume_reason')) return { state: 'invalid' };
      seen.add(frame.uuid);
      if (phase === 'init') {
        if (frame.type !== 'system' || frame.subtype !== 'init' || !isUuid(frame.session_id) || !forModel(frame)
          || !Array.isArray(frame.tools) || frame.tools.length !== 0
          || !Array.isArray(frame.mcp_servers) || frame.mcp_servers.length !== 0) return { state: 'invalid' };
        session = frame.session_id;
        phase = 'assistant';
      } else if (phase === 'assistant') {
        if (frame.type !== 'assistant' || !forUser(frame) || frame.session_id !== session
          || frame.parent_tool_use_id !== null || own(frame, 'aborted') || own(frame, 'error') || !forModel(frame.message)
          || frame.message.role !== 'assistant') return { state: 'invalid' };
        const content = frame.message.content;
        if (!Array.isArray(content) || !content.length || content.length > 8) return { state: 'invalid' };
        let bytes = 0;
        for (const block of content) {
          if (!record(block) || block.type !== 'text' || typeof block.text !== 'string') return { state: 'invalid' };
          bytes += Buffer.byteLength(block.text);
          if (bytes > MAX_TEXT_BYTES) return { state: 'invalid' };
        }
        answer = content.map(block => block.text).join('');
        if (!answer.trim()) return { state: 'invalid' };
        phase = 'result';
      } else if (phase === 'result') {
        if (frame.type !== 'result' || frame.subtype !== 'success' || !forUser(frame)
          || frame.session_id !== session || frame.num_turns !== 1 || frame.is_error !== false
          || frame.stop_reason !== 'end_turn' || frame.terminal_reason !== 'completed'
          || own(frame, 'deferred_tool_use') || own(frame, 'local_command')
          || (own(frame, 'permission_denials')
            && (!Array.isArray(frame.permission_denials) || frame.permission_denials.length !== 0))
          || frame.result !== answer) return { state: 'invalid' };
        phase = 'end';
      } else {
        return { state: 'invalid' };
      }
    }
    return { state: 'invalid' };
  } catch {
    return { state: interruption() || 'invalid' };
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', wake);
    // Never block completion on disposal of an iterator whose next() did not settle.
    if (!finished && iterator) {
      try { Promise.resolve(iterator.return?.()).catch(() => {}); } catch { /* fake disposal failed */ }
    }
  }
}

module.exports = { readMockTextTurn };
