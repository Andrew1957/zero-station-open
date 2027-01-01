/* The two recordings are embedded in the pack. Only one weather bed is played at a time. */
window.createSoundscape = function (ctx, master, locations) {
  const cache = new Map();
  let requested = null,
    source = null,
    generation = 0,
    error = '',
    rotor = null;
  async function load(name) {
    const response = await fetch(locations[name]);
    if (!response.ok) throw Error('Audio resource not available');
    const buffer = await ctx.decodeAudioData(await response.arrayBuffer());
    // Join the loop inside the recording, away from encoder padding on either side.
    const margin = Math.ceil(buffer.sampleRate * 0.09),
      join = Math.ceil(buffer.sampleRate * 0.32);
    const end = buffer.length - margin;
    for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
      const samples = buffer.getChannelData(ch);
      for (let k = 0; k < join; k++) {
        const w = ((k / join) * Math.PI) / 2;
        samples[end - join + k] = samples[end - join + k] * Math.cos(w) + samples[margin + k] * Math.sin(w);
      }
    }
    return { buffer, start: (margin + join) / buffer.sampleRate, end: end / buffer.sampleRate };
  }
  async function set(name) {
    if (requested === name) return;
    requested = name;
    const id = ++generation;
    if (source) {
      source.player.stop();
      source.player.disconnect();
      source.gain.disconnect();
      source = null;
    }
    if (!name) {
      silenceRotor();
      return;
    }
    try {
      if (!cache.has(name)) cache.set(name, load(name));
      const data = await cache.get(name);
      if (id !== generation) return;
      const player = ctx.createBufferSource(),
        gain = ctx.createGain();
      player.buffer = data.buffer;
      player.loop = true;
      player.loopStart = data.start;
      player.loopEnd = data.end;
      gain.gain.value = 0.001;
      gain.gain.setTargetAtTime(name === 'squall' ? 0.35 : 0.52, ctx.currentTime, 0.31);
      player.connect(gain);
      gain.connect(master);
      player.start(0, data.start);
      source = { player, gain };
      error = '';
    } catch (e) {
      cache.delete(name);
      if (id === generation) {
        error = String(e.message || e);
        requested = null;
      }
    }
  }
  // A filtered mechanical thump. The stereo location follows the airframe in the view.
  function silenceRotor() {
    if (!rotor) return;
    rotor.air.stop();
    rotor.air.disconnect();
    rotor.low.disconnect();
    rotor.volume.disconnect();
    rotor.pan?.disconnect();
    rotor = null;
  }
  function aircraft(position, listener, yaw, disabled) {
    if (!position || !requested) {
      silenceRotor();
      return;
    }
    if (!rotor) {
      const air = ctx.createBufferSource(),
        low = ctx.createBiquadFilter(),
        volume = ctx.createGain();
      const pan = ctx.createStereoPanner?.();
      air.loop = true;
      const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate / 12) * 12, ctx.sampleRate);
      const noise = buffer.getChannelData(0);
      let seed = 78541;
      for (let i = 0; i < noise.length; i++) {
        const t = i / noise.length;
        seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
        noise[i] =
          (seed / 2147483648 - 1) * (0.14 + 0.85 * Math.pow(Math.cos(t * 12 * Math.PI), 6)) +
          0.19 * Math.sin(2 * Math.PI * t * 72);
      }
      air.buffer = buffer;
      low.type = 'lowpass';
      low.frequency.value = 570;
      low.Q.value = 0.46;
      volume.gain.value = 0;
      air.connect(low);
      low.connect(volume);
      if (pan) {
        volume.connect(pan);
        pan.connect(master);
      } else volume.connect(master);
      air.start();
      rotor = { air, low, volume, pan };
    }
    const dx = position.x - listener.x,
      dz = position.z - listener.z;
    const dist = position.distanceTo(listener),
      now = ctx.currentTime;
    const pan = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / Math.max(1, dist);
    rotor.pan?.pan.setTargetAtTime(Math.max(-1, Math.min(1, pan)), now, 0.09);
    rotor.air.playbackRate.setTargetAtTime(disabled ? 0.47 : 1, now, 0.23);
    rotor.volume.gain.setTargetAtTime((disabled ? 0.028 : 0.23) / (1 + dist * 0.068), now, 0.13);
  }
  return { set, aircraft, status: () => ({ bed: source ? requested : null, rotor: !!rotor, error }) };
};
