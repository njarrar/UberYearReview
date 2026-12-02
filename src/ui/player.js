/**
 * Interactive 9:16 story player with directional transitions, content-aware dwell,
 * GPU scaleX progress bar scrubbing, touch swipe, VoiceOver-safe clicks, and Guess Game.
 */

import { esc, n0 } from "../domain/normalize.js";
import { renderCardHtml } from "./cards.js";

const SWIPE_THRESHOLD_PX = 45;
const HOLD_DELAY_MS = 200;

/**
 * Generates 3 strictly unique quiz options where the true count `n` is randomized
 * across all 3 positions (not always the median) and never repeats.
 * @param {number} n
 * @returns {number[]}
 */
function buildQuizOptions(n) {
  const safeN = Math.max(6, Math.round(n));
  const patterns = [
    [Math.max(1, Math.round(safeN * 0.62)), safeN, Math.round(safeN * 1.42)],
    [safeN, Math.round(safeN * 1.3), Math.round(safeN * 1.72)],
    [Math.max(1, Math.round(safeN * 0.44)), Math.max(2, Math.round(safeN * 0.74)), safeN]
  ];
  const base = patterns[Math.floor(Math.random() * patterns.length)];
  const unique = new Set([safeN]);
  for (const cand of base) {
    let v = Math.max(1, Math.round(cand));
    let guard = 0;
    while (unique.has(v) && guard < 20) {
      v += guard % 2 === 0 ? 1 : 2;
      guard++;
    }
    unique.add(v);
  }
  while (unique.size < 3) {
    unique.add(safeN + unique.size * 3);
  }
  const arr = [...unique].slice(0, 3);
  // Fisher-Yates shuffle
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function createPlayer(ctx) {
  const playerEl = document.getElementById("player");
  const stageEl = document.getElementById("stage");
  const pbarEl = document.getElementById("pbar");
  const quizEl = document.getElementById("quiz");
  const prevBtn = document.getElementById("prev");
  const nextBtn = document.getElementById("next");
  const pauseBtn = document.getElementById("pauseBtn");
  const countEl = document.getElementById("count");
  const pileMetaEl = document.getElementById("pileCarouselMeta");

  const calmMq = typeof window !== "undefined" && typeof window.matchMedia === "function"
    ? window.matchMedia("(prefers-reduced-motion: reduce)")
    : { matches: false };

  let cards = [];
  let idx = 0;
  let userPaused = false;
  let inView = true;
  let activePtr = null;
  let ptrStartX = 0;
  let ptrStartY = 0;
  let holdTimer = 0;
  let wasHeld = false;
  let swiped = false;
  let quizTimer = 0;
  let countRaf = 0;
  let transitionTimer = 0;
  const guessed = new Set();

  function syncPauseClass() {
    if (!playerEl) return;
    const effectivelyPaused = userPaused || !inView;
    playerEl.classList.toggle("paused", effectivelyPaused);
    if (pauseBtn) {
      pauseBtn.setAttribute("aria-pressed", userPaused ? "true" : "false");
      pauseBtn.textContent = userPaused ? "Play" : "Pause";
    }
  }

  function clearTimers() {
    if (quizTimer) {
      clearTimeout(quizTimer);
      quizTimer = 0;
    }
    if (countRaf) {
      cancelAnimationFrame(countRaf);
      countRaf = 0;
    }
    if (transitionTimer) {
      clearTimeout(transitionTimer);
      transitionTimer = 0;
    }
  }

  function clearHold() {
    if (holdTimer) {
      clearTimeout(holdTimer);
      holdTimer = 0;
    }
    if (playerEl) playerEl.classList.remove("held");
  }

  function updateMeta() {
    const card = cards[idx];
    if (!card) {
      if (countEl) countEl.textContent = "";
      return;
    }
    const label = `${idx + 1} of ${cards.length}: ${card.name}`;
    if (countEl) countEl.textContent = label;
    if (pileMetaEl) pileMetaEl.textContent = `Swipe all ${cards.length} cards (${idx + 1} / ${cards.length})`;

    document.querySelectorAll("#pileGrid .snap").forEach(node => {
      const isNow = Number(node.dataset.i) === idx;
      node.classList.toggle("now", isNow);
      node.setAttribute("aria-pressed", isNow ? "true" : "false");
    });

    ctx.activeIdx = idx;
    if (typeof ctx.onCardChange === "function") {
      ctx.onCardChange(idx, card);
    }
  }

  function renderProgressBars(mode) {
    if (!pbarEl) return;
    const activeCard = cards[idx];
    const dwellMs = activeCard?.dwellMs || 7000;
    pbarEl.style.setProperty("--dur", `${dwellMs}ms`);

    pbarEl.innerHTML = cards.map((c, j) => {
      let stateCls = "";
      if (j < idx || (j === idx && calmMq.matches && mode === "run")) {
        stateCls = "done";
      } else if (j === idx && mode === "run") {
        stateCls = "run";
      }
      const isCurrent = j === idx;
      return `<button type="button" class="pseg ${stateCls}" data-idx="${j}" style="--dur:${c.dwellMs || 7000}ms" aria-label="${esc(`Go to card ${j + 1} of ${cards.length}: ${c.name}`)}" aria-current="${isCurrent ? "step" : "false"}"><b></b></button>`;
    }).join("");
  }

  function startCardMotion(cardEl) {
    if (!cardEl) return;
    requestAnimationFrame(() => {
      if (cardEl.isConnected) cardEl.classList.add("play");
    });
    const counter = cardEl.querySelector("[data-count]");
    if (counter && !calmMq.matches) {
      const target = Number(counter.dataset.count);
      if (Number.isFinite(target) && target > 0) {
        const t0 = performance.now();
        const tick = now => {
          const k = Math.min(1, (now - t0) / 1000);
          counter.textContent = n0(target * (1 - (1 - k) ** 3));
          if (k < 1) {
            countRaf = requestAnimationFrame(tick);
          } else {
            countRaf = 0;
            counter.textContent = n0(target);
          }
        };
        countRaf = requestAnimationFrame(tick);
      }
    }
  }

  function shouldAskQuiz(card) {
    if (!card || card.id !== "k-punch") return false;
    if (ctx.isSample) return false;
    const rides = ctx.stats?.rides || 0;
    if (rides < 6) return false;
    return !guessed.has(ctx.storyYear);
  }

  function openQuiz(cardEl) {
    if (!quizEl) return;
    const year = ctx.storyYear;
    const actualRides = ctx.stats?.rides || 0;
    const options = buildQuizOptions(actualRides);

    quizEl.innerHTML = `<p class="q">Quick, before you look. How many rides did you take in ${esc(year)}?</p>`
      + `<div class="opts">${options.map(v => `<button type="button" data-v="${v}">${esc(n0(v))}</button>`).join("")}</div>`
      + `<p class="verdict" aria-live="polite"></p>`
      + `<button class="skip" type="button">Skip the guess</button>`;
    quizEl.hidden = false;

    const focusWasInsidePlayer = Boolean(
      playerEl && document.activeElement && playerEl.contains(document.activeElement)
    );
    if (focusWasInsidePlayer) {
      const firstBtn = quizEl.querySelector("button");
      if (firstBtn) firstBtn.focus({ preventScroll: true });
    }

    let answered = false;

    quizEl.onclick = e => {
      const btn = e.target.closest("button");
      if (!btn || answered) return;
      answered = true;
      guessed.add(year);

      // Immediately disable ALL quiz buttons, including Skip, to prevent double triggers
      quizEl.querySelectorAll("button").forEach(b => {
        b.disabled = true;
      });

      const finishQuiz = (guessVal) => {
        quizTimer = 0;
        quizEl.hidden = true;
        if (guessVal !== null && ctx.guessMap) {
          ctx.guessMap.set(year, guessVal);
        }
        if (typeof ctx.onQuizResolved === "function") {
          ctx.onQuizResolved(year, guessVal);
        }
        // Re-render current card DOM so Card 2 shows the "You guessed X" badge immediately
        const freshCard = cards[idx];
        if (stageEl && freshCard) {
          stageEl.innerHTML = renderCardHtml(freshCard);
          const freshEl = stageEl.firstElementChild;
          renderProgressBars("run");
          startCardMotion(freshEl);
        } else {
          renderProgressBars("run");
          startCardMotion(cardEl);
        }
      };

      if (btn.classList.contains("skip")) {
        finishQuiz(null);
        return;
      }

      const chosen = Number(btn.dataset.v);
      quizEl.querySelectorAll("[data-v]").forEach(x => {
        const val = Number(x.dataset.v);
        x.classList.add(val === actualRides ? "right" : "wrong");
      });

      const verdictEl = quizEl.querySelector(".verdict");
      if (verdictEl) {
        if (chosen === actualRides) {
          verdictEl.textContent = "Spot on. You know yourself.";
        } else if (chosen < actualRides) {
          verdictEl.textContent = `More than that. ${n0(actualRides)} rides.`;
        } else {
          verdictEl.textContent = `Not that many. ${n0(actualRides)} rides.`;
        }
      }

      quizTimer = setTimeout(() => finishQuiz(chosen), 1500);
    };
  }

  function show(nextIndex, dir = 0, play = true, manual = false) {
    if (!cards.length) {
      clearTimers();
      if (stageEl) stageEl.innerHTML = `<div class="card-empty"><p class="lede">No completed rides in ${esc(ctx.storyYear)}.</p></div>`;
      if (pbarEl) pbarEl.innerHTML = "";
      if (quizEl) quizEl.hidden = true;
      if (countEl) countEl.textContent = "";
      return;
    }

    clearTimers();
    idx = Math.max(0, Math.min(cards.length - 1, nextIndex));
    const card = cards[idx];

    if (stageEl) {
      stageEl.innerHTML = renderCardHtml(card);
      const cardEl = stageEl.firstElementChild;
      if (cardEl && dir !== 0 && !calmMq.matches) {
        const enterCls = dir > 0 ? "enter-next" : "enter-prev";
        cardEl.classList.add(enterCls);
        transitionTimer = setTimeout(() => {
          transitionTimer = 0;
          if (cardEl.isConnected) cardEl.classList.remove(enterCls);
        }, 230);
      }

      updateMeta();

      if (manual && typeof ctx.announce === "function") {
        ctx.announce(`Card ${idx + 1} of ${cards.length}: ${card.name}`);
      }

      if (shouldAskQuiz(card)) {
        renderProgressBars("wait");
        openQuiz(cardEl);
        return;
      }

      if (quizEl) quizEl.hidden = true;
      renderProgressBars(play ? "run" : "wait");
      if (play) {
        startCardMotion(cardEl);
      }
    }
  }

  function next(manual = false) {
    if (idx < cards.length - 1) {
      show(idx + 1, 1, true, manual);
    }
  }

  function prev(manual = false) {
    if (idx > 0) {
      show(idx - 1, -1, true, manual);
    }
  }

  function setPaused(paused) {
    userPaused = Boolean(paused);
    syncPauseClass();
    if (typeof ctx.announce === "function") {
      ctx.announce(userPaused ? "Story paused" : "Story playing");
    }
  }

  function clearQuiz() {
    clearTimers();
    guessed.clear();
    if (ctx.guessMap) ctx.guessMap.clear();
    if (quizEl) {
      quizEl.hidden = true;
      quizEl.innerHTML = "";
    }
  }

  function setCards(nextCards, resetIdx = false) {
    cards = Array.isArray(nextCards) ? nextCards : [];
    const targetIdx = resetIdx ? 0 : Math.min(idx, Math.max(0, cards.length - 1));
    show(targetIdx, 0, true, false);
  }

  // ---------- Event Handlers ----------
  const onPbarAnimationEnd = e => {
    if (e.target && e.target.closest && e.target.closest(".pseg.run")) {
      if (inView && !userPaused && (!quizEl || quizEl.hidden)) {
        next(false);
      }
    }
  };

  const onPbarClick = e => {
    const seg = e.target.closest(".pseg[data-idx]");
    if (!seg) return;
    e.stopPropagation();
    const target = Number(seg.dataset.idx);
    if (Number.isFinite(target)) {
      show(target, target >= idx ? 1 : -1, true, true);
    }
  };

  const onNextClick = () => {
    if (wasHeld || swiped) {
      wasHeld = false;
      swiped = false;
      return;
    }
    next(true);
  };

  const onPrevClick = () => {
    if (wasHeld || swiped) {
      wasHeld = false;
      swiped = false;
      return;
    }
    prev(true);
  };

  const onPointerDown = e => {
    if (e.target.closest(".quiz") || e.target.closest(".pbar")) return;
    if (activePtr !== null || !e.isPrimary) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;

    activePtr = e.pointerId;
    ptrStartX = e.clientX;
    ptrStartY = e.clientY;
    wasHeld = false;
    swiped = false;

    holdTimer = setTimeout(() => {
      holdTimer = 0;
      wasHeld = true;
      if (playerEl) playerEl.classList.add("held");
    }, HOLD_DELAY_MS);
  };

  const onPointerMove = e => {
    if (e.pointerId !== activePtr) return;
    const dx = e.clientX - ptrStartX;
    const dy = e.clientY - ptrStartY;
    if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
      clearHold();
    }
  };

  const onPointerEnd = e => {
    if (e.pointerId !== activePtr) return;
    const dx = e.clientX - ptrStartX;
    const dy = e.clientY - ptrStartY;
    activePtr = null;
    clearHold();

    if (e.type === "pointerup" && Math.abs(dx) > SWIPE_THRESHOLD_PX && Math.abs(dx) > Math.abs(dy) * 1.2) {
      swiped = true;
      wasHeld = false;
      if (dx < 0) next(true);
      else prev(true);
      setTimeout(() => { swiped = false; }, 80);
      return;
    }

    if (wasHeld) {
      setTimeout(() => { wasHeld = false; }, 80);
    }
  };

  const onPlayerKeyDown = e => {
    if (e.target.closest(".quiz")) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      next(true);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      prev(true);
    } else if (e.key === " ") {
      // Allow buttons inside player (like pbar segments) to handle their own Space unless focus is on player itself
      if (e.target === playerEl || e.target === prevBtn || e.target === nextBtn) {
        e.preventDefault();
        setPaused(!userPaused);
      }
    }
  };

  const onPauseClick = () => {
    setPaused(!userPaused);
  };

  if (pbarEl) {
    pbarEl.addEventListener("animationend", onPbarAnimationEnd);
    pbarEl.addEventListener("click", onPbarClick);
  }
  if (nextBtn) nextBtn.addEventListener("click", onNextClick);
  if (prevBtn) prevBtn.addEventListener("click", onPrevClick);
  if (pauseBtn) pauseBtn.addEventListener("click", onPauseClick);

  if (playerEl) {
    playerEl.addEventListener("pointerdown", onPointerDown);
    playerEl.addEventListener("pointermove", onPointerMove);
    playerEl.addEventListener("pointerup", onPointerEnd);
    playerEl.addEventListener("pointercancel", onPointerEnd);
    playerEl.addEventListener("pointerleave", onPointerEnd);
    playerEl.addEventListener("keydown", onPlayerKeyDown);
  }

  let io = null;
  if (playerEl && typeof IntersectionObserver === "function") {
    io = new IntersectionObserver(
      entries => {
        const entry = entries[0];
        if (!entry) return;
        inView = entry.isIntersecting;
        syncPauseClass();
      },
      { threshold: 0.45 }
    );
    io.observe(playerEl);
  }

  syncPauseClass();

  return {
    setCards,
    show: (i, dir = 0, play = true) => show(i, dir, play, true),
    setPaused,
    clearQuiz,
    getIndex: () => idx,
    destroy() {
      clearTimers();
      clearHold();
      if (io) io.disconnect();
      if (pbarEl) {
        pbarEl.removeEventListener("animationend", onPbarAnimationEnd);
        pbarEl.removeEventListener("click", onPbarClick);
      }
      if (nextBtn) nextBtn.removeEventListener("click", onNextClick);
      if (prevBtn) prevBtn.removeEventListener("click", onPrevClick);
      if (pauseBtn) pauseBtn.removeEventListener("click", onPauseClick);
      if (playerEl) {
        playerEl.removeEventListener("pointerdown", onPointerDown);
        playerEl.removeEventListener("pointermove", onPointerMove);
        playerEl.removeEventListener("pointerup", onPointerEnd);
        playerEl.removeEventListener("pointercancel", onPointerEnd);
        playerEl.removeEventListener("pointerleave", onPointerEnd);
        playerEl.removeEventListener("keydown", onPlayerKeyDown);
      }
    }
  };
}
