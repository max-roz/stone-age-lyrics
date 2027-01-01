import { WORDS } from './words.js';

const ROUND_TIME = 60;



const STATE_STORAGE_KEY = 'stone_age_lyrics_state_v1';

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
let deckIndex = 0;
let audioCtx = null;
let simpleGuessed = false;
let hardGuessed = false;
let wakeLock = null;

// Блокировка засыпания экрана (Screen Wake Lock API)
async function requestWakeLock() {
  if ('wakeLock' in navigator) {
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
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

// Восстанавливаем блокировку экрана при возврате в игру, если раунд активен
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !elGameScreen.classList.contains('hidden') && !isPaused) {
    requestWakeLock();
  }
});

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

let tickBuffer = null;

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

    const attackSamples = Math.floor(sampleRate * 0.012); // Плавный старт 12 мс без щелчка
    const releaseSamples = Math.floor(sampleRate * 0.02); // Плавный выход в 0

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

    // Держим аудиовыход в тонусе, чтобы динамик не "проглатывал" первый миллисекундный импульс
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

  if (type === 'tick' && tickBuffer) {
    const source = audioCtx.createBufferSource();
    source.buffer = tickBuffer;
    source.connect(audioCtx.destination);
    source.start(now);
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


const DECK_STORAGE_KEY = 'stone_age_lyrics_deck_v1';

// Перемешивание колоды (Фишер-Йетс) с сохранением в память устройства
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
    } catch (e) {
      // Игнорируем ошибку доступа к localStorage, если режим инкогнито
    }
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

  // Обновляем остаток колоды в памяти телефона после каждой взятой карты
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
      playSound('tick');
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
  elTimerBar.classList.remove('paused');
  elBtnPause.textContent = 'Пауза';
  elBtnNext.disabled = false;

  elStartScreen.classList.add('hidden');
  elGameScreen.classList.remove('hidden');
  nextCard();
  startTimer();
}

function endRound() {
  clearInterval(timerInterval);
  releaseWakeLock();
  playSound('end');
  activeTeam = activeTeam === 0 ? 1 : 0;
  updateTeamUI();
  elGameScreen.classList.add('hidden');
  elStartScreen.classList.remove('hidden');
}

// Обработчики кнопок
document.getElementById('start-btn').addEventListener('click', startRound);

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
  elTimerBar.classList.remove('paused');
  elCard.classList.remove('paused');
  elPauseOverlay.classList.add('hidden');
  elBtnPause.textContent = 'Пауза';
  elBtnNext.disabled = false;

  shuffleDeck(true);
  updateTeamUI();


  elGameScreen.classList.add('hidden');
  elStartScreen.classList.remove('hidden');
}

document.getElementById('btn-reset').addEventListener('click', resetGame);

// Экран полных правил
const elRulesModal = document.getElementById('rules-modal');
const elHeader = document.querySelector('header');
const elMain = document.querySelector('main');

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

document.getElementById('btn-rules').addEventListener('click', () => toggleRules(true));
document.getElementById('btn-close-rules').addEventListener('click', () => toggleRules(false));

// Показываем сохранённый счёт и активную команду сразу при открытии страницы
updateTeamUI();

// Регистрация Service Worker только на боевом домене (не в Live Server)
const isLocalhost = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
if ('serviceWorker' in navigator && !isLocalhost) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  });
}
