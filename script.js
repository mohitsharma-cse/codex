const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const overlay = document.getElementById("overlay");
const overlayTitle = document.getElementById("overlayTitle");
const overlayMessage = document.getElementById("overlayMessage");
const startButton = document.getElementById("startButton");
const scoreValue = document.getElementById("scoreValue");
const bestScoreValue = document.getElementById("bestScoreValue");
const muteButton = document.getElementById("muteButton");

const ASSET_PATHS = {
  background: "assets/images/background.svg",
  bird: "assets/images/bird.svg",
  pipe: "assets/images/pipe.svg",
  ground: "assets/images/ground.svg"
};

const GAME = {
  width: canvas.width,
  height: canvas.height,
  gravity: 0.42,
  flapVelocity: -7.2,
  pipeGap: 180,
  pipeSpeed: 2.8,
  pipeWidth: 94,
  pipeInterval: 1700,
  groundHeight: 118
};

const state = {
  mode: "ready",
  score: 0,
  bestScore: Number(localStorage.getItem("flapi-burd-best") || 0),
  muted: false,
  bird: null,
  pipes: [],
  lastFrameTime: 0,
  lastPipeTime: 0,
  groundOffset: 0,
  audioContext: null,
  assets: {}
};

bestScoreValue.textContent = String(state.bestScore);

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.src = src;
    image.onload = () => resolve(image);
    image.onerror = reject;
  });
}

async function loadAssets() {
  const entries = await Promise.all(
    Object.entries(ASSET_PATHS).map(async ([key, path]) => [key, await loadImage(path)])
  );

  state.assets = Object.fromEntries(entries);
}

function resetBird() {
  state.bird = {
    x: 120,
    y: GAME.height * 0.42,
    width: 68,
    height: 52,
    velocity: 0,
    rotation: 0
  };
}

function resetGame() {
  state.score = 0;
  state.pipes = [];
  state.lastPipeTime = 0;
  state.groundOffset = 0;
  scoreValue.textContent = "0";
  resetBird();
}

function showOverlay(title, message, buttonLabel) {
  overlayTitle.textContent = title;
  overlayMessage.textContent = message;
  startButton.textContent = buttonLabel;
  overlay.classList.remove("hidden");
}

function hideOverlay() {
  overlay.classList.add("hidden");
}

function ensureAudioContext() {
  if (!state.audioContext) {
    state.audioContext = new window.AudioContext();
  }

  if (state.audioContext.state === "suspended") {
    state.audioContext.resume();
  }
}

function playTone({ frequency, duration, type = "sine", gain = 0.07, slideTo }) {
  if (state.muted) {
    return;
  }

  ensureAudioContext();
  const now = state.audioContext.currentTime;
  const oscillator = state.audioContext.createOscillator();
  const envelope = state.audioContext.createGain();

  oscillator.type = type;
  oscillator.frequency.setValueAtTime(frequency, now);
  if (slideTo) {
    oscillator.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
  }

  envelope.gain.setValueAtTime(0.0001, now);
  envelope.gain.exponentialRampToValueAtTime(gain, now + 0.02);
  envelope.gain.exponentialRampToValueAtTime(0.0001, now + duration);

  oscillator.connect(envelope);
  envelope.connect(state.audioContext.destination);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
}

function playFlapSound() {
  playTone({ frequency: 520, duration: 0.12, type: "square", gain: 0.05, slideTo: 700 });
}

function playScoreSound() {
  playTone({ frequency: 760, duration: 0.08, type: "triangle", gain: 0.06, slideTo: 960 });
}

function playHitSound() {
  playTone({ frequency: 220, duration: 0.18, type: "sawtooth", gain: 0.08, slideTo: 90 });
}

function playGameOverSound() {
  playTone({ frequency: 360, duration: 0.16, type: "triangle", gain: 0.07, slideTo: 250 });
  window.setTimeout(() => {
    playTone({ frequency: 260, duration: 0.22, type: "triangle", gain: 0.08, slideTo: 120 });
  }, 110);
}

function startGame() {
  resetGame();
  state.mode = "playing";
  state.lastFrameTime = 0;
  state.lastPipeTime = 0;
  hideOverlay();
  requestAnimationFrame(gameLoop);
}

function endGame() {
  if (state.mode !== "playing") {
    return;
  }

  state.mode = "gameover";
  playHitSound();
  window.setTimeout(playGameOverSound, 120);

  if (state.score > state.bestScore) {
    state.bestScore = state.score;
    localStorage.setItem("flapi-burd-best", String(state.bestScore));
    bestScoreValue.textContent = String(state.bestScore);
  }

  showOverlay(
    "Game Over",
    `You scored ${state.score}. Press restart or hit R to fly again.`,
    "Restart Game"
  );
}

function spawnPipe() {
  const minTop = 90;
  const maxTop = GAME.height - GAME.groundHeight - GAME.pipeGap - 150;
  const topHeight = Math.random() * (maxTop - minTop) + minTop;

  state.pipes.push({
    x: GAME.width + 24,
    topHeight,
    scored: false
  });
}

function flap() {
  if (state.mode === "ready") {
    startGame();
  }

  if (state.mode !== "playing") {
    return;
  }

  state.bird.velocity = GAME.flapVelocity;
  playFlapSound();
}

function update(deltaMs, nowMs) {
  const bird = state.bird;
  const delta = deltaMs / 16.6667;

  bird.velocity += GAME.gravity * delta;
  bird.y += bird.velocity * delta;
  bird.rotation = Math.max(-0.55, Math.min(1.2, bird.velocity * 0.08));

  state.groundOffset = (state.groundOffset + GAME.pipeSpeed * delta) % GAME.width;

  if (state.lastPipeTime === 0 || nowMs - state.lastPipeTime > GAME.pipeInterval) {
    spawnPipe();
    state.lastPipeTime = nowMs;
  }

  for (const pipe of state.pipes) {
    pipe.x -= GAME.pipeSpeed * delta;

    if (!pipe.scored && pipe.x + GAME.pipeWidth < bird.x) {
      pipe.scored = true;
      state.score += 1;
      scoreValue.textContent = String(state.score);
      playScoreSound();
    }
  }

  state.pipes = state.pipes.filter((pipe) => pipe.x + GAME.pipeWidth > -20);

  const hitGround = bird.y + bird.height / 2 >= GAME.height - GAME.groundHeight;
  const hitCeiling = bird.y - bird.height / 2 <= 0;

  if (hitGround || hitCeiling || collidesWithPipe()) {
    endGame();
  }
}

function collidesWithPipe() {
  const bird = state.bird;
  const birdLeft = bird.x - bird.width / 2 + 8;
  const birdRight = bird.x + bird.width / 2 - 12;
  const birdTop = bird.y - bird.height / 2 + 8;
  const birdBottom = bird.y + bird.height / 2 - 8;

  return state.pipes.some((pipe) => {
    const pipeLeft = pipe.x;
    const pipeRight = pipe.x + GAME.pipeWidth;
    const gapTop = pipe.topHeight;
    const gapBottom = pipe.topHeight + GAME.pipeGap;

    const overlapsHorizontally = birdRight > pipeLeft && birdLeft < pipeRight;
    const hitsTop = birdTop < gapTop;
    const hitsBottom = birdBottom > gapBottom;

    return overlapsHorizontally && (hitsTop || hitsBottom);
  });
}

function drawBackground() {
  const background = state.assets.background;
  ctx.drawImage(background, 0, 0, GAME.width, GAME.height);
}

function drawPipes() {
  const pipeImage = state.assets.pipe;

  for (const pipe of state.pipes) {
    const bottomY = pipe.topHeight + GAME.pipeGap;
    const bottomHeight = GAME.height - GAME.groundHeight - bottomY;

    ctx.save();
    ctx.translate(pipe.x + GAME.pipeWidth / 2, pipe.topHeight / 2);
    ctx.scale(1, -1);
    ctx.drawImage(
      pipeImage,
      -GAME.pipeWidth / 2,
      -pipe.topHeight / 2,
      GAME.pipeWidth,
      pipe.topHeight
    );
    ctx.restore();

    ctx.drawImage(pipeImage, pipe.x, bottomY, GAME.pipeWidth, bottomHeight);
  }
}

function drawGround() {
  const ground = state.assets.ground;
  const y = GAME.height - GAME.groundHeight;
  ctx.drawImage(ground, -state.groundOffset, y, GAME.width, GAME.groundHeight);
  ctx.drawImage(ground, GAME.width - state.groundOffset, y, GAME.width, GAME.groundHeight);
}

function drawBird() {
  const bird = state.bird;
  const birdImage = state.assets.bird;

  ctx.save();
  ctx.translate(bird.x, bird.y);
  ctx.rotate(bird.rotation);
  ctx.drawImage(
    birdImage,
    -bird.width / 2,
    -bird.height / 2,
    bird.width,
    bird.height
  );
  ctx.restore();
}

function drawScoreInCanvas() {
  ctx.save();
  ctx.fillStyle = "rgba(255, 255, 255, 0.92)";
  ctx.strokeStyle = "rgba(19, 49, 74, 0.26)";
  ctx.lineWidth = 6;
  ctx.font = '700 52px "Trebuchet MS", "Gill Sans", "Segoe UI", sans-serif';
  ctx.textAlign = "center";
  ctx.strokeText(String(state.score), GAME.width / 2, 90);
  ctx.fillText(String(state.score), GAME.width / 2, 90);
  ctx.restore();
}

function render() {
  ctx.clearRect(0, 0, GAME.width, GAME.height);
  drawBackground();
  drawPipes();
  drawGround();
  drawBird();
  drawScoreInCanvas();
}

function gameLoop(timestamp) {
  if (state.mode !== "playing") {
    render();
    return;
  }

  const deltaMs = state.lastFrameTime ? timestamp - state.lastFrameTime : 16.6667;
  state.lastFrameTime = timestamp;

  update(deltaMs, timestamp);
  render();

  if (state.mode === "playing") {
    requestAnimationFrame(gameLoop);
  }
}

function updateMuteButton() {
  muteButton.textContent = state.muted ? "Sound: Off" : "Sound: On";
  muteButton.setAttribute("aria-pressed", String(state.muted));
}

function handlePrimaryInput(event) {
  if (event.type === "keydown") {
    const key = event.key.toLowerCase();
    if (key === "r" && state.mode === "gameover") {
      startGame();
      return;
    }

    if (key !== " " && key !== "arrowup") {
      return;
    }

    event.preventDefault();
  }

  flap();
}

startButton.addEventListener("click", () => {
  ensureAudioContext();
  startGame();
});

muteButton.addEventListener("click", () => {
  state.muted = !state.muted;
  updateMuteButton();
});

window.addEventListener("keydown", handlePrimaryInput);
canvas.addEventListener("pointerdown", handlePrimaryInput);

loadAssets()
  .then(() => {
    resetGame();
    render();
    showOverlay(
      "Ready to fly?",
      "Dodge the pipes, collect points, and keep Burd in the air.",
      "Start Game"
    );
    updateMuteButton();
  })
  .catch((error) => {
    console.error("Failed to load game assets.", error);
    showOverlay(
      "Asset Error",
      "The placeholder game assets could not be loaded. Please check the files and refresh.",
      "Reload"
    );
    startButton.addEventListener("click", () => window.location.reload(), { once: true });
  });
