'use strict';

const $ = id => document.getElementById(id);
const wordsPerRound = 6;
const storageKey = 'adivinalo.partida.v1';
const icons = ['✦', '◆'];
const start = $('start');
const words = $('words');
const clock = $('clock');
const progress = $('progress');
const wordTiles = [];
let catalog = {};
let ready = false;
let storageAvailable = true;
let audio;
let installPrompt;
let lastSecond = null;
let loaded = readState();

function freshState(previous) {
  return {
    version: 1,
    names: previous?.names ?? ['Equipo 1', 'Equipo 2'],
    duration: previous?.duration ?? 40,
    sound: previous?.sound ?? true,
    scores: [0, 0],
    completed: 0,
    used: [],
    round: null
  };
}

function readState() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved?.version === 1) return saved;
  } catch {
    storageAvailable = false;
  }
  return freshState();
}

function save() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(loaded));
    storageAvailable = true;
  } catch {
    storageAvailable = false;
  }
}

function randomItem(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function availableByCategory() {
  const used = new Set(loaded.used);
  return Object.entries(catalog).map(([category, entries]) => ({
    category,
    entries: entries.filter(([label]) => !used.has(label))
  })).filter(group => group.entries.length);
}

function draw() {
  const groups = availableByCategory();
  const picked = [];
  let categories = [...groups];
  while (picked.length < wordsPerRound) {
    if (!categories.length) categories = groups.filter(group => group.entries.length);
    if (!categories.length) return [];
    const group = randomItem(categories);
    categories = categories.filter(other => other !== group);
    const familiar = group.entries.filter(([, classic]) => classic);
    const [label] = randomItem(familiar.length && Math.random() < 0.75 ? familiar : group.entries);
    group.entries = group.entries.filter(entry => entry[0] !== label);
    picked.push({ label, category: group.category, guessed: false });
  }
  return picked;
}

function element(tag, className, value) {
  const node = document.createElement(tag);
  node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function renderTeams() {
  const active = loaded.completed % 2;
  const running = loaded.round && !loaded.round.ended;
  $('teams').replaceChildren(...loaded.names.map((name, index) => {
    const team = element('div', index === active ? 'team active' : 'team');
    const icon = element('span', 'team-icon', icons[index]);
    icon.setAttribute('aria-hidden', 'true');
    const details = element('div', 'team-copy');
    details.append(element('span', 'team-name', name),
      element('span', 'team-status', index === active ? 'En turno' : 'En espera'));
    const extra = running && index === active ? loaded.round.cards.filter(card => card.guessed).length : 0;
    const points = element('span', 'points', loaded.scores[index] + extra);
    points.setAttribute('aria-label', points.textContent + ' puntos');
    team.append(icon, details, points);
    return team;
  }));
}

for (let index = 0; index < wordsPerRound; index++) {
  const button = element('button', 'word');
  button.type = 'button';
  const mark = element('span', 'word-mark');
  mark.setAttribute('aria-hidden', 'true');
  const copy = element('span', 'word-copy');
  const label = element('span', 'word-name');
  const category = element('span', 'word-category');
  copy.append(label, category);
  button.append(mark, copy);
  button.addEventListener('click', () => toggleWord(index));
  wordTiles.push({ button, mark, label, category });
  words.append(button);
}

function updateWords() {
  const round = loaded.round;
  wordTiles.forEach(({ button, mark, label, category }, index) => {
    const card = round?.cards[index];
    button.hidden = !!round && !card;
    button.disabled = !card || round.ended;
    button.className = 'word';
    if (card?.guessed) button.classList.add('guessed');
    else if (!card) button.classList.add('pending');
    else if (round.ended) button.classList.add('missed');
    mark.textContent = card?.guessed ? '✓' : card ? '·' : '?';
    label.textContent = card?.label ?? 'Palabra ' + (index + 1);
    category.textContent = card ? card.category : 'Oculta';
    if (card) button.setAttribute('aria-pressed', String(card.guessed));
    else button.removeAttribute('aria-pressed');
  });
}

function updateClock(seconds, fraction) {
  const urgent = seconds <= 5 && !!loaded.round;
  clock.textContent = seconds + ' s';
  clock.classList.toggle('urgent', urgent);
  progress.classList.toggle('urgent', urgent);
  progress.style.transform = 'scaleX(' + fraction + ')';
}

function render() {
  const round = loaded.round;
  const running = round && !round.ended;
  const next = loaded.completed % 2;
  const exhausted = ready && Object.values(catalog).reduce((sum, entries) => sum + entries.length, 0) - loaded.used.length < wordsPerRound;
  $('round-number').textContent = 'TURNO ' + (round?.number ?? 1);
  $('round-title').textContent = round?.ended ? '¡Tiempo!' : loaded.names[next];
  let hint = 'Las palabras se revelan al empezar.';
  let action = 'Empezar turno';
  if (!ready) hint = 'Cargando las palabras…';
  if (running) {
    hint = 'Toca cada palabra acertada. Vuelve a tocarla para corregir.';
    action = 'Turno en curso';
  } else if (round?.ended) {
    const score = round.cards.filter(card => card.guessed).length;
    hint = `${score} de ${round.cards.length} acertadas · Sigue ${loaded.names[next]}`;
    action = 'Siguiente turno';
  }
  if (exhausted && !running) hint = 'Quedan menos de seis palabras nuevas. Reinicia para volver a jugar.';
  if (!storageAvailable) hint += ' El navegador no ha guardado la partida.';
  $('hint').textContent = hint;
  start.textContent = action;
  start.disabled = !ready || !!running || exhausted;
  renderTeams();
  updateWords();
  if (running) tick(false);
  else updateClock(round ? 0 : loaded.duration, round ? 0 : 1);
}

function enableAudio() {
  if (!loaded.sound) return;
  try {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audio ||= new Context();
    audio.resume().catch(() => {});
  } catch {
    // The timer remains usable when audio is unavailable.
  }
}

function tone(final) {
  if (!loaded.sound || audio?.state !== 'running' || document.hidden) return;
  const frequencies = final ? [660, 440] : [880];
  frequencies.forEach((frequency, index) => {
    const oscillator = audio.createOscillator();
    const gain = audio.createGain();
    const time = audio.currentTime + index * 0.16;
    oscillator.type = 'sine';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.001, time);
    gain.gain.exponentialRampToValueAtTime(0.22, time + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, time + 0.14);
    oscillator.connect(gain).connect(audio.destination);
    oscillator.start(time);
    oscillator.stop(time + 0.15);
  });
}

function finishRound(notify) {
  const round = loaded.round;
  if (!round || round.ended) return;
  loaded.scores[loaded.completed % 2] += round.cards.filter(card => card.guessed).length;
  loaded.completed += 1;
  round.ended = true;
  save();
  if (notify) tone(true);
  render();
}

function tick(notify = true) {
  const round = loaded.round;
  if (!round || round.ended) return;
  const milliseconds = Math.max(0, round.endsAt - Date.now());
  const seconds = Math.ceil(milliseconds / 1000);
  if (!seconds) {
    finishRound(notify);
    return;
  }
  if (seconds !== lastSecond) {
    updateClock(seconds, Math.min(1, seconds / round.duration));
    if (notify && seconds <= 5) tone(false);
    lastSecond = seconds;
  }
}

function toggleWord(index) {
  const round = loaded.round;
  if (!round || round.ended) return;
  if (Date.now() >= round.endsAt) {
    finishRound(true);
    return;
  }
  enableAudio();
  round.cards[index].guessed = !round.cards[index].guessed;
  save();
  updateWords();
  renderTeams();
}

start.addEventListener('click', () => {
  if (!ready || (loaded.round && !loaded.round.ended)) return;
  const cards = draw();
  if (!cards.length) return;
  enableAudio();
  loaded.used.push(...cards.map(card => card.label));
  loaded.round = {
    number: loaded.completed + 1,
    cards,
    duration: loaded.duration,
    endsAt: Date.now() + loaded.duration * 1000,
    ended: false
  };
  lastSecond = null;
  save();
  render();
});

$('settings').addEventListener('click', () => {
  $('duration').value = loaded.duration;
  $('duration-value').value = loaded.duration + ' s';
  $('sound').checked = loaded.sound;
  $('settings-dialog').showModal();
});
$('duration').addEventListener('input', () => {
  $('duration-value').value = $('duration').value + ' s';
});
$('settings-form').addEventListener('submit', event => {
  event.preventDefault();
  loaded.duration = Number($('duration').value);
  loaded.sound = $('sound').checked;
  enableAudio();
  save();
  $('settings-dialog').close();
  render();
});

$('edit').addEventListener('click', () => {
  loaded.names.forEach((name, index) => { $('team-' + index).value = name; });
  $('teams-dialog').showModal();
});
$('teams-form').addEventListener('submit', event => {
  event.preventDefault();
  loaded.names = loaded.names.map((_, index) => $('team-' + index).value.trim() || 'Equipo ' + (index + 1));
  save();
  $('teams-dialog').close();
  render();
});

$('reset').addEventListener('click', () => $('reset-dialog').showModal());
$('confirm-reset').addEventListener('click', () => {
  loaded = freshState(loaded);
  lastSecond = null;
  save();
  $('reset-dialog').close();
  render();
});
document.querySelectorAll('[data-close]').forEach(button => {
  button.addEventListener('click', () => button.closest('dialog').close());
});

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  installPrompt = event;
});
window.addEventListener('appinstalled', () => { $('install').hidden = true; });
if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) $('install').hidden = true;
$('install').addEventListener('click', async () => {
  if (installPrompt) {
    const prompt = installPrompt;
    installPrompt = null;
    await prompt.prompt();
  } else {
    $('install-dialog').showModal();
  }
});

window.addEventListener('storage', event => {
  if (event.key !== storageKey) return;
  loaded = readState();
  lastSecond = null;
  render();
});
document.addEventListener('visibilitychange', () => tick(false));
document.addEventListener('pointerdown', () => {
  if (loaded.round && !loaded.round.ended && audio?.state !== 'running') enableAudio();
}, { passive: true });
setInterval(tick, 100);
render();

fetch('./palabras.json').then(response => {
  if (!response.ok) throw new Error('Catálogo no disponible');
  return response.json();
}).then(data => {
  catalog = data;
  ready = true;
  render();
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(error => console.warn('Modo sin conexión:', error));
  }
}).catch(error => {
  $('hint').textContent = 'No se pudieron cargar las palabras. Recarga la página para volver a intentarlo.';
  console.error(error);
});
