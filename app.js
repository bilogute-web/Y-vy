const STEPS = 16;
const tracks = [
  { id: "kick", name: "KICK", detail: "LOW END", mark: "K" },
  { id: "snare", name: "SNARE", detail: "BACKBEAT", mark: "S" },
  { id: "closedHat", name: "CLOSED HAT", detail: "TICK", mark: "CH" },
  { id: "openHat", name: "OPEN HAT", detail: "AIR", mark: "OH" },
];

const patterns = {
  starter: {
    kick: [0, 8],
    snare: [4, 12],
    closedHat: [0, 2, 4, 6, 8, 10, 12, 14],
    openHat: [7, 15],
  },
  four: {
    kick: [0, 4, 8, 12],
    snare: [4, 12],
    closedHat: [0, 2, 4, 6, 8, 10, 12, 14],
    openHat: [3, 7, 11, 15],
  },
  half: {
    kick: [0, 10],
    snare: [8],
    closedHat: [0, 2, 4, 6, 8, 10, 12, 14],
    openHat: [6, 14],
  },
  break: {
    kick: [0, 3, 8, 11, 14],
    snare: [4, 7, 12],
    closedHat: [0, 1, 3, 4, 6, 8, 9, 11, 12, 14],
    openHat: [7, 15],
  },
};

const pattern = Object.fromEntries(tracks.map(({ id }) => [id, Array(STEPS).fill(false)]));
const sequencer = document.querySelector("#sequencer");
const playButton = document.querySelector("#play-button");
const playbackStatus = document.querySelector("#playback-status");
const tempoRange = document.querySelector("#tempo-range");
const tempoOutput = document.querySelector("#tempo-output");
const patternSelect = document.querySelector("#pattern-select");
const stepButtons = new Map();
let audioContext;
let schedulerId;
let currentStep = 0;
let nextStepTime = 0;
let isPlaying = false;
let toastId;
const scheduledUiUpdates = new Set();

function renderSequencer() {
  const ruler = document.querySelector("#step-numbers");
  for (let step = 0; step < STEPS; step += 1) {
    const number = document.createElement("span");
    number.textContent = String(step + 1).padStart(2, "0");
    ruler.append(number);
  }

  for (const track of tracks) {
    const row = document.createElement("div");
    row.className = "track-row";
    row.dataset.track = track.id;

    const info = document.createElement("div");
    info.className = "track-info";
    info.innerHTML = `<span class="instrument-mark" aria-hidden="true">${track.mark}</span><span class="track-name">${track.name}<small>${track.detail}</small></span>`;

    const grid = document.createElement("div");
    grid.className = "step-grid";
    for (let step = 0; step < STEPS; step += 1) {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "step";
      button.dataset.step = String(step);
      button.setAttribute("aria-label", `${track.name}, step ${step + 1}`);
      button.setAttribute("aria-pressed", "false");
      button.addEventListener("click", () => {
        pattern[track.id][step] = !pattern[track.id][step];
        updateStep(track.id, step);
        patternSelect.value = "";
      });
      grid.append(button);
      stepButtons.set(`${track.id}-${step}`, button);
    }

    row.append(info, grid);
    sequencer.append(row);
  }
}

function updateStep(trackId, step) {
  const button = stepButtons.get(`${trackId}-${step}`);
  const active = pattern[trackId][step];
  button.classList.toggle("is-active", active);
  button.setAttribute("aria-pressed", String(active));
}

function loadPattern(name) {
  for (const track of tracks) {
    const hits = patterns[name]?.[track.id] ?? [];
    pattern[track.id] = Array.from({ length: STEPS }, (_, step) => hits.includes(step));
    for (let step = 0; step < STEPS; step += 1) updateStep(track.id, step);
  }
  patternSelect.value = name;
}

function setTempo(value) {
  tempoOutput.innerHTML = `${value} <span>BPM</span>`;
}

function ensureAudio() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) throw new Error("Audio isn't supported by this browser.");
    audioContext = new AudioContextClass();
  }
  if (audioContext.state === "suspended") return audioContext.resume();
  return Promise.resolve();
}

function playKick(time) {
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(150, time);
  oscillator.frequency.exponentialRampToValueAtTime(42, time + 0.13);
  gain.gain.setValueAtTime(0.9, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.34);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(time);
  oscillator.stop(time + 0.35);
}

function playNoise(time, duration, level, frequency, type = "highpass") {
  const frameCount = Math.ceil(audioContext.sampleRate * duration);
  const buffer = audioContext.createBuffer(1, frameCount, audioContext.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frameCount; i += 1) data[i] = Math.random() * 2 - 1;
  const source = audioContext.createBufferSource();
  const filter = audioContext.createBiquadFilter();
  const gain = audioContext.createGain();
  source.buffer = buffer;
  filter.type = type;
  filter.frequency.setValueAtTime(frequency, time);
  gain.gain.setValueAtTime(level, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + duration);
  source.connect(filter).connect(gain).connect(audioContext.destination);
  source.start(time);
}

function playSnare(time) {
  playNoise(time, 0.19, 0.34, 1200);
  const oscillator = audioContext.createOscillator();
  const gain = audioContext.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(190, time);
  gain.gain.setValueAtTime(0.25, time);
  gain.gain.exponentialRampToValueAtTime(0.001, time + 0.12);
  oscillator.connect(gain).connect(audioContext.destination);
  oscillator.start(time);
  oscillator.stop(time + 0.13);
}

function playHat(time, open = false) {
  playNoise(time, open ? 0.28 : 0.055, open ? 0.18 : 0.12, 7000);
}

function scheduleStep(step, time) {
  for (const track of tracks) {
    if (!pattern[track.id][step]) continue;
    if (track.id === "kick") playKick(time);
    if (track.id === "snare") playSnare(time);
    if (track.id === "closedHat") playHat(time);
    if (track.id === "openHat") playHat(time, true);
  }
  const timeoutId = window.setTimeout(() => {
    scheduledUiUpdates.delete(timeoutId);
    if (!isPlaying) return;
    document.querySelectorAll(".step.is-current").forEach((button) => button.classList.remove("is-current"));
    for (const track of tracks) stepButtons.get(`${track.id}-${step}`).classList.add("is-current");
  }, Math.max(0, (time - audioContext.currentTime) * 1000));
  scheduledUiUpdates.add(timeoutId);
}

function scheduler() {
  while (nextStepTime < audioContext.currentTime + 0.1) {
    scheduleStep(currentStep, nextStepTime);
    nextStepTime += (60 / Number(tempoRange.value)) / 4;
    currentStep = (currentStep + 1) % STEPS;
  }
}

async function startPlayback() {
  try {
    await ensureAudio();
    isPlaying = true;
    currentStep = 0;
    nextStepTime = audioContext.currentTime + 0.05;
    playButton.classList.add("is-playing");
    playButton.setAttribute("aria-label", "Pause");
    playButton.querySelector(".button-label").textContent = "PAUSE";
    playbackStatus.textContent = "MAKING SOME NOISE";
    document.querySelector(".live-badge").classList.add("is-playing");
    scheduler();
    schedulerId = window.setInterval(scheduler, 25);
  } catch (error) {
    showToast(error.message);
  }
}

function stopPlayback() {
  isPlaying = false;
  window.clearInterval(schedulerId);
  scheduledUiUpdates.forEach((timeoutId) => window.clearTimeout(timeoutId));
  scheduledUiUpdates.clear();
  playButton.classList.remove("is-playing");
  playButton.setAttribute("aria-label", "Play");
  playButton.querySelector(".button-label").textContent = "PLAY";
  playbackStatus.textContent = "READY WHEN YOU ARE";
  document.querySelector(".live-badge").classList.remove("is-playing");
  document.querySelectorAll(".step.is-current").forEach((button) => button.classList.remove("is-current"));
}

function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("is-visible");
  window.clearTimeout(toastId);
  toastId = window.setTimeout(() => toast.classList.remove("is-visible"), 2400);
}

function randomizePattern() {
  const probabilities = { kick: 0.28, snare: 0.19, closedHat: 0.56, openHat: 0.12 };
  for (const track of tracks) {
    pattern[track.id] = Array.from({ length: STEPS }, (_, step) => {
      if (track.id === "kick" && step === 0) return true;
      if (track.id === "snare" && step === 4) return true;
      if (track.id === "snare" && step === 12) return true;
      return Math.random() < probabilities[track.id];
    });
    for (let step = 0; step < STEPS; step += 1) updateStep(track.id, step);
  }
  patternSelect.value = "";
  showToast("Fresh beat, coming right up.");
}

renderSequencer();
loadPattern("starter");
setTempo(tempoRange.value);

playButton.addEventListener("click", () => {
  if (isPlaying) stopPlayback();
  else startPlayback();
});

document.querySelector("#clear-button").addEventListener("click", () => {
  for (const track of tracks) {
    pattern[track.id].fill(false);
    for (let step = 0; step < STEPS; step += 1) updateStep(track.id, step);
  }
  patternSelect.value = "";
  showToast("Pattern cleared.");
});

document.querySelector("#random-button").addEventListener("click", randomizePattern);
patternSelect.addEventListener("change", (event) => {
  if (event.target.value) loadPattern(event.target.value);
});
tempoRange.addEventListener("input", (event) => setTempo(event.target.value));
document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.repeat || ["INPUT", "SELECT", "BUTTON"].includes(document.activeElement.tagName)) return;
  event.preventDefault();
  if (isPlaying) stopPlayback();
  else startPlayback();
});
