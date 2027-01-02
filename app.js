import { WORDS } from './words.js';

const ROUND_TIME = 60;
const WIN_SCORE = 25;
const STATE_STORAGE_KEY = 'stone_age_lyrics_state_v1';
const DECK_STORAGE_KEY = 'stone_age_lyrics_deck_v1';

let scores =[0,0];
let activeTeam = 0; // 0 = Клыки (Синие), 1 = Искры (Красные)

// Загружаем сохранённый счёт и активную команду при запуске
try {
  const savedState = localStorage.getItem(STATE_STORAGE_KEY);
  if (savedState) {
    const parsedState = JSON.parse(savedState);
    if (Array.isArray(parsedState.scores) && parsedState.scores.length === 2) {
      scores = parsedState.scores;
    }
    if (parsedState.activeTeam === 0 || parsedState.activeTeam === 1) {
      activeTeam = parsedState.activeTeam;
    }
  }
} catch (e) {}

let timeLeft = ROUND_TIME;
let timerInterval = null;
let isPaused = false;
let deck = [];
let audioCtx = null;
let tickBuffer = null;
let simpleGuessed = false;
let hardGuessed = false;
let wakeLock = null;
let idleWakeTimeout = null;
const IDLE_WAKE_TIME = 3 * 60 * 1000; // 3 минуты в режиме простоя

// Элементы DOM
const elScore1 = document.getElementById('score1');
const elScore2 = document.getElementById('score2');
const elTeam1Box = document.getElementById('team1-box');
const elTeam2Box = document.getElementById('team2-box');
const elTurnNotice = document.getElementById('turn-notice');
const elTimerBar = document.querySelector('.timer-pill');
const elTimer = document.getElementById('timer');

const elStartScreen = document.getElementById('start-screen');
const elGameScreen = document.getElementById('game-screen');
const elWinScreen = document.getElementById('win-screen');
const elWinBadge = document.getElementById('win-badge');
const elWinAvatar = document.getElementById('win-avatar');
const elWinTitle = document.getElementById('win-title');
const elWinScoreText = document.getElementById('win-score-text');

const elCard = document.getElementById('card');
const elPauseOverlay = document.getElementById('pause-overlay');
const elBtnPause = document.getElementById('btn-pause');
const elBtnNext = document.getElementById('btn-next');
const elSimpleZone = document.getElementById('simple-zone');
const elBtnSimple = document.getElementById('btn-simple');
const elHardZone = document.getElementById('hard-zone');
const elBtnHard = document.getElementById('btn-hard');
const elWordSimple = document.getElementById('word-simple');
const elWordHard = document.getElementById('word-hard');

const elRulesModal = document.getElementById('rules-modal');
const elHeader = document.querySelector('header');
const elMain = document.querySelector('main');



// Блокировка засыпания экрана (Screen Wake Lock API)
async function requestWakeLock() {
  if ('wakeLock' in navigator) {
    try {
      if (!wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => {
          wakeLock = null;
        });
      }
    } catch (err) {
      // Игнорируем отказ, если включён жёсткий режим энергосбережения
    }
  }
}

function releaseWakeLock() {
  if (wakeLock !== null) {
    wakeLock.release().catch(() => {});
    wakeLock = null;
  }
}

// Продлеваем работу экрана на 3 минуты при любом касании или клике
function keepScreenAwakeForIdle() {
  requestWakeLock();
  clearTimeout(idleWakeTimeout);
  idleWakeTimeout = setTimeout(() => {
    const isRoundRunning = !elGameScreen.classList.contains('hidden') && !isPaused;
    if (!isRoundRunning) {
      releaseWakeLock();
    }
  }, IDLE_WAKE_TIME);
}

// Отслеживаем касания и клики игрока, чтобы сбрасывать 3-минутный таймер простоя
['pointerdown', 'touchstart', 'click'].forEach((evt) => {
  document.addEventListener(evt, keepScreenAwakeForIdle, { passive: true });
});

// Восстанавливаем блокировку при возврате во вкладку/приложение
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    keepScreenAwakeForIdle();
  }
});


// Инициализация Web Audio API и предзагрузка звука тика в буфер
function initAudio() {
  if (!audioCtx) {
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume();
  }
  if (!tickBuffer) {
    const sampleRate = audioCtx.sampleRate;
    const duration = 0.12;
    const length = Math.floor(sampleRate * duration);
    tickBuffer = audioCtx.createBuffer(1, length, sampleRate);
    const data = tickBuffer.getChannelData(0);

    const attackSamples = Math.floor(sampleRate * 0.012);
    const releaseSamples = Math.floor(sampleRate * 0.02);

    for (let i = 0; i < length; i++) {
      const t = i / sampleRate;
      let env = Math.exp(-t * 28);

      if (i < attackSamples) {
        env *= i / attackSamples;
      }
      if (i > length - releaseSamples) {
        env *= (length - i) / releaseSamples;
      }

      data[i] = Math.sin(2 * Math.PI * 520 * t) * env * 0.15;
    }

    // Держим аудиовыход активным, чтобы динамик не обрезал начало тика
    const keepAlive = audioCtx.createOscillator();
    const silentGain = audioCtx.createGain();
    silentGain.gain.value = 0.0001;
    keepAlive.connect(silentGain);
    silentGain.connect(audioCtx.destination);
    keepAlive.start();
  }
}

function playSound(type) {
  initAudio();
  const now = audioCtx.currentTime;

  if ((type === 'tick' || type === 'tick-fast') && tickBuffer) {
    const source = audioCtx.createBufferSource();
    source.buffer = tickBuffer;
    if (type === 'tick-fast') {
      source.playbackRate.value = 1.35;
    }
    source.connect(audioCtx.destination);
    source.start(now);
    return;
  }

  if (type === 'win') {
    const notes = [523.25, 659.25, 783.99, 1046.50];
    const times = [0, 0.14, 0.28, 0.44];
    const durations = [0.14, 0.14, 0.16, 0.65];

    notes.forEach((freq, idx) => {
      const fOsc = audioCtx.createOscillator();
      const fGain = audioCtx.createGain();
      fOsc.type = 'triangle';
      fOsc.frequency.setValueAtTime(freq, now + times[idx]);

      fGain.gain.setValueAtTime(0.001, now + times[idx]);
      fGain.gain.linearRampToValueAtTime(0.28, now + times[idx] + 0.02);
      fGain.gain.exponentialRampToValueAtTime(0.001, now + times[idx] + durations[idx]);

      fOsc.connect(fGain);
      fGain.connect(audioCtx.destination);
      fOsc.start(now + times[idx]);
      fOsc.stop(now + times[idx] + durations[idx]);
    });
    return;
  }

  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.connect(gain);
  gain.connect(audioCtx.destination);

  if (type === 'end') {
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(220, now);
    osc.frequency.linearRampToValueAtTime(110, now + 0.8);
    gain.gain.setValueAtTime(0.35, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.8);
    osc.start(now);
    osc.stop(now + 0.8);
  } else if (type === 'point') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(780, now + 0.14);
    gain.gain.setValueAtTime(0.25, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.start(now);
    osc.stop(now + 0.14);
  }
}

// Перемешивание колоды (Фишер-Йетс) с сохранением остатка в память устройства
function shuffleDeck(forceReset = false) {
  if (!forceReset) {
    try {
      const saved = localStorage.getItem(DECK_STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          deck = parsed;
          return;
        }
      }
    } catch (e) {}
  }

  deck = [...WORDS];
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }

  try {
    localStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(deck));
  } catch (e) {}
}

function nextCard() {
  if (deck.length === 0) {
    shuffleDeck(true);
  }
  const card = deck.pop();

  try {
    localStorage.setItem(DECK_STORAGE_KEY, JSON.stringify(deck));
  } catch (e) {}

  elWordSimple.textContent = card.simple;
  elWordHard.textContent = card.hard;

  simpleGuessed = false;
  hardGuessed = false;

  elSimpleZone.classList.remove('guessed');
  elBtnSimple.textContent = 'Есть!';
  elBtnSimple.disabled = false;

  elHardZone.classList.remove('guessed');
  elBtnHard.textContent = 'Есть!';
  elBtnHard.disabled = false;
}

function updateTeamUI() {
  try {
    localStorage.setItem(STATE_STORAGE_KEY, JSON.stringify({ scores, activeTeam }));
  } catch (e) {}

  elScore1.textContent = scores[0];
  elScore2.textContent = scores[1];
  elTeam1Box.classList.toggle('active', activeTeam === 0);
  elTeam2Box.classList.toggle('active', activeTeam === 1);

  const elTurnBadge = document.getElementById('turn-badge');

  if (activeTeam === 0) {
    elCard.classList.remove('theme-red');
    elCard.classList.add('theme-blue');
    elTurnNotice.textContent = 'Клыки';
    elTurnNotice.style.color = '#3aa0ff';
    if (elTurnBadge) {
      elTurnBadge.classList.remove('badge-red');
      elTurnBadge.classList.add('badge-blue');
    }
  } else {
    elCard.classList.remove('theme-blue');
    elCard.classList.add('theme-red');
    elTurnNotice.textContent = 'Искры';
    elTurnNotice.style.color = '#ff5e4d';
    if (elTurnBadge) {
      elTurnBadge.classList.remove('badge-blue');
      elTurnBadge.classList.add('badge-red');
    }
  }
}
function startTimer() {
  clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    timeLeft--;
    elTimer.textContent = timeLeft;

    if (timeLeft > 0) {
      if (timeLeft <= 10) {
        elTimerBar.classList.add('danger-time');
        playSound('tick-fast');
      } else {
        elTimerBar.classList.remove('danger-time');
        playSound('tick');
      }
    } else {
      endRound();
    }
  }, 1000);
}

function setPauseState(paused) {
  isPaused = paused;
  elCard.classList.toggle('paused', paused);
  elPauseOverlay.classList.toggle('hidden', !paused);
  elTimerBar.classList.toggle('paused', paused);
  elBtnNext.disabled = paused;

  if (paused) {
    clearInterval(timerInterval);
    releaseWakeLock();
    elBtnPause.textContent = 'Старт';
  } else {
    elBtnPause.textContent = 'Пауза';
    requestWakeLock();
    startTimer();
  }
}

function startRound() {
  initAudio();
  requestWakeLock();
  if (deck.length === 0) shuffleDeck();

  updateTeamUI();
  timeLeft = ROUND_TIME;
  elTimer.textContent = timeLeft;

  isPaused = false;
  elCard.classList.remove('paused');
  elPauseOverlay.classList.add('hidden');
  elTimerBar.classList.remove('paused', 'danger-time');
  elBtnPause.textContent = 'Пауза';
  elBtnNext.disabled = false;

  elStartScreen.classList.add('hidden');
  elWinScreen.classList.add('hidden');
  elGameScreen.classList.remove('hidden');
  nextCard();
  startTimer();
}

function showWinScreen(winnerIndex) {
  playSound('win');
  elGameScreen.classList.add('hidden');
  elStartScreen.classList.add('hidden');
  elWinScreen.classList.remove('hidden');

  if (winnerIndex === 0) {
    elWinBadge.className = 'turn-badge badge-blue';
    elWinAvatar.src = './avatar-blue.png';
    elWinTitle.textContent = 'Клыки';
    elWinTitle.style.color = '#3aa0ff';
  } else {
    elWinBadge.className = 'turn-badge badge-red';
    elWinAvatar.src = './avatar-red.png';
    elWinTitle.textContent = 'Искры';
    elWinTitle.style.color = '#ff5e4d';
  }
  elWinScoreText.innerHTML = `Финальный счёт: <strong>${scores[0]} : ${scores[1]}</strong>`;
}

function endRound() {
  clearInterval(timerInterval);
  releaseWakeLock();
  elTimerBar.classList.remove('danger-time');

  // Проверяем, достиг ли кто-то 25 очков (при ничьей игра продолжается)
  if ((scores[0] >= WIN_SCORE || scores[1] >= WIN_SCORE) && scores[0] !== scores[1]) {
    const winnerIndex = scores[0] > scores[1] ? 0 : 1;
    showWinScreen(winnerIndex);
    return;
  }

  playSound('end');
  activeTeam = activeTeam === 0 ? 1 : 0;
  updateTeamUI();
  elGameScreen.classList.add('hidden');
  elStartScreen.classList.remove('hidden');
}

function resetGame() {
  clearInterval(timerInterval);
  releaseWakeLock();
  scores =[0,0];
  activeTeam = 0;
  timeLeft = ROUND_TIME;
  isPaused = false;
  simpleGuessed = false;
  hardGuessed = false;

  elTimer.textContent = timeLeft;
  elTimerBar.classList.remove('paused', 'danger-time');
  elCard.classList.remove('paused');
  elPauseOverlay.classList.add('hidden');
  elBtnPause.textContent = 'Пауза';
  elBtnNext.disabled = false;

  shuffleDeck(true);
  updateTeamUI();

  elGameScreen.classList.add('hidden');
  elWinScreen.classList.add('hidden');
  elStartScreen.classList.remove('hidden');
}

function toggleRules(show) {
  if (show) {
    if (!elGameScreen.classList.contains('hidden') && !isPaused) {
      setPauseState(true);
    }
    elHeader.classList.add('hidden');
    elMain.classList.add('hidden');
    elRulesModal.classList.remove('hidden');
  } else {
    elRulesModal.classList.add('hidden');
    elHeader.classList.remove('hidden');
    elMain.classList.remove('hidden');
  }
}

// Обработчики кнопок
document.getElementById('start-btn').addEventListener('click', startRound);
document.getElementById('btn-reset').addEventListener('click', resetGame);
document.getElementById('btn-new-game').addEventListener('click', resetGame);
document.getElementById('btn-rules').addEventListener('click', () => toggleRules(true));
document.getElementById('btn-close-rules').addEventListener('click', () => toggleRules(false));

elBtnPause.addEventListener('click', () => {
  setPauseState(!isPaused);
});

elBtnSimple.addEventListener('click', () => {
  if (isPaused || simpleGuessed) return;
  simpleGuessed = true;
  scores[activeTeam] += 1;
  playSound('point');
  elSimpleZone.classList.add('guessed');
  elBtnSimple.textContent = 'Взято';
  elBtnSimple.disabled = true;
  updateTeamUI();
});

elBtnHard.addEventListener('click', () => {
  if (isPaused || hardGuessed) return;
  hardGuessed = true;
  scores[activeTeam] += 3;
  playSound('point');
  elHardZone.classList.add('guessed');
  elBtnHard.textContent = 'Взято';
  elBtnHard.disabled = true;
  updateTeamUI();
});

elBtnNext.addEventListener('click', () => {
  if (isPaused) return;
  nextCard();
});

// Восстанавливаем сохранённый счёт и активную команду сразу при открытии страницы
updateTeamUI();

// Регистрация Service Worker для офлайн-режима на боевом домене
const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
if ('serviceWorker' in navigator && !isLocalhost) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
