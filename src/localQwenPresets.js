'use strict';

// Shared, static setup information. Loading this file never talks to a runtime.
((root) => {
  const local = (port, ...ids) => Object.freeze({
    baseUrl: 'http://127.0.0.1:' + port + '/v1',
    ids: Object.freeze(ids),
  });
  const presets = new Map([
    ['strata', local(8080, 'qwen4-35b-a3b', 'qwen4-35b-a3b-gsq-rco-iq3_xxs', 'qwen4-35b-a3b-ud-q4_k_xl')],
    ['ollama', local(11434, 'qwen4:35b-a3b')],
    ['llamacpp', local(9931, 'qwen4-35b-a3b')],
  ]);
  const descriptor = Object.freeze({ forRuntime: (runtime) => presets.get(runtime), requestTimeoutMs: 90000 });
  if (typeof module !== 'undefined' && module.exports) module.exports = descriptor;
  else root.CzekLocalQwenPresets = descriptor;
})(typeof window === 'object' ? window : globalThis);
