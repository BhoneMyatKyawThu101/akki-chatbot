// Akki's Burmese voice. Two sources, best first:
//   1. your server (/api/speak, see server.mjs): ElevenLabs Burmese
//   2. a Burmese voice built into the browser (Microsoft Edge has them)
// While he speaks, onLevel gives 0..1 (use it for the Rive `talk` property) and onProgress gives 0..1.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createAkkiVoice({ base = 'api', pitch = 1.2, rate = 1 } = {}) {
  let ctx = null, stopNow = null, source = null, voices = [], chosen = null;

  const audio = () => (ctx ??= new (window.AudioContext || window.webkitAudioContext)());
  const unlock = () => { if (source === 'server') audio().resume().catch(() => {}); };
  for (const e of ['pointerdown', 'keydown']) addEventListener(e, unlock, { passive: true });

  const browserVoices = () =>
    (window.speechSynthesis?.getVoices() ?? []).filter(v => /^my([-_]|$)/i.test(v.lang));

  async function find() {
    try {
      const r = await fetch(`${base}/voices`);
      if (r.ok && /json/.test(r.headers.get('content-type') || '')) {
        const d = await r.json();
        if (d.voices?.length) { source = 'server'; voices = d.voices; }
        else if (d.error) throw Object.assign(new Error(d.error), { server: true });
      }
    } catch (e) { if (e.server) lastError = e.message; }
    if (!source) {
      if (window.speechSynthesis && !browserVoices().length)
        await new Promise(done => { speechSynthesis.addEventListener('voiceschanged', done, { once: true }); setTimeout(done, 1500); });
      const list = browserVoices();
      if (list.length) { source = 'browser'; voices = list.map(v => ({ id: v.voiceURI, name: v.name.replace(/^Microsoft | Online.*$/g, '') })); }
    }
    chosen = voices[0]?.id ?? null;
    return { source, voices, error: source ? null : lastError };
  }
  let lastError = null;
  const ready = find();

  // Fetches the sound first, so Akki can keep "thinking" until it is ready to play.
  async function prepare(text) {
    await ready;
    if (!source || !text.trim()) return null;
    if (source === 'browser') return { play: cb => playBrowser(text, cb) };
    const r = await fetch(`${base}/speak`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, voice: chosen }),
    });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `Voice failed (${r.status})`);
    const buffer = await audio().decodeAudioData(await r.arrayBuffer());
    return { play: cb => playBuffer(buffer, cb) };
  }

  async function playBuffer(buffer, { onLevel = () => {}, onProgress = () => {} } = {}) {
    stop();
    const c = audio(); await c.resume();
    return new Promise(done => {
      const src = c.createBufferSource(), an = c.createAnalyser(), data = new Float32Array(1024);
      src.buffer = buffer; an.fftSize = 1024; src.connect(an).connect(c.destination);
      let on = true, level = 0, peak = 0.05; const t0 = c.currentTime;
      const end = () => { if (!on) return; on = false; stopNow = null; onLevel(0); done(); };
      stopNow = () => { try { src.stop(); } catch {} end(); };
      src.onended = () => { onProgress(1); end(); };
      const tick = () => {
        if (!on) return;
        an.getFloatTimeDomainData(data);
        const rms = Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length);
        peak = Math.max(rms, peak * 0.997, 0.02);                 // adapts to quiet and loud voices
        const target = clamp(rms / peak, 0, 1) ** 0.8;
        level += (target - level) * (target > level ? 0.55 : 0.22); // opens fast, closes softly
        onLevel(level); onProgress(clamp((c.currentTime - t0) / buffer.duration, 0, 1));
        requestAnimationFrame(tick);
      };
      src.start(); tick();
    });
  }

  function playBrowser(text, { onLevel = () => {}, onProgress = () => {} } = {}) {
    stop();
    return new Promise(done => {
      const u = new SpeechSynthesisUtterance(text);
      u.voice = browserVoices().find(v => v.voiceURI === chosen) ?? browserVoices()[0];
      u.lang = 'my-MM'; u.pitch = pitch; u.rate = rate;
      let on = true, t0 = 0, mark = 0, at = 0; const guess = 0.6 + text.length * 0.075;
      const end = () => { if (!on) return; on = false; clearTimeout(late); stopNow = null; onLevel(0); done(); };
      const late = setTimeout(() => { if (!t0) { speechSynthesis.cancel(); end(); } }, 6000);
      stopNow = () => { end(); speechSynthesis.cancel(); };
      u.onstart = () => { t0 = mark = performance.now() / 1000; tick(); };
      u.onboundary = e => { mark = performance.now() / 1000; at = e.charIndex / text.length; };
      u.onend = () => { onProgress(1); end(); };
      u.onerror = end;
      // Browsers do not share the sound itself, so the pulse here is an estimate.
      const tick = () => {
        if (!on) return;
        const t = performance.now() / 1000;
        onLevel(clamp(0.45 + 0.55 * Math.sin((t - mark) * 13) * Math.sin(t * 3.1 + 1), 0, 1));
        onProgress(clamp(Math.max(at, (t - t0) / guess), 0, 0.98));
        requestAnimationFrame(tick);
      };
      speechSynthesis.speak(u);
    });
  }

  function stop() { stopNow?.(); }
  return { ready, prepare, stop, choose: id => { chosen = id; }, get source() { return source; } };
}
