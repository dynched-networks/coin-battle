/**
 * App shell: home screen, room lifecycle, HUD, results and connection handling.
 */

import {
  DEFAULT_LEVEL_ID,
  LEVELS,
  MATCH_SECONDS,
  buildLevel,
  normalizeMatchSettings,
} from '../shared/level.js';
import { APP_VERSION } from '../shared/version.js';
import { AudioEngine } from './audio.js';
import { Game } from './game.js';
import { Input } from './input.js';
import { Net } from './net.js';

const $ = (id) => document.getElementById(id);
const NAME_KEY = 'clankercoin.name';
const LEVEL_KEY = 'clankercoin.level';

const elements = {
  viewHome: $('view-home'),
  viewRoom: $('view-room'),
  canvas: $('game'),

  name: $('name-input'),
  code: $('code-input'),
  create: $('btn-create'),
  join: $('btn-join'),
  solo: $('btn-solo'),
  homeError: $('home-error'),
  tabHost: $('tab-host'),
  tabJoin: $('tab-join'),
  panelHost: $('panel-host'),
  panelJoin: $('panel-join'),
  joinList: $('join-list'),
  refreshRooms: $('btn-refresh-rooms'),
  padStatus: $('pad-status'),
  padStatusText: $('pad-status-text'),
  levelInputs: [...document.querySelectorAll('input[name="level"]')],
  hazardPicker: $('hazard-picker'),
  flyers: $('flyers-input'),
  mines: $('mines-input'),
  goal: $('goal-input'),
  matchMinutes: $('time-input'),

  roomCode: $('room-code'),
  roomLevelName: $('room-level-name'),
  roomLevelNote: $('room-level-note'),
  copy: $('btn-copy'),
  share: $('btn-share'),
  inviteLink: $('invite-link'),
  inviteNote: $('invite-note'),
  inviteCode: $('invite-code'),
  leave: $('btn-leave'),
  leaveMatch: $('btn-leave-match'),
  slots: $('lobby-slots'),
  ready: $('btn-ready'),
  start: $('btn-start'),
  lobbyHint: $('lobby-hint'),
  lobbyPanel: $('lobby-panel'),
  matchBar: $('match-bar'),
  touchControls: $('touch-controls'),
  touchLeft: $('touch-left'),
  touchRight: $('touch-right'),
  touchJump: $('touch-jump'),
  touchGrab: $('touch-grab'),
  sound: $('btn-sound'),

  hud: $('hud'),
  hudLeft: $('hud-left'),
  hudLeftName: $('hud-left-name'),
  hudLeftScore: $('hud-left-score'),
  hudRight: $('hud-right'),
  hudRightName: $('hud-right-name'),
  hudRightScore: $('hud-right-score'),
  hudTime: $('hud-time'),
  hudGoal: $('hud-goal'),
  hudClock: document.querySelector('.hud-clock'),
  clockFill: $('clock-fill'),
  powerStatus: $('power-status'),
  respawnStatus: $('respawn-status'),

  countdown: $('countdown'),
  countdownNumber: $('countdown-number'),
  toast: $('toast'),

  results: $('results'),
  resultsKicker: $('results-kicker'),
  resultsTitle: $('results-title'),
  resultsRows: $('results-rows'),
  resultsHint: $('results-hint'),
  rematch: $('btn-rematch'),
  exit: $('btn-exit'),

  help: $('btn-help'),
  helpDialog: $('help-dialog'),
};

const input = new Input({ onGamepadChange: updatePadStatus });
const audio = new AudioEngine();

const state = {
  net: null,
  game: null,
  youId: null,
  hostId: null,
  code: '',
  players: [],
  phase: 'lobby',
  levelId: DEFAULT_LEVEL_ID,
  goalScore: LEVELS[DEFAULT_LEVEL_ID].goalScore,
  matchSeconds: MATCH_SECONDS,
  flyers: true,
  mines: true,
  busy: false,
  leaving: false,
  resultsOpen: false,
  rematchAsked: false,
};

const gameCallbacks = {
  onPick: (kind, id) => state.net?.send({ t: 'pick', kind, id }),
  onState: (position) => state.net?.send({ t: 'pos', ...position }),
  onGrab: () => state.net?.send({ t: 'grab' }),
  onSound: (name) => audio.sfx(name),
  onHud: renderHud,
};

const hudCache = {
  leftKey: '',
  rightKey: '',
  leftScore: null,
  rightScore: null,
  leftLeader: null,
  rightLeader: null,
  time: '',
  goal: null,
  respawn: '',
  low: null,
  countdown: -1,
  go: false,
};

let powerHudKey = '';
let goalTouched = false;
let toastTimer = 0;
let closeTimer = 0;
let copyResetTimer = 0;

// ---------------------------------------------------------------------------
// Screens
// ---------------------------------------------------------------------------

function setTab(tab) {
  const host = tab === 'host';
  elements.tabHost.classList.toggle('active', host);
  elements.tabJoin.classList.toggle('active', !host);
  elements.tabHost.setAttribute('aria-selected', String(host));
  elements.tabJoin.setAttribute('aria-selected', String(!host));
  elements.panelHost.classList.toggle('hidden', !host);
  elements.panelJoin.classList.toggle('hidden', host);
  if (!host) {
    loadOpenRooms();
    elements.code.focus();
  }
}

function showHomeError(message) {
  elements.homeError.textContent = message || '';
}

let roomsRequest = 0;

function hazardNoteFor(levelId, flyers, mines) {
  if (levelId !== 'thrilling-spine') return '';
  const disabled = [];
  if (!flyers) disabled.push('no flyers');
  if (!mines) disabled.push('no mines');
  return disabled.length ? ` · ${disabled.join(' · ')}` : '';
}

function makeRoomCard(room) {
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'room-card';
  card.setAttribute('aria-label', `Join ${room.hostName}'s ${room.levelName} room ${room.code}`);

  const code = document.createElement('span');
  code.className = 'room-card-code';
  code.textContent = room.code;

  const copy = document.createElement('span');
  copy.className = 'room-card-copy';
  const title = document.createElement('strong');
  title.textContent = `${room.hostName}'s room`;
  const meta = document.createElement('small');
  meta.textContent = `${room.levelName} · First to ${room.goalScore} · ${formatClock(room.matchSeconds)}${hazardNoteFor(room.levelId, room.flyers, room.mines)}`;
  copy.append(title, meta);

  const slots = document.createElement('span');
  slots.className = 'room-card-slots';
  slots.textContent = `${room.players}/${room.maxPlayers}`;

  card.append(code, copy, slots);
  card.addEventListener('click', () => {
    if (state.busy) return;
    elements.code.value = room.code;
    enterRoom('join');
  });
  return card;
}

async function loadOpenRooms() {
  const request = ++roomsRequest;
  elements.joinList.replaceChildren();
  const loading = document.createElement('p');
  loading.className = 'join-empty';
  loading.textContent = 'Looking for open rooms…';
  elements.joinList.append(loading);

  try {
    const response = await fetch('/api/rooms', { cache: 'no-store' });
    if (!response.ok) throw new Error('Room list unavailable');
    const data = await response.json();
    if (request !== roomsRequest) return;
    const rooms = Array.isArray(data.rooms) ? data.rooms : [];
    if (!rooms.length) {
      const empty = document.createElement('p');
      empty.className = 'join-empty';
      empty.textContent = 'No rooms waiting yet. Ask the host for a code, or host one yourself.';
      elements.joinList.replaceChildren(empty);
      return;
    }
    elements.joinList.replaceChildren(...rooms.map(makeRoomCard));
  } catch {
    if (request !== roomsRequest) return;
    const error = document.createElement('p');
    error.className = 'join-empty';
    error.textContent = 'Could not load open rooms. Enter a code instead.';
    elements.joinList.replaceChildren(error);
  }
}

function setBusy(busy) {
  state.busy = busy;
  for (const button of [elements.create, elements.join, elements.solo]) {
    button.disabled = busy;
  }
}

function updatePadStatus(pad) {
  if (!pad) {
    elements.padStatus.classList.add('hidden');
    elements.padStatus.removeAttribute('title');
    elements.padStatus.removeAttribute('aria-label');
    return;
  }
  const label = pad.nintendo ? 'Switch controller connected' : 'Controller connected';
  elements.padStatusText.textContent = label;
  elements.padStatus.title = pad.id || label;
  elements.padStatus.setAttribute('aria-label', label);
  elements.padStatus.classList.remove('hidden');
}

function selectedLevelId() {
  const checked = document.querySelector('input[name="level"]:checked');
  return checked && LEVELS[checked.value] ? checked.value : DEFAULT_LEVEL_ID;
}

function setLevelSelection(levelId) {
  const id = LEVELS[levelId] ? levelId : DEFAULT_LEVEL_ID;
  for (const input of elements.levelInputs) input.checked = input.value === id;
  return id;
}

function updateRoomLevel() {
  const meta = LEVELS[state.levelId] || LEVELS[DEFAULT_LEVEL_ID];
  if (elements.roomLevelName) elements.roomLevelName.textContent = meta.name;
  if (elements.roomLevelNote) {
    const goal = state.goalScore || meta.goalScore;
    const timer = formatClock(state.matchSeconds || MATCH_SECONDS);
    const hazards = hazardNoteFor(state.levelId, state.flyers, state.mines);
    elements.roomLevelNote.textContent = `${meta.short} · First to ${goal} · ${timer} timer${hazards}`;
  }
}

function updateHazardPicker() {
  elements.hazardPicker.classList.toggle('hidden', selectedLevelId() !== 'thrilling-spine');
}

function readMatchSettings() {
  const minutes = Math.round(Number(elements.matchMinutes.value) || MATCH_SECONDS / 60);
  const rules = normalizeMatchSettings(
    {
      goalScore: elements.goal.value,
      matchSeconds: minutes * 60,
      flyers: elements.flyers.checked,
      mines: elements.mines.checked,
    },
    selectedLevelId()
  );
  elements.matchMinutes.value = String(rules.matchSeconds / 60);
  elements.goal.value = String(rules.goalScore);
  return rules;
}

function applyRoomRules(source) {
  const rules = normalizeMatchSettings(source, state.levelId);
  state.goalScore = rules.goalScore;
  state.matchSeconds = rules.matchSeconds;
  state.flyers = rules.flyers;
  state.mines = rules.mines;
}

function ensureGame(levelId = state.levelId) {
  const id = LEVELS[levelId] ? levelId : DEFAULT_LEVEL_ID;
  const settingsMatch =
    state.game?.level?.hazardSettings?.flyers === state.flyers &&
    state.game?.level?.hazardSettings?.mines === state.mines;
  if (state.game?.level?.id === id && settingsMatch) {
    state.game.setAwake(true);
    return state.game;
  }

  state.game?.destroy();
  const level = buildLevel(id, { flyers: state.flyers, mines: state.mines });
  state.game = new Game(elements.canvas, level, gameCallbacks, input);
  state.game.setPlayers(state.players, state.youId);
  state.game.setAwake(true);
  elements.canvas.setAttribute('aria-label', `${level.name} scrolling coin battle course`);
  return state.game;
}

function showHome() {
  elements.viewHome.classList.remove('hidden');
  elements.viewRoom.classList.add('hidden');
  elements.hud.classList.add('hidden');
  elements.matchBar.classList.add('hidden');
  elements.lobbyPanel.classList.add('hidden');
  elements.countdown.classList.add('hidden');
  document.body.classList.remove('touch-active');
  clearPowerHud();
  elements.respawnStatus?.classList.add('hidden');
  audio.stopMusic();
  closeResults();
  clearTimeout(closeTimer);
}

function openRoom() {
  showHomeError('');
  elements.viewHome.classList.add('hidden');
  elements.viewRoom.classList.remove('hidden');
  elements.roomCode.textContent = state.code || '----';
  updateRoomLevel();
  elements.inviteLink.value = state.code ? inviteUrl() : '';
  elements.share.classList.toggle('hidden', typeof navigator.share !== 'function');
  elements.inviteNote.classList.add('hidden');
  showLobby();
  if (state.game) {
    state.game.setAwake(true);
    state.game.resetToLobby();
    state.game.setPlayers(state.players, state.youId);
  }
  renderLobby();
}

function showLobby() {
  elements.lobbyPanel.classList.remove('hidden');
  elements.hud.classList.add('hidden');
  elements.matchBar.classList.add('hidden');
  elements.countdown.classList.add('hidden');
  elements.results.classList.add('hidden');
  document.body.classList.remove('touch-active');
  clearPowerHud();
  elements.respawnStatus?.classList.add('hidden');
  audio.stopMusic();
}

function showMatch() {
  elements.lobbyPanel.classList.add('hidden');
  elements.matchBar.classList.remove('hidden');
  elements.hud.classList.remove('hidden');
  elements.results.classList.add('hidden');
  document.body.classList.add('touch-active');
  clearPowerHud();
  audio.startMusic();
}

function goHome() {
  state.leaving = true;
  if (state.net) {
    state.net.send({ t: 'leave' });
    state.net.close();
    state.net = null;
  }
  if (state.game) {
    state.game.resetToLobby();
    state.game.setAwake(false);
  }
  state.youId = null;
  state.hostId = null;
  state.code = '';
  state.players = [];
  state.phase = 'lobby';
  state.resultsOpen = false;
  state.rematchAsked = false;
  showHome();
  setBusy(false);
  elements.roomCode.textContent = '----';
  elements.slots.innerHTML = '';
  elements.inviteLink.value = '';
  elements.inviteNote.classList.add('hidden');
  clearTimeout(copyResetTimer);
  elements.copy.textContent = 'Copy link';
  try {
    history.replaceState({}, '', location.pathname);
  } catch {
    // ignore
  }
  state.leaving = false;
}

// ---------------------------------------------------------------------------
// Connection
// ---------------------------------------------------------------------------

async function enterRoom(mode, { solo = false } = {}) {
  if (state.busy) return;
  audio.unlock();

  const name = (elements.name.value || '').trim().slice(0, 14) || 'Player';
  elements.name.value = name;
  try {
    localStorage.setItem(NAME_KEY, name);
  } catch {
    // storage can be unavailable; names are optional
  }

  const code = elements.code.value.trim().toUpperCase();
  if (mode === 'join' && code.length !== 4) {
    showHomeError('Enter the 4-letter room code from your host.');
    elements.code.focus();
    return;
  }

  showHomeError('');
  setBusy(true);

  const net = new Net(handlers);
  try {
    const settings = mode === 'create' ? readMatchSettings() : {};
    const joined = await net.connect({
      mode,
      code,
      name,
      level: selectedLevelId(),
      ...settings,
    });
    state.net = net;
    state.youId = joined.youId;
    state.hostId = joined.hostId;
    state.code = joined.code;
    state.levelId = joined.levelId || DEFAULT_LEVEL_ID;
    applyRoomRules(joined);
    state.players = joined.players;
    state.phase = joined.phase;
    state.leaving = false;
    state.resultsOpen = false;
    state.rematchAsked = false;

    ensureGame(state.levelId);
    state.game.setPlayers(joined.players, joined.youId);
    state.game.setAwake(true);
    openRoom();
    setBusy(false);

    if (solo) {
      net.send({ t: 'ready', ready: true });
      net.send({ t: 'start' });
    }
  } catch (error) {
    net.close();
    setBusy(false);
    showHomeError(error.message || 'Could not join a battle.');
  }
}

function handleConnectionLost() {
  if (state.leaving || !state.net) return;
  state.net = null;
  toast('Connection lost. Returning to the menu…');
  clearTimeout(closeTimer);
  closeTimer = setTimeout(() => {
    goHome();
    showHomeError('The connection dropped. Host a new room to play again.');
  }, 1500);
}

// ---------------------------------------------------------------------------
// Network handlers
// ---------------------------------------------------------------------------

const handlers = {
  room(msg) {
    if (!state.youId) return;
    const wasLobby = state.phase === 'lobby';
    state.players = msg.players;
    state.hostId = msg.hostId;
    state.phase = msg.phase;
    if (msg.levelId) state.levelId = msg.levelId;
    applyRoomRules(msg);
    ensureGame(state.levelId);
    updateRoomLevel();
    if (state.game) state.game.setPlayers(msg.players, state.youId);

    if (msg.phase === 'lobby' && !wasLobby) {
      if (state.resultsOpen) closeResults();
      showLobby();
      state.game?.resetToLobby();
    }
    renderLobby();
    if (state.resultsOpen) updateRematchState();
  },

  begin(msg) {
    state.players = msg.players;
    state.phase = 'countdown';
    if (msg.levelId) state.levelId = msg.levelId;
    applyRoomRules(msg);
    ensureGame(state.levelId);
    updateRoomLevel();
    closeResults();
    showMatch();
    hudCache.countdown = -1;
    if (state.game) {
      state.game.setPlayers(msg.players, state.youId);
      state.game.beginMatch(msg);
    }
    renderLobby();
  },

  phase(msg) {
    if (msg.phase === 'playing') {
      state.phase = 'playing';
      state.game?.serverPlaying(msg);
    }
  },

  peer(msg) {
    state.game?.setRemoteState(msg);
  },

  take(msg) {
    state.game?.applyTake(msg);
  },

  grab(msg) {
    state.game?.applyGrab(msg);
  },

  thrown(msg) {
    state.game?.applyThrown(msg);
  },

  grabLost(msg) {
    state.game?.applyGrabLost(msg.id);
  },

  respawn(msg) {
    state.game?.applyRespawn(msg.kind || 'coin', msg.ids || []);
  },

  deny(msg) {
    state.game?.applyDeny(msg.kind, msg.id);
  },

  tick(msg) {
    state.game?.applyScores(msg.scores);
    if (typeof msg.timeLeft === 'number') state.game?.applyTimeLeft(msg.timeLeft);
  },

  over(msg) {
    state.phase = 'over';
    state.players = (msg.results || []).map((player) => ({ ...player, ready: false }));
    if (state.game) {
      // Drop a rival who left mid-match so no ghost runner is left on stage.
      state.game.setPlayers(state.players, state.youId);
      state.game.applyScores(msg.scores);
      state.game.applyOver();
    }
    showResults(msg);
    renderLobby();
  },

  error(msg) {
    toast(msg.message || 'Something went wrong.');
  },

  close() {
    handleConnectionLost();
  },
};

// ---------------------------------------------------------------------------
// Lobby rendering
// ---------------------------------------------------------------------------

function makeSlot(player, index) {
  const slot = document.createElement('div');
  slot.className = player ? 'slot' : 'slot empty';
  if (player) {
    slot.classList.toggle('is-me', player.id === state.youId);
    slot.classList.toggle('is-ready', player.ready);
  }

  const avatar = document.createElement('span');
  avatar.className = 'slot-avatar';
  if (player) {
    avatar.textContent = (player.name || '?').slice(0, 1).toUpperCase();
    avatar.style.setProperty('--dot', player.color);
  } else {
    avatar.textContent = '+';
  }

  const body = document.createElement('div');
  body.className = 'slot-body';

  const name = document.createElement('div');
  name.className = 'slot-name';

  if (player) {
    const label = document.createElement('span');
    label.textContent = player.name;
    name.append(label);

    if (player.id === state.youId) {
      const you = document.createElement('span');
      you.className = 'badge';
      you.textContent = 'you';
      name.append(you);
    }
    if (player.id === state.hostId) {
      const host = document.createElement('span');
      host.className = 'badge host';
      host.textContent = 'host';
      name.append(host);
    }
    if (player.ready) {
      const ready = document.createElement('span');
      ready.className = 'badge ready';
      ready.textContent = 'ready';
      name.append(ready);
    }
  } else {
    const label = document.createElement('span');
    label.textContent = 'Waiting for a rival';
    name.append(label);
  }

  const sub = document.createElement('div');
  sub.className = 'slot-sub';
  if (player) {
    sub.textContent = player.ready ? 'Ready to scramble' : 'Not ready yet';
  } else {
    sub.textContent = index === 0 ? 'Open slot' : 'Send the invite link to fill it';
  }

  body.append(name, sub);
  slot.append(avatar, body);
  return slot;
}

function makeVsMark() {
  const mark = document.createElement('span');
  mark.className = 'vs-mark';
  mark.textContent = 'VS';
  mark.setAttribute('aria-hidden', 'true');
  return mark;
}

function renderLobby() {
  updateRoomLevel();
  const players = [...state.players].sort((a, b) => a.slot - b.slot);
  elements.slots.replaceChildren(
    makeSlot(players[0], 0),
    makeVsMark(),
    makeSlot(players[1], 1)
  );

  const me = players.find((player) => player.id === state.youId);
  elements.ready.disabled = !me || state.phase !== 'lobby';
  elements.ready.textContent = me?.ready ? 'Cancel ready' : "I'm ready";

  const isHost = state.youId === state.hostId;
  const showStart = isHost && state.phase === 'lobby';
  elements.start.classList.toggle('hidden', !showStart);
  const allReady = players.length > 0 && players.every((player) => player.ready);
  elements.start.disabled = !allReady;
  elements.start.textContent = players.length === 1 ? 'Start solo battle' : 'Start battle';

  if (state.phase !== 'lobby') {
    elements.lobbyHint.textContent = '';
    return;
  }
  if (players.length < 2) {
    elements.lobbyHint.textContent =
      'Waiting for a rival. Copy the invite link above and send it to them.';
  } else if (!allReady) {
    elements.lobbyHint.textContent = me?.ready
      ? 'Waiting for your rival to ready up.'
      : "Ready up when you're set. The host starts the battle.";
  } else {
    elements.lobbyHint.textContent = isHost
      ? 'Everyone is ready. Start the battle!'
      : 'Everyone is ready. Waiting for the host to start…';
  }
}

// ---------------------------------------------------------------------------
// HUD
// ---------------------------------------------------------------------------

function formatClock(seconds) {
  const total = Math.max(0, Math.ceil(seconds));
  const minutes = Math.floor(total / 60);
  const secs = total % 60;
  return `${minutes}:${String(secs).padStart(2, '0')}`;
}

function setHudCard(card, nameEl, scoreEl, player, leaders, slotLabel) {
  if (!player) {
    card.classList.add('hidden');
    return;
  }
  card.classList.remove('hidden');
  const key = `${player.id}|${player.name}|${player.color}`;
  const cacheKey = slotLabel === 'left' ? 'leftKey' : 'rightKey';
  if (hudCache[cacheKey] !== key) {
    hudCache[cacheKey] = key;
    nameEl.textContent = player.name;
    nameEl.dataset.you = player.id === state.youId ? 'true' : 'false';
    card.querySelector('.hud-dot').style.setProperty('--dot', player.color);
    hudCache[slotLabel === 'left' ? 'leftScore' : 'rightScore'] = null;
  }
  const scoreKey = slotLabel === 'left' ? 'leftScore' : 'rightScore';
  if (hudCache[scoreKey] !== player.score) {
    hudCache[scoreKey] = player.score;
    scoreEl.textContent = String(player.score);
  }
  const isLeader = leaders.has(player.id);
  const leaderKey = slotLabel === 'left' ? 'leftLeader' : 'rightLeader';
  if (hudCache[leaderKey] !== isLeader) {
    hudCache[leaderKey] = isLeader;
    card.classList.toggle('leading', isLeader);
  }
}

function renderHud(hud) {
  if (hud.mode === 'lobby') return;

  const players = [...hud.players].sort((a, b) => a.slot - b.slot);
  const best = players.length ? Math.max(...players.map((player) => player.score)) : 0;
  const leaders = new Set(
    best > 0 && players.filter((player) => player.score === best).length === 1
      ? players.filter((player) => player.score === best).map((player) => player.id)
      : []
  );

  setHudCard(elements.hudLeft, elements.hudLeftName, elements.hudLeftScore, players[0], leaders, 'left');
  setHudCard(elements.hudRight, elements.hudRightName, elements.hudRightScore, players[1], leaders, 'right');

  const clock = formatClock(hud.timeLeft);
  if (hudCache.time !== clock) {
    hudCache.time = clock;
    elements.hudTime.textContent = clock;
  }
  const low = hud.timeLeft <= 15 && hud.mode !== 'lobby';
  if (hudCache.low !== low) {
    hudCache.low = low;
    elements.hudClock?.classList.toggle('low', low);
  }
  const matchMs = Math.max(1, state.matchSeconds || MATCH_SECONDS) * 1000;
  elements.clockFill.style.width = `${Math.max(0, Math.min(1, hud.timeLeft / matchMs)) * 100}%`;
  const goal = Number(hud.goalScore) || 0;
  if (goal && hudCache.goal !== goal) {
    hudCache.goal = goal;
    elements.hudGoal.textContent = `First to ${goal}`;
  }
  const respawnIn = Math.max(0, Number(hud.respawnIn) || 0);
  const respawnText = respawnIn > 0 ? `Respawning in ${(respawnIn / 1000).toFixed(1)}s` : '';
  if (respawnText !== hudCache.respawn) {
    hudCache.respawn = respawnText;
    elements.respawnStatus.textContent = respawnText;
    elements.respawnStatus.classList.toggle('hidden', !respawnText);
  }
  updatePowerHud(hud.powers || []);

  if (hud.mode === 'countdown' && hud.countdown > 0) {
    elements.countdown.classList.remove('hidden');
    elements.countdown.classList.remove('go');
    if (hudCache.countdown !== hud.countdown) {
      hudCache.countdown = hud.countdown;
      elements.countdownNumber.textContent = String(hud.countdown);
      restartAnimation(elements.countdownNumber);
    }
    hudCache.go = false;
  } else if (hud.go) {
    elements.countdown.classList.remove('hidden');
    elements.countdown.classList.add('go');
    if (!hudCache.go) {
      hudCache.go = true;
      elements.countdownNumber.textContent = 'GO!';
      restartAnimation(elements.countdownNumber);
    }
  } else {
    elements.countdown.classList.add('hidden');
    hudCache.go = false;
    hudCache.countdown = -1;
  }
}

function restartAnimation(element) {
  element.style.animation = 'none';
  void element.offsetWidth;
  element.style.animation = '';
}

function clearPowerHud() {
  powerHudKey = '';
  elements.powerStatus.classList.add('hidden');
  elements.powerStatus.replaceChildren();
}

function updatePowerHud(powers) {
  const key = powers
    .map((power) => `${power.type}:${power.type === 'grab' ? 'held' : Math.ceil(power.remaining / 1000)}`)
    .join('|');
  if (key === powerHudKey) return;
  powerHudKey = key;
  if (!powers.length) {
    clearPowerHud();
    return;
  }

  const chips = powers.map((power) => {
    const chip = document.createElement('span');
    chip.className = 'power-chip';
    chip.style.setProperty('--power-color', power.color || '#ffd75e');

    const dot = document.createElement('span');
    dot.className = 'power-dot';

    const label = document.createElement('span');
    label.textContent = power.label || 'Power';

    if (power.type === 'grab') {
      chip.append(dot, label);
      return chip;
    }

    const time = document.createElement('b');
    time.textContent = `${Math.ceil(power.remaining / 1000)}s`;

    chip.append(dot, label, time);
    return chip;
  });
  elements.powerStatus.replaceChildren(...chips);
  elements.powerStatus.classList.remove('hidden');
}

// ---------------------------------------------------------------------------
// Results
// ---------------------------------------------------------------------------

function showResults(msg) {
  state.resultsOpen = true;
  state.rematchAsked = false;
  const results = msg.results || [];
  const reason = msg.reason || 'time';
  const solo = results.length === 1;
  const winners = new Set(
    msg.winnerIds ||
      (results.length
        ? results.filter((r) => r.score === Math.max(...results.map((x) => x.score))).map((r) => r.id)
        : [])
  );
  const allTied = results.length > 1 && new Set(results.map((r) => r.score)).size === 1;
  const iWon = winners.has(state.youId);
  audio.stopMusic();
  audio.sfx(iWon ? 'win' : 'lose');

  elements.resultsKicker.textContent =
    reason === 'left' ? 'Rival left' : reason === 'goal' ? 'Goal reached' : 'Time!';
  if (reason === 'left') elements.resultsTitle.textContent = 'Rival bailed';
  else if (solo) elements.resultsTitle.textContent = reason === 'goal' ? 'Goal reached' : 'Round complete';
  else if (allTied) elements.resultsTitle.textContent = 'Dead heat!';
  else if (iWon) elements.resultsTitle.textContent = 'You win!';
  else elements.resultsTitle.textContent = 'Rival takes it';

  elements.resultsRows.replaceChildren();
  for (const result of results) {
    const row = document.createElement('div');
    row.className = 'result-row';
    if (!solo && winners.has(result.id)) row.classList.add('winner');

    const dot = document.createElement('span');
    dot.className = 'result-dot';
    dot.style.setProperty('--dot', result.color);

    const name = document.createElement('span');
    name.className = 'result-name';
    const label = document.createElement('span');
    label.textContent = result.name;
    name.append(label);
    if (result.id === state.youId) {
      const you = document.createElement('span');
      you.className = 'you-tag';
      you.textContent = 'you';
      name.append(you);
    }

    if (!solo && winners.has(result.id)) {
      const crown = document.createElement('span');
      crown.className = 'result-crown';
      crown.textContent = '♛';
      crown.setAttribute('aria-label', 'Winner');
      name.append(crown);
    }

    const score = document.createElement('span');
    score.className = 'result-score';
    const coin = document.createElement('span');
    coin.className = 'coin-mini';
    const value = document.createElement('b');
    value.textContent = String(result.score);
    score.append(coin, value);

    row.append(dot, name, score);
    elements.resultsRows.append(row);
  }

  const canRematch = !solo && reason !== 'left';
  elements.rematch.classList.toggle('hidden', !canRematch);
  elements.rematch.disabled = false;
  elements.rematch.textContent = 'Rematch';
  elements.resultsHint.textContent = canRematch
    ? 'Both players ready up to run it back.'
    : reason === 'left'
      ? 'Your rival disconnected. Head back to the menu to host a fresh room.'
      : 'Invite a rival and run it back for a real battle.';

  elements.results.classList.remove('hidden');
  elements.countdown.classList.add('hidden');
  document.body.classList.remove('touch-active');
  clearPowerHud();
}

function updateRematchState() {
  const me = state.players.find((player) => player.id === state.youId);
  const rival = state.players.find((player) => player.id !== state.youId);
  elements.rematch.classList.toggle('hidden', !rival);
  if (!rival) {
    elements.rematch.disabled = true;
    elements.resultsHint.textContent =
      'Your rival disconnected. Head back to the menu to host a fresh room.';
    return;
  }
  if (me?.ready) {
    elements.rematch.disabled = true;
    elements.resultsHint.textContent = 'Waiting for your rival to ready up…';
  } else if (rival.ready) {
    elements.rematch.disabled = false;
    elements.resultsHint.textContent = 'Your rival is ready. Hit rematch to run it back.';
  }
}

function closeResults() {
  state.resultsOpen = false;
  state.rematchAsked = false;
  elements.results.classList.add('hidden');
  elements.rematch.disabled = false;
  elements.rematch.textContent = 'Rematch';
}

// ---------------------------------------------------------------------------
// Toast
// ---------------------------------------------------------------------------

function toast(message) {
  clearTimeout(toastTimer);
  elements.toast.textContent = message;
  elements.toast.classList.remove('hidden');
  toastTimer = setTimeout(() => elements.toast.classList.add('hidden'), 2600);
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function inviteUrl() {
  return `${location.origin}/?room=${state.code}`;
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // The clipboard API can be unavailable on insecure origins; try the old way.
  }
  let field;
  try {
    field = document.createElement('textarea');
    field.value = text;
    field.setAttribute('readonly', '');
    field.style.position = 'fixed';
    field.style.opacity = '0';
    document.body.append(field);
    field.select();
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field?.remove();
  }
}

async function copyInvite() {
  if (!state.code) return;
  const copied = await copyText(inviteUrl());
  if (!copied) {
    elements.inviteLink.focus();
    elements.inviteLink.select();
    toast('Press Ctrl/Cmd+C to copy the invite link.');
    return;
  }
  elements.copy.textContent = 'Copied!';
  clearTimeout(copyResetTimer);
  copyResetTimer = setTimeout(() => {
    elements.copy.textContent = 'Copy link';
  }, 1600);
  toast('Invite link copied — send it to your rival.');
}

async function shareInvite() {
  if (!state.code) return;
  if (typeof navigator.share === 'function') {
    try {
      await navigator.share({
        title: 'Clanker Coin',
        text: `Join my Clanker Coin room ${state.code}`,
        url: inviteUrl(),
      });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
    }
  }
  copyInvite();
}

function toggleReady() {
  const me = state.players.find((player) => player.id === state.youId);
  if (!me || !state.net) return;
  state.net.send({ t: 'ready', ready: !me.ready });
  elements.ready.disabled = true;
}

function startBattle() {
  if (!state.net) return;
  state.net.send({ t: 'start' });
}

function requestRematch() {
  if (!state.net || state.rematchAsked) return;
  state.rematchAsked = true;
  state.net.send({ t: 'ready', ready: true });
  elements.rematch.disabled = true;
  elements.rematch.textContent = 'Ready — waiting…';
  elements.resultsHint.textContent = 'Waiting for your rival to ready up…';
}

function isMobileBrowser() {
  const ua = navigator.userAgent || '';
  const mobileUa = /Android|iPhone|iPad|iPod|Mobile|Windows Phone/i.test(ua);
  const mobileData = navigator.userAgentData?.mobile === true;
  const coarse = typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  const touch = (navigator.maxTouchPoints || 0) > 0;
  return mobileData || mobileUa || (coarse && touch);
}

function bindTouchButton(element, onPress, onRelease) {
  if (!element) return;
  let pointerId = null;
  element.addEventListener('pointerdown', (event) => {
    if (!input.enabled) return;
    event.preventDefault();
    pointerId = event.pointerId;
    try {
      element.setPointerCapture(pointerId);
    } catch {
      // Pointer capture is a nicety; keep the button working without it.
    }
    element.classList.add('pressed');
    onPress();
  });
  const release = (event) => {
    if (pointerId !== null && event.pointerId !== pointerId) return;
    pointerId = null;
    element.classList.remove('pressed');
    onRelease();
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('lostpointercapture', release);
  element.addEventListener('contextmenu', (event) => event.preventDefault());
}

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

elements.tabHost.addEventListener('click', () => setTab('host'));
elements.tabJoin.addEventListener('click', () => setTab('join'));
elements.refreshRooms.addEventListener('click', loadOpenRooms);
elements.create.addEventListener('click', () => enterRoom('create'));
elements.join.addEventListener('click', () => enterRoom('join'));
elements.solo.addEventListener('click', () => enterRoom('create', { solo: true }));
elements.name.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    if (!elements.panelJoin.classList.contains('hidden')) enterRoom('join');
    else enterRoom('create');
  }
});
elements.code.addEventListener('input', () => {
  elements.code.value = elements.code.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
  elements.inviteNote.classList.add('hidden');
  showHomeError('');
});
elements.code.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') {
    event.preventDefault();
    enterRoom('join');
  }
});

elements.copy.addEventListener('click', copyInvite);
elements.share.addEventListener('click', shareInvite);
elements.inviteLink.addEventListener('focus', () => elements.inviteLink.select());
elements.ready.addEventListener('click', toggleReady);
elements.start.addEventListener('click', startBattle);
elements.leave.addEventListener('click', goHome);
elements.leaveMatch.addEventListener('click', goHome);
elements.rematch.addEventListener('click', requestRematch);
elements.exit.addEventListener('click', goHome);

bindTouchButton(elements.touchLeft, () => input.setTouchLeft(true), () => input.setTouchLeft(false));
bindTouchButton(elements.touchRight, () => input.setTouchRight(true), () => input.setTouchRight(false));
bindTouchButton(elements.touchJump, () => input.setTouchJump(true), () => input.setTouchJump(false));
bindTouchButton(elements.touchGrab, () => input.setTouchGrab(true), () => input.setTouchGrab(false));
window.addEventListener('blur', () => {
  for (const element of [elements.touchLeft, elements.touchRight, elements.touchJump, elements.touchGrab]) {
    element?.classList.remove('pressed');
  }
});

elements.sound.addEventListener('click', () => {
  audio.unlock();
  audio.toggleMuted();
  updateSoundButton();
});

elements.help.addEventListener('click', () => {
  if (typeof elements.helpDialog.showModal === 'function') elements.helpDialog.showModal();
  else elements.helpDialog.setAttribute('open', '');
});
elements.helpDialog.addEventListener('click', (event) => {
  if (event.target === elements.helpDialog) elements.helpDialog.close();
});

window.addEventListener('pagehide', () => {
  if (state.net) state.net.send({ t: 'leave' });
});

function updateSoundButton() {
  if (!elements.sound) return;
  elements.sound.textContent = audio.muted ? 'Sound: off' : 'Sound: on';
  elements.sound.setAttribute('aria-pressed', String(audio.muted));
  elements.sound.setAttribute(
    'aria-label',
    audio.muted ? 'Sound is off. Click to enable sound.' : 'Sound is on. Click to mute sound.'
  );
}

// Boot
for (const label of document.querySelectorAll('[data-app-version]')) {
  label.textContent = `v${APP_VERSION}`;
}
updateSoundButton();
elements.matchMinutes.value = String(Math.round(MATCH_SECONDS / 60));

try {
  const savedName = localStorage.getItem(NAME_KEY);
  if (savedName) elements.name.value = savedName.slice(0, 14);
  const savedLevel = localStorage.getItem(LEVEL_KEY);
  if (savedLevel) setLevelSelection(savedLevel);
} catch {
  // ignore
}
elements.goal.value = String(LEVELS[selectedLevelId()].goalScore);
elements.goal.addEventListener('input', () => {
  goalTouched = true;
});

for (const input of elements.levelInputs) {
  input.addEventListener('change', () => {
    if (!input.checked) return;
    if (!goalTouched) elements.goal.value = String(LEVELS[input.value].goalScore);
    updateHazardPicker();
    try {
      localStorage.setItem(LEVEL_KEY, input.value);
    } catch {
      // storage can be unavailable; the choice still applies this session
    }
  });
}
updateHazardPicker();

const params = new URLSearchParams(location.search);
const invite = (params.get('room') || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
if (invite) {
  setTab('join');
  elements.code.value = invite;
  elements.roomCode.textContent = invite;
  elements.inviteCode.textContent = invite;
  elements.inviteNote.classList.remove('hidden');
  if (!elements.name.value) elements.name.focus();
  else elements.join.focus();
}

if (isMobileBrowser()) document.body.classList.add('touch-mode');

window.addEventListener('focus', () => {
  if (!elements.panelJoin.classList.contains('hidden')) loadOpenRooms();
});

showHome();
