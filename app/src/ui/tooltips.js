/**
 * Accessible, zero-thrash tooltips for charts, heatmap cells, and controls.
 * Supports pointer hover, keyboard focus, touch tap, and Escape dismissal.
 */

export function initTooltips() {
  const tip = document.getElementById("tip");
  if (!tip) return { hide() {}, destroy() {} };

  tip.hidden = true;
  tip.style.left = "0px";
  tip.style.top = "0px";
  tip.style.opacity = "0";

  let activeEl = null;
  let lastText = "";
  let cachedW = 0;
  let cachedH = 0;
  let rafId = 0;
  let pendingX = 0;
  let pendingY = 0;
  let pendingAnchorRect = null;
  let describedEl = null;

  function clearDescribed() {
    if (describedEl) {
      if (describedEl.getAttribute("aria-describedby") === "tip") {
        describedEl.removeAttribute("aria-describedby");
      }
      describedEl = null;
    }
  }

  function hide() {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    clearDescribed();
    activeEl = null;
    pendingAnchorRect = null;
    tip.style.opacity = "0";
    tip.hidden = true;
  }

  function ensureTextAndMeasure(text) {
    if (tip.hidden) {
      tip.hidden = false;
    }
    if (text !== lastText || cachedW === 0) {
      tip.textContent = text;
      lastText = text;
      cachedW = tip.offsetWidth || 160;
      cachedH = tip.offsetHeight || 30;
    }
  }

  function commitPosition() {
    rafId = 0;
    if (!activeEl) return;
    const text = activeEl.getAttribute("data-tip") || "";
    if (!text) {
      hide();
      return;
    }
    ensureTextAndMeasure(text);

    const vw = window.innerWidth || 360;
    const vh = window.innerHeight || 640;
    let x;
    let y;

    if (pendingAnchorRect) {
      const r = pendingAnchorRect;
      x = r.left + r.width / 2 - cachedW / 2;
      y = r.top - cachedH - 10;
      if (y < 8) {
        y = r.bottom + 10;
      }
    } else {
      x = pendingX + 14;
      y = pendingY - cachedH - 12;
      if (y < 8) {
        y = pendingY + 18;
      }
    }

    const clampedX = Math.max(8, Math.min(Math.round(x), Math.max(8, vw - cachedW - 8)));
    const clampedY = Math.max(8, Math.min(Math.round(y), Math.max(8, vh - cachedH - 8)));
    tip.style.transform = `translate3d(${clampedX}px, ${clampedY}px, 0)`;
    tip.style.opacity = "1";
  }

  function schedule() {
    if (!rafId) {
      rafId = requestAnimationFrame(commitPosition);
    }
  }

  function findTipTarget(node) {
    if (!node || typeof node.closest !== "function") return null;
    return node.closest("[data-tip]");
  }

  function onPointerMove(e) {
    if (e.pointerType === "touch") return;
    const el = findTipTarget(e.target);
    if (!el) {
      if (activeEl && !describedEl) hide();
      return;
    }
    const text = el.getAttribute("data-tip");
    if (!text) {
      hide();
      return;
    }
    if (el !== activeEl) {
      clearDescribed();
      activeEl = el;
      if (text !== lastText) {
        cachedW = 0;
        cachedH = 0;
      }
    }
    pendingAnchorRect = null;
    pendingX = e.clientX;
    pendingY = e.clientY;
    schedule();
  }

  function onPointerDown(e) {
    if (e.pointerType !== "touch") return;
    const el = findTipTarget(e.target);
    if (!el) {
      hide();
      return;
    }
    const text = el.getAttribute("data-tip");
    if (!text) {
      hide();
      return;
    }
    if (el === activeEl && !tip.hidden) {
      hide();
      return;
    }
    clearDescribed();
    activeEl = el;
    cachedW = 0;
    cachedH = 0;
    pendingAnchorRect = el.getBoundingClientRect();
    schedule();
  }

  function onFocusIn(e) {
    const el = findTipTarget(e.target);
    if (!el) return;
    const text = el.getAttribute("data-tip");
    if (!text) return;
    clearDescribed();
    activeEl = el;
    describedEl = el;
    el.setAttribute("aria-describedby", "tip");
    cachedW = 0;
    cachedH = 0;
    pendingAnchorRect = el.getBoundingClientRect();
    schedule();
  }

  function onFocusOut(e) {
    if (activeEl && (e.target === activeEl || activeEl.contains(e.target))) {
      hide();
    }
  }

  function onKeyDown(e) {
    if (e.key === "Escape" && !tip.hidden) {
      hide();
    }
  }

  function onDismiss() {
    if (!tip.hidden) hide();
  }

  document.addEventListener("pointermove", onPointerMove, { passive: true });
  document.addEventListener("pointerdown", onPointerDown, { passive: true });
  document.addEventListener("focusin", onFocusIn);
  document.addEventListener("focusout", onFocusOut);
  document.addEventListener("keydown", onKeyDown);
  window.addEventListener("scroll", onDismiss, { capture: true, passive: true });
  window.addEventListener("resize", onDismiss, { passive: true });
  window.addEventListener("blur", onDismiss);

  return {
    hide,
    destroy() {
      hide();
      document.removeEventListener("pointermove", onPointerMove);
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onDismiss, { capture: true });
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("blur", onDismiss);
    }
  };
}
