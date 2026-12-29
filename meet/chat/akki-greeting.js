// Akki's greeting: a short robot voice for the moment the chatbot opens.
// Browsers allow sound only after a tap, so call play() from the tap that opens the chat.
export const MAIN = 'momo';   // Akki's voice
export const SAVED = 'bibi';  // kept for later: chirps, no words

export function createGreeting({ base = 'voice' } = {}) {
  const files = {}; let ctx = null, stopNow = null, ticket = 0, on = true;
  try { on = localStorage.getItem('akki-voice') !== 'off'; } catch {}
  const load = (id = MAIN) => files[id] ??= fetch(`${base}/${id}.mp3`).then(r => {
    if (!r.ok) throw new Error('Voice file missing');
    return r.arrayBuffer();
  }).catch(e => { delete files[id]; throw e; });
  const stop = () => { ticket++; stopNow?.(); };
  // Voice on or off. The choice is remembered, and turning it off stops him straight away.
  const setOn = value => { on = value; if (!on) stop(); try { localStorage.setItem('akki-voice', on ? 'on' : 'off'); } catch {} };

  // onLevel gives 0..1 with the sound: feed it to Akki's `talk`. onProgress gives 0..1 through the clip.
  async function play({ voice: id = MAIN, onLevel = () => {}, onProgress = () => {} } = {}) {
    stop(); if (!on) return; const mine = ticket;
    ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    const awake = ctx.resume();
    const buffer = await ctx.decodeAudioData((await load(id)).slice(0));
    await awake; if (mine !== ticket) return;
    return new Promise(done => {
      const src = ctx.createBufferSource(), meter = ctx.createAnalyser(), data = new Float32Array(1024), t0 = ctx.currentTime;
      src.buffer = buffer; meter.fftSize = 1024; src.connect(meter).connect(ctx.destination);
      let live = true, level = 0;
      const end = () => { if (!live) return; live = false; stopNow = null; onLevel(0); done(); };
      stopNow = () => { try { src.stop(); } catch {} end(); };
      src.onended = () => { if (live) onProgress(1); end(); };
      const tick = () => {
        if (!live) return;
        meter.getFloatTimeDomainData(data);
        const loud = Math.min(1, Math.sqrt(data.reduce((s, x) => s + x * x, 0) / data.length) / 0.24);
        level += (loud - level) * (loud > level ? 0.55 : 0.22);
        onLevel(level); onProgress(Math.min(1, (ctx.currentTime - t0) / buffer.duration));
        requestAnimationFrame(tick);
      };
      src.start(); tick();
    });
  }
  return { play, stop, load, setOn, get on() { return on; } };
}
