// Firebase edition for GitHub Pages. Keep this file in /public/app.js.
const firebaseConfig = {
  apiKey: "AIzaSyBgDR4fI5dku287hOSbzGU_ksU1NPiahGQ",
  authDomain: "family-bryak-game.firebaseapp.com",
  databaseURL: "https://family-bryak-game-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "family-bryak-game",
  storageBucket: "family-bryak-game.firebasestorage.app",
  messagingSenderId: "158458899944",
  appId: "1:158458899944:web:f1d71f1f9493cc2da4c85d"
};

const $ = id => document.getElementById(id);
const screens = ['home', 'lobby', 'hostGame', 'playerGame', 'finished'];
const questions = [
  { category: 'Кино', text: 'Как называется школа волшебства, в которой учился Гарри Поттер?', answer: 'Хогвартс', explanation: 'Школа чародейства и волшебства Хогвартс.' },
  { category: 'География', text: 'Какой океан самый большой на Земле?', answer: 'Тихий океан', explanation: 'Тихий океан — крупнейший океан планеты.' },
  { category: 'Музыка', text: 'Сколько струн у стандартной шестиструнной гитары?', answer: 'Шесть', explanation: 'У стандартной гитары шесть струн.' },
  { category: 'Наука', text: 'Какая планета известна как Красная планета?', answer: 'Марс', explanation: 'Красноватый оттенок Марсу придаёт оксид железа.' },
  { category: 'История', text: 'Как назывался первый искусственный спутник Земли?', answer: 'Спутник-1', explanation: 'Советский «Спутник-1».' },
  { category: 'Животные', text: 'Какое млекопитающее умеет летать?', answer: 'Летучая мышь', explanation: 'Летучие мыши — единственные млекопитающие, способные к активному полёту.' },
  { category: 'Логика', text: 'Сколько месяцев в году имеют 28 дней?', answer: 'Двенадцать', explanation: 'Во всех двенадцати месяцах есть как минимум 28 дней.' },
  { category: 'Литература', text: 'Кто написал роман «Мастер и Маргарита»?', answer: 'Михаил Булгаков', explanation: 'Автор романа — Михаил Афанасьевич Булгаков.' },
  { category: 'Техника', text: 'Как называется устройство, которое измеряет температуру?', answer: 'Термометр', explanation: 'Температуру измеряют термометром.' },
  { category: 'Общие знания', text: 'Сколько цветов обычно выделяют в радуге?', answer: 'Семь', explanation: 'В традиционном описании радуги выделяют семь цветов.' }
];

let db, auth, uid = null, role = null, roomCode = null, roomRef = null, roomUnsubscribe = null, latestRoom = null;

function show(id) { screens.forEach(s => $(s)?.classList.toggle('hidden', s !== id)); }
function toast(msg) { const t = $('toast'); if (!t) return; t.textContent = msg; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2600); }
function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }
function renderScores(target, players = {}) {
  const list = Object.entries(players).map(([id, p]) => ({ id, ...p })).sort((a,b) => (b.score || 0) - (a.score || 0));
  $(target).innerHTML = list.map((p,i) => `<div class="score-row"><span>${i+1}. ${escapeHtml(p.name)} ${p.connected === false ? '(не в сети)' : ''}</span><b>${p.score || 0} ★</b></div>`).join('') || '<span class="muted">Пока никого нет</span>';
}
function makeCode() { return String(Math.floor(100000 + Math.random() * 900000)); }
function getPlayers(room) { return room.players || {}; }
function stopRoomListener() { if (roomUnsubscribe) roomUnsubscribe(); roomUnsubscribe = null; }
function listenRoom() {
  stopRoomListener();
  roomUnsubscribe = roomRef.on('value', snap => {
    const room = snap.val();
    if (!room) { toast('Комната больше не существует.'); show('home'); return; }
    latestRoom = room;
    renderRoom(room);
  }, err => toast('Ошибка чтения комнаты: ' + err.message));
}
function renderRoom(room) {
  const players = getPlayers(room);
  if (role === 'host') {
    if (room.status === 'lobby') {
      show('lobby');
      $('playerCount').textContent = Object.keys(players).length;
      $('lobbyPlayers').innerHTML = Object.values(players).map(p => `<div class="player-row">${escapeHtml(p.name)} <span>●</span></div>`).join('') || '<span class="muted">Ждём участников…</span>';
    } else if (room.status === 'playing') {
      show('hostGame');
      $('hostCategory').textContent = room.question?.category?.toUpperCase() || 'ВОПРОС';
      $('questionNo').textContent = room.questionNumber || 1;
      $('hostQuestion').textContent = room.question?.text || 'Вопрос';
      const firstId = room.buzzedBy;
      const first = firstId ? players[firstId] : null;
      $('hostBuzz').textContent = first ? `Первым нажал: ${first.name}` : 'Ожидаем, кто нажмёт первым…';
      const answer = firstId ? room.answers?.[firstId]?.text : '';
      $('hostAnswer').classList.toggle('hidden', !answer);
      $('hostAnswer').textContent = answer ? `Ответ: ${answer}` : '';
      $('hostJudge').classList.toggle('hidden', !answer || !!room.lastJudgement);
      $('judgeResult').classList.toggle('hidden', !room.lastJudgement);
      $('judgeResult').textContent = room.lastJudgement ? `${room.lastJudgement.correct ? '✅ Верно' : '❌ Неверно'} — ${room.lastJudgement.playerName}: ${room.lastJudgement.comment}` : '';
      $('revealBox').classList.toggle('hidden', !room.revealed);
      $('revealBox').textContent = room.revealed ? `Правильный ответ: ${room.question?.answer || ''} ${room.question?.explanation || ''}` : '';
      renderScores('hostScores', players);
    } else if (room.status === 'finished') {
      show('finished'); renderScores('finalScores', players);
    }
  } else if (role === 'player') {
    if (room.status === 'playing') {
      show('playerGame');
      $('playerCategory').textContent = room.question?.category || 'ТВОЙ ВЫХОД';
      $('playerQuestion').textContent = room.question?.text || 'Жди вопроса…';
      $('playerRoom').textContent = 'КОМНАТА ' + roomCode;
      $('myScore').textContent = (players[uid]?.score || 0) + ' ОЧКОВ';
      const locked = !!room.buzzedBy;
      $('buzzBtn').disabled = locked;
      $('buzzBtn').innerHTML = room.buzzedBy === uid ? '<span>ТВОЙ ХОД</span><small>ОТВЕЧАЙ</small>' : '<span>ЖМИ!</span><small>ПЕРВЫМ</small>';
      $('playerAnswerArea').classList.toggle('hidden', room.buzzedBy !== uid || !!room.answers?.[uid]?.text);
      if (room.lastJudgement) $('playerStatus').textContent = room.lastJudgement.comment || 'Ответ проверен.';
      else if (room.buzzedBy && room.buzzedBy !== uid) $('playerStatus').textContent = 'Кто-то успел первым!';
      else if (room.buzzedBy === uid && room.answers?.[uid]?.text) $('playerStatus').textContent = 'Ответ отправлен. Ждём вердикт!';
      else $('playerStatus').textContent = 'Ты в игре. Не зевай!';
      renderScores('playerScores', players);
    } else if (room.status === 'finished') {
      show('finished'); renderScores('finalScores', players);
    } else {
      show('lobby'); $('roomCodeDisplay').textContent = roomCode;
      $('lobbyPlayers').innerHTML = Object.values(players).map(p => `<div class="player-row">${escapeHtml(p.name)} <span>●</span></div>`).join('');
    }
  }
}

async function init() {
  try {
    if (!firebase.apps.length) firebase.initializeApp(firebaseConfig);
    auth = firebase.auth(); db = firebase.database();
    const credential = await auth.signInAnonymously(); uid = credential.user.uid;
    $('createBtn').disabled = false; $('joinToggle').disabled = false;
    const codeFromUrl = new URLSearchParams(location.search).get('room');
    if (codeFromUrl) { $('joinForm').classList.remove('hidden'); $('roomCode').value = codeFromUrl.toUpperCase(); }
  } catch (e) {
    console.error(e); $('homeError').textContent = 'Не удалось подключиться к Firebase. Проверь вход Anonymous и настройки базы.';
    $('createBtn').disabled = true; $('joinToggle').disabled = true;
  }
}

$('createBtn').onclick = async () => {
  if (!uid) return toast('Подключаемся к Firebase…');
  role = 'host'; roomCode = makeCode(); roomRef = db.ref('rooms/' + roomCode);
  const room = { hostUid: uid, status: 'lobby', createdAt: firebase.database.ServerValue.TIMESTAMP, questionNumber: 0, players: {}, answers: {}, buzzedBy: null, revealed: false, lastJudgement: null };
  try {
    await roomRef.set(room);
    $('roomCodeDisplay').textContent = roomCode;
    const joinUrl = location.origin + location.pathname + `?room=${roomCode}`;
    $('qrImage').src = 'https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=' + encodeURIComponent(joinUrl);
    history.replaceState(null, '', `?room=${roomCode}`);
    listenRoom();
  } catch (e) { console.error(e); toast('Не удалось создать комнату: ' + e.message); }
};
$('joinToggle').onclick = () => $('joinForm').classList.toggle('hidden');
$('joinBtn').onclick = async () => {
  if (!uid) return toast('Подключаемся к Firebase…');
  const code = $('roomCode').value.trim().toUpperCase(), name = $('playerName').value.trim();
  $('homeError').textContent = '';
  if (!/^\d{6}$/.test(code)) { $('homeError').textContent = 'Введи шестизначный код комнаты.'; return; }
  if (!name) { $('homeError').textContent = 'Введи своё имя.'; return; }
  roomCode = code; roomRef = db.ref('rooms/' + roomCode);
  try {
    // The database rules allow a new player to create only their own player record
    // while the room is still in the lobby. No public room read is needed first.
    await roomRef.child('players/' + uid).set({ name: name.slice(0,22), score: 0, connected: true, joinedAt: firebase.database.ServerValue.TIMESTAMP });
    role = 'player'; listenRoom();
  } catch (e) {
    console.error(e);
    $('homeError').textContent = 'Не удалось войти. Проверь код: возможно, комната не существует или игра уже началась.';
  }
};
$('startBtn').onclick = async () => {
  if (role !== 'host' || !latestRoom) return;
  await roomRef.update({ status: 'playing', questionNumber: 1, question: questions[0], buzzedBy: null, answers: {}, revealed: false, lastJudgement: null });
};
$('nextBtn').onclick = async () => {
  if (role !== 'host' || !latestRoom) return;
  const n = (latestRoom.questionNumber || 1) + 1;
  if (n > questions.length) { await roomRef.update({ status: 'finished' }); return; }
  await roomRef.update({ questionNumber: n, question: questions[n-1], buzzedBy: null, answers: {}, revealed: false, lastJudgement: null });
};
$('revealBtn').onclick = () => { if (role === 'host' && latestRoom?.question) roomRef.update({ revealed: true }); };
$('sendAnswerBtn').onclick = async () => {
  const answer = $('answerInput').value.trim();
  if (!answer) return toast('Сначала напиши ответ.');
  try { await roomRef.child('answers/' + uid).set({ text: answer.slice(0,500), sentAt: firebase.database.ServerValue.TIMESTAMP }); $('sendAnswerBtn').disabled = true; $('playerStatus').textContent = 'Ответ отправлен. Ждём вердикт!'; }
  catch (e) { toast('Не удалось отправить ответ: ' + e.message); }
};
$('buzzBtn').onclick = async () => {
  if (!roomRef || !latestRoom || latestRoom.status !== 'playing') return;
  try {
    const result = await roomRef.child('buzzedBy').transaction(current => current === null ? uid : undefined);
    if (result.committed && result.snapshot.val() === uid) { $('playerAnswerArea').classList.remove('hidden'); $('playerStatus').textContent = 'Ты первый! Быстрее отправляй ответ.'; $('buzzBtn').disabled = true; $('answerInput').focus(); }
    else toast('Кто-то успел первым!');
  } catch (e) { toast('Не удалось нажать кнопку: ' + e.message); }
};
function judge(correct, comment) {
  if (!latestRoom?.buzzedBy) return toast('Пока никто не ответил.');
  const playerId = latestRoom.buzzedBy, player = latestRoom.players?.[playerId];
  if (!player) return toast('Игрок не найден.');
  const updates = {};
  updates['players/' + playerId + '/score'] = (player.score || 0) + (correct ? 1 : 0);
  updates.lastJudgement = { correct, comment, playerName: player.name, judgedAt: firebase.database.ServerValue.TIMESTAMP };
  roomRef.update(updates).catch(e => toast('Не удалось оценить ответ: ' + e.message));
}
$('correctBtn').onclick = () => judge(true, 'Вот это уверенность! Засчитываем!');
$('wrongBtn').onclick = () => judge(false, 'Не-а! Версия интересная, но правильный ответ другой.');
$('aiJudgeBtn').onclick = () => toast('Автоматическую ИИ-оценку подключим отдельным этапом.');
$('playVideoBtn').onclick = () => {
  const url = $('videoUrl').value.trim();
  if (!url) return toast('Сначала вставь ссылку на видео.');
  if (!/^https?:\/\//i.test(url)) return toast('Нужна ссылка, начинающаяся с http:// или https://');
  window.open(url, '_blank', 'noopener');
};

init();
