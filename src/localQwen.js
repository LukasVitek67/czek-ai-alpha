'use strict';
const http = require('node:http');

const { forRuntime, requestTimeoutMs } = require('./localQwenPresets');
const MAX_CATALOG_BYTES = 512 * 1024;
const MAX_CONTEXT_BYTES = 16 * 1024;
const MAX_CONTEXT_PAIRS = 3;
const MAX_RESPONSE_BYTES = 256 * 1024;
const DEFAULT_OUTPUT_TOKENS = 1024;
const LONG_OUTPUT_TOKENS = 4096;

const endpoint = (preset, suffix) => new URL(preset.baseUrl + '/' + suffix);

function readJson(url, open, signal, cap, body) {
  return new Promise((resolve, reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    // Numeric loopback, direct connection; node:http does not follow redirects.
    const options = { agent: false, signal, headers: { Accept: 'application/json' } };
    if (body !== undefined) {
      options.method = 'POST';
      options.headers['Content-Type'] = 'application/json';
      options.headers['Content-Length'] = Buffer.byteLength(body);
    }
    const request = open(url, options, (response) => {
      response.on('error', reject);
      response.on('aborted', () => reject(new Error('Incomplete local response')));
      if (response.statusCode !== 200) {
        resolve(null);
        response.destroy();
        return;
      }
      const chunks = [];
      let bytes = 0;
      response.on('data', (chunk) => {
        bytes += chunk.length;
        if (bytes > cap) {
          resolve(null);
          response.destroy();
        } else {
          chunks.push(chunk);
        }
      });
      response.on('end', () => {
        try {
          // Reject invalid bytes without stripping a BOM that JSON.parse would reject.
          const text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(Buffer.concat(chunks));
          resolve(JSON.parse(text));
        }
        catch { resolve(null); }
      });
    });
    request.on('error', reject);
    if (body !== undefined) request.end(body);
  });
}

function catalogEntry(catalog, expected) {
  if (!Array.isArray(catalog?.data)) return { state: 'invalid-catalog', expected };
  let matched = false;
  for (const id of expected) {
    const rows = catalog.data.filter((m) => m?.id === id);
    if (!rows.length) continue;
    matched = true;
    if (rows.length !== 1) continue;
    const raw = rows[0].status;
    const state = typeof raw === 'string' ? raw : raw?.value;
    const status = typeof state === 'string' ? state.toLowerCase() : null;
    // A missing status is only a catalog match, never a successful inference.
    if (raw == null || status === 'loaded' || status === 'ready') {
      return { state: 'catalog-match', model: id };
    }
  }
  return { state: matched ? 'not-ready' : 'missing', expected };
}

async function checkLocalQwen(runtime, { get = http.get, timeoutMs = 2000 } = {}) {
  const preset = forRuntime(runtime);
  if (!preset) return { state: 'invalid' };
  const expected = [...preset.ids];
  let deadline;
  try {
    deadline = AbortSignal.timeout(timeoutMs);
    const catalog = await readJson(endpoint(preset, 'models'), get, deadline, MAX_CATALOG_BYTES);
    return deadline.aborted ? { state: 'timeout', expected } : catalogEntry(catalog, expected);
  } catch { return { state: deadline?.aborted ? 'timeout' : 'unreachable', expected }; }
}

function boundedText(value, max) {
  return typeof value === 'string' && value.length <= max && Buffer.byteLength(value) <= max && !!value.trim();
}

function localMessages(prompt, history) {
  if (!boundedText(prompt, MAX_CONTEXT_BYTES) || !Array.isArray(history) || history.length > MAX_CONTEXT_PAIRS) return null;
  // Validate even a pair that won't fit. Never take roles, tool payloads or message metadata from the renderer.
  for (const pair of history) {
    if (!pair || typeof pair !== 'object' || Array.isArray(pair) ||
        Object.keys(pair).length !== 2 || !Object.hasOwn(pair, 'user') || !Object.hasOwn(pair, 'assistant') ||
        !boundedText(pair.user, MAX_CONTEXT_BYTES) || !boundedText(pair.assistant, MAX_RESPONSE_BYTES)) return null;
  }
  let bytes = Buffer.byteLength(prompt);
  let first = history.length;
  while (first > 0) {
    const pair = history[first - 1];
    const cost = Buffer.byteLength(pair.user) + Buffer.byteLength(pair.assistant);
    if (bytes + cost > MAX_CONTEXT_BYTES) break;
    bytes += cost;
    first--;
  }
  const messages = [];
  for (const { user, assistant } of history.slice(first)) {
    messages.push({ role: 'user', content: user }, { role: 'assistant', content: assistant });
  }
  messages.push({ role: 'user', content: prompt });
  return { messages, contextTrimmed: first > 0 };
}

async function askLocalQwen(runtime, model, prompt, {
  get = http.get, request = http.request, signal, timeoutMs = requestTimeoutMs, history = [], longReply = false,
} = {}) {
  if (typeof longReply !== 'boolean') return { state: 'invalid' };
  const preset = forRuntime(runtime);
  const context = preset?.ids.includes(model) && localMessages(prompt, history);
  if (!context) return { state: 'invalid' };
  if (signal?.aborted) return { state: 'cancelled' };
  const deadline = AbortSignal.timeout(timeoutMs);
  const overall = signal ? AbortSignal.any([deadline, signal]) : deadline;
  const catalogSignal = AbortSignal.any([overall, AbortSignal.timeout(2000)]);
  let stage = 'catalog';
  // If preflight cannot verify the selected model, don't let an old conversation
  // be sent later to a process that has taken over the same port and model ID.
  const interrupted = (state) => stage === 'catalog' && state !== 'cancelled'
    ? { state, catalogLost: true } : { state };
  const aborted = () => interrupted(signal?.aborted ? 'cancelled' : 'timeout');
  try {
    const catalog = await readJson(endpoint(preset, 'models'), get, catalogSignal, MAX_CATALOG_BYTES);
    if (catalogSignal.aborted) return aborted();
    const available = catalogEntry(catalog, [model]);
    if (available.state !== 'catalog-match') return { ...available, catalogLost: true };
    stage = 'answer';
    const max_tokens = longReply ? LONG_OUTPUT_TOKENS : DEFAULT_OUTPUT_TOKENS;
    const body = JSON.stringify({ model, messages: context.messages, stream: false, max_tokens });
    const reply = await readJson(endpoint(preset, 'chat/completions'), request, overall, MAX_RESPONSE_BYTES, body);
    if (overall.aborted) return aborted();
    const choice = Array.isArray(reply?.choices) && reply.choices.length === 1 ? reply.choices[0] : null;
    const msg = choice?.message;
    const reportedModel = reply?.model;
    if (!choice || reply.error || typeof reportedModel !== 'string' || !reportedModel.trim() ||
        msg?.role !== 'assistant' || msg.function_call != null ||
        (msg.tool_calls != null && (!Array.isArray(msg.tool_calls) || msg.tool_calls.length)) ||
        !['stop', 'length'].includes(choice.finish_reason)) return { state: 'invalid-answer' };
    const text = msg.content;
    const matchesModel = reportedModel === model;
    if (typeof text !== 'string' || !text.trim()) {
      // Only the checked model's valid terminal length response can explain the lack of visible text.
      const hasContentField = text === null || typeof text === 'string';
      if (matchesModel && choice.finish_reason === 'length' && hasContentField) return { state: 'output-limit' };
      // Strata may finish a reasoning turn without ever returning visible text. Return only the status.
      if (runtime === 'strata' && matchesModel && choice.finish_reason === 'stop' && hasContentField &&
          reply.error == null && choice.error == null && msg.error == null &&
          typeof msg.reasoning_content === 'string' && msg.reasoning_content.trim()) return { state: 'no-visible-text' };
      return { state: 'invalid-answer' };
    }
    if (!matchesModel) return { state: 'model-mismatch', catalogLost: true };
    return { state: choice.finish_reason === 'length' ? 'length' : 'answer', text,
      ...(context.contextTrimmed ? { contextTrimmed: true } : {}) };
  } catch {
    if (overall.aborted || (stage === 'catalog' && catalogSignal.aborted)) return aborted();
    // A hard transport failure also invalidates the session after a valid preflight.
    return { state: 'unreachable', catalogLost: true };
  }
}

module.exports = { checkLocalQwen, askLocalQwen };
