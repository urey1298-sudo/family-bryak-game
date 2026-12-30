require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const QRCode = require('qrcode');
const OpenAI = require('openai');
const crypto = require('crypto');

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static('public'));
app.use(express.json());

const rooms = new Map();
const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;
const categories = ['Кино', 'Музыка', 'История', 'География', 'Наука', 'Логика', 'Спорт', 'Общие знания'];
const sampleQuestions = [
  { category: 'Кино', text: 'Как называется гостиница, в которой разворачиваются события фильма «Ирония судьбы, или С лёгким паром!»?', answer: 'Гостиница не называется; события происходят в квартире Надежды Шевелёвой. Вопрос с подвохом — правильный ответ: в квартире Надежды.', explanation: 'Фильм часто ассоциируют с баней и квартирой, а не с гостиницей.' },
  { category: 'География', text: 'Какой океан самый большой на Земле?', answer: 'Тихий океан', explanation: 'Тихий океан занимает крупнейшую площадь.' },
  { category: 'Наука', text: 'Какая планета Солнечной системы известна своими яркими кольцами?', answer: 'Сатурн', explanation: 'Кольца есть и у других планет-гигантов, но у Сатурна они особенно заметны.' },
  { category: 'Музыка', text: 'Сколько нот в стандартной музыкальной гамме до мажор?', answer: 'Семь', explanation: 'До, ре, ми, фа, соль, ля, си.' },
  { category: 'История', text: 'Как назывался первый искусственный спутник Земли?', answer: 'Спутник-1', explanation: 'Его запустили в 1957 году.' },
  { category: 'Логика', text: 'Что становится больше, если его перевернуть вверх ногами: число 6 или число 8?', answer: '6', explanation: 'При повороте 6 превращается в 9.' },
  { category: 'Общие знания', text: 'Как называется прибор для измерения атмосферного давления?', answer: 'Барометр', explanation: 'Барометр измеряет атмосферное давление.' },
  { category: 'Спорт', text: 'Сколько игроков одной футбольной команды находится на поле в начале матча?', answer: '11', explanation: 'Включая вратаря.' }
];

function makeCode() { return crypto.randomBytes(3).toString('hex').toUpperCase(); }
function cleanName(value) { return String(value || '').trim().replace(/[<>]/g, '').slice(0, 22); }
function publicRoom(room) {
  return {
    code: room.code, status: room.status, mode: room.mode,
    players: [...room.players.values()].map(p => ({ id: p.id, name: p.name, score: p.score, connected: p.connected })),
    question: room.question ? { category: room.question.category, text: room.question.text, number: room.question.number } : null,
    buzzedPlayer: room.buzzedPlayer ? room.players.get(room.buzzedPlayer)?.name : null,
    buzzLocked: room.buzzLocked, answerText: room.answerText || '', lastJudgement: room.lastJudgement || null,
    questionCount: room.questionCount, totalQuestions: room.totalQuestions
  };
}
function emitRoom(room) { io.to(room.code).emit('room:update', publicRoom(room)); }
function getRoom(socket) { return socket.data.roomCode ? rooms.get(socket.data.roomCode) : null; }

app.get('/api/config', (req, res) => res.json({ aiJudgeAvailable: !!openai, categories }));
app.get('/api/qr', async (req, res) => {
  const target = String(req.query.url || '').slice(0, 500);
  if (!target || !/^https?:\/\//i.test(target)) return res.status(400).json({ error: 'Нужна корректная ссылка.' });
  try { res.json({ dataUrl: await QRCode.toDataURL(target, { width: 280, margin: 1 }) }); }
  catch { res.status(500).json({ error: 'Не удалось создать QR-код.' }); }
});

io.on('connection', socket => {
  socket.on('host:create', ({ mode = 'individual', totalQuestions = 10 } = {}, cb = () => {}) => {
    let code = makeCode(); while (rooms.has(code)) code = makeCode();
    const room = { code, hostId: socket.id, mode: mode === 'teams' ? 'teams' : 'individual', players: new Map(), status: 'lobby', question: null, questionIndex: -1, questionCount: 0, totalQuestions: Math.max(1, Math.min(30, Number(totalQuestions) || 10)), buzzedPlayer: null, buzzLocked: true, answerText: '', lastJudgement: null, usedQuestions: [] };
    rooms.set(code, room); socket.join(code); socket.data.roomCode = code; socket.data.role = 'host';
    cb({ ok: true, code }); emitRoom(room);
  });

  socket.on('player:join', ({ code, name }, cb = () => {}) => {
    code = String(code || '').trim().toUpperCase(); name = cleanName(name);
    const room = rooms.get(code);
    if (!room) return cb({ ok: false, error: 'Комната не найдена. Проверь код.' });
    if (!name) return cb({ ok: false, error: 'Введи имя.' });
    if (room.status === 'finished') return cb({ ok: false, error: 'Игра уже завершена.' });
    const player = { id: socket.id, name, score: 0, connected: true };
    room.players.set(socket.id, player); socket.join(code); socket.data.roomCode = code; socket.data.role = 'player';
    cb({ ok: true, playerId: socket.id }); emitRoom(room);
  });

  socket.on('host:start', () => {
    const room = getRoom(socket); if (!room || room.hostId !== socket.id) return;
    room.status = 'playing'; emitRoom(room); nextQuestion(room);
  });
  socket.on('host:next', () => {
    const room = getRoom(socket); if (!room || room.hostId !== socket.id) return;
    if (room.questionCount >= room.totalQuestions) { room.status = 'finished'; room.buzzLocked = true; emitRoom(room); return; }
    nextQuestion(room);
  });
  socket.on('player:buzz', cb => {
    const room = getRoom(socket); if (!room || room.status !== 'playing' || room.buzzLocked || room.buzzedPlayer) return cb?.({ ok: false });
    if (!room.players.has(socket.id)) return cb?.({ ok: false });
    room.buzzedPlayer = socket.id; room.buzzLocked = true; room.answerText = ''; room.lastJudgement = null;
    io.to(room.code).emit('game:buzzed', { playerId: socket.id, name: room.players.get(socket.id).name }); emitRoom(room); cb?.({ ok: true });
  });
  socket.on('player:answer', ({ answer }, cb = () => {}) => {
    const room = getRoom(socket); if (!room || room.buzzedPlayer !== socket.id || room.status !== 'playing') return cb({ ok: false, error: 'Сейчас отвечать нельзя.' });
    const value = String(answer || '').trim().slice(0, 500); if (!value) return cb({ ok: false, error: 'Напиши ответ.' });
    room.answerText = value; emitRoom(room); cb({ ok: true });
  });
  socket.on('host:judge', async ({ correct, comment }, cb = () => {}) => {
    const room = getRoom(socket); if (!room || room.hostId !== socket.id || !room.buzzedPlayer || !room.answerText) return cb({ ok: false, error: 'Сначала дождитесь ответа игрока.' });
    const player = room.players.get(room.buzzedPlayer); if (!player) return cb({ ok: false, error: 'Игрок не найден.' });
    const isCorrect = !!correct; player.score += isCorrect ? 1 : 0;
    room.lastJudgement = { correct: isCorrect, playerName: player.name, answer: room.answerText, comment: String(comment || (isCorrect ? 'Есть правильный ответ!' : 'На этот раз не получилось.')).slice(0, 240) };
    room.buzzedPlayer = null; room.answerText = ''; room.question = { ...room.question, revealed: true }; emitRoom(room); cb({ ok: true });
  });
  socket.on('host:ai-judge', async cb => {
    const room = getRoom(socket); if (!room || room.hostId !== socket.id || !room.buzzedPlayer || !room.answerText) return cb({ ok: false, error: 'Сначала дождитесь текстового ответа.' });
    if (!openai) return cb({ ok: false, error: 'ИИ-проверка не настроена. Добавь OPENAI_API_KEY в .env или оцени ответ вручную.' });
    try {
      const p = room.players.get(room.buzzedPlayer);
      const response = await openai.responses.create({
        model: process.env.OPENAI_MODEL || 'gpt-4.1-mini',
        instructions: 'Ты судья семейной викторины. Сравни ответ участника с эталоном. Учитывай синонимы, опечатки и равнозначные формулировки. Не придирайся к формулировке, если смысл верный. Верни только JSON: {"correct": boolean, "comment": "короткая остроумная реплика ведущего на русском, без оскорблений"}.',
        input: `Вопрос: ${room.question.text}\nЭталон: ${room.question.answer}\nОтвет участника ${p.name}: ${room.answerText}`,
        text: { format: { type: 'json_object' } }
      });
      const raw = response.output_text || '{}'; const result = JSON.parse(raw);
      cb({ ok: true, correct: !!result.correct, comment: String(result.comment || '').slice(0, 240) });
    } catch (e) { cb({ ok: false, error: 'Не удалось проверить ответ через ИИ. Можно оценить вручную.' }); }
  });
  socket.on('host:reveal', cb => {
    const room = getRoom(socket); if (!room || room.hostId !== socket.id) return;
    io.to(room.code).emit('game:reveal', { answer: room.question?.answer || '', explanation: room.question?.explanation || '' }); cb?.({ ok: true });
  });
  socket.on('disconnect', () => {
    const room = getRoom(socket); if (!room) return;
    if (room.hostId === socket.id) { io.to(room.code).emit('room:host-left'); }
    const player = room.players.get(socket.id); if (player) { player.connected = false; if (room.buzzedPlayer === socket.id) { room.buzzedPlayer = null; room.answerText = ''; room.buzzLocked = false; } emitRoom(room); }
  });
});

function nextQuestion(room) {
  if (room.questionCount >= room.totalQuestions) { room.status = 'finished'; emitRoom(room); return; }
  const available = sampleQuestions.map((q, i) => ({ ...q, _i: i })).filter(q => !room.usedQuestions.includes(q._i));
  const q = available.length ? available[Math.floor(Math.random() * available.length)] : { ...sampleQuestions[Math.floor(Math.random() * sampleQuestions.length)], _i: -1 };
  if (q._i >= 0) room.usedQuestions.push(q._i);
  room.questionCount++; room.questionIndex++; room.question = { category: q.category, text: q.text, answer: q.answer, explanation: q.explanation, number: room.questionCount };
  room.buzzedPlayer = null; room.buzzLocked = false; room.answerText = ''; room.lastJudgement = null; room.status = 'playing'; emitRoom(room);
}

const port = process.env.PORT || 3000;
server.listen(port, () => console.log(`Game server running at http://localhost:${port}`));
