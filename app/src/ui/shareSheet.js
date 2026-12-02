/**
 * Pre-Flight Privacy Share Sheet (#shareSheet dialog).
 * Displays live 9:16 card preview, privacy toggles, top-3 place rename inputs,
 * and pre-renders a 1080x1920 PNG File on open so navigator.share({ files }) runs synchronously.
 */

import { esc, n0 } from "../domain/normalize.js";
import { renderCardHtml } from "./cards.js";
import {
  renderCardToBlob,
  shareCard,
  downloadCardPng,
  copyCardPng
} from "../services/export.js";

export function createShareSheet(ctx) {
  const dialog = document.getElementById("shareSheet");
  const closeBtn = document.getElementById("closeShareSheet");
  const previewStage = document.getElementById("sharePreviewStage");
  const hideAddrCheck = document.getElementById("shareHideAddr");
  const hideMoneyCheck = document.getElementById("shareHideMoney");
  const safeZoneCheck = document.getElementById("shareSafeZone");
  const renameListEl = document.getElementById("shareRenameList");
  const shareNativeBtn = document.getElementById("shareNativeBtn");
  const downloadBtn = document.getElementById("shareDownloadBtn");
  const copyBtn = document.getElementById("shareCopyBtn");
  const prevBtn = document.getElementById("sharePrevBtn");
  const nextBtn = document.getElementById("shareNextBtn");
  const countEl = document.getElementById("shareCount");
  const netsEl = document.getElementById("shareNets");

  let activeCardIndex = 0;
  let preRenderedFile = null;
  let preRenderGen = 0;
  let lastFocusedEl = null;

  function syncCheckboxesFromOpts() {
    if (hideAddrCheck) hideAddrCheck.checked = Boolean(ctx.opts.hidePlaces);
    if (hideMoneyCheck) hideMoneyCheck.checked = Boolean(ctx.opts.hideMoney);
    if (safeZoneCheck) safeZoneCheck.checked = Boolean(ctx.opts.showSafe);
  }

  function renderPreview() {
    if (!previewStage) return;
    const card = ctx.cards?.[activeCardIndex] || ctx.cards?.[0] || null;
    if (!card) {
      previewStage.innerHTML = `<p class="note">No card available to preview.</p>`;
      return;
    }
    previewStage.innerHTML = renderCardHtml(card);
    previewStage.classList.toggle("show-safe", Boolean(ctx.opts.showSafe));
    if (countEl) countEl.textContent = `${activeCardIndex + 1} of ${ctx.cards.length}`;
  }

  function move(step) {
    const total = ctx.cards?.length || 0;
    if (!total) return;
    activeCardIndex = (activeCardIndex + step + total) % total;
    renderPreview();
    preRenderPng();
  }

  function renderRenameInputs() {
    if (!renameListEl) return;
    const dests = (ctx.stats?.dests || []).slice(0, 3);
    if (!dests.length) {
      renameListEl.innerHTML = `<p class="note">No frequent place names in this year.</p>`;
      return;
    }
    const disabled = Boolean(ctx.opts.hidePlaces);
    renameListEl.innerHTML = dests.map((d, i) => {
      const rawKey = d.k;
      const defaultSafe = d.safe || d.k;
      const currentVal = ctx.opts.nicknames?.[rawKey] ?? "";
      const inputId = `renamePlace${i}`;
      return `<div class="share-rename-row">`
        + `<label for="${inputId}"><bdi>${esc(defaultSafe)}</bdi> (${esc(n0(d.n))})</label>`
        + `<input type="text" id="${inputId}" class="rename-input" data-place-key="${esc(rawKey)}" maxlength="40" value="${esc(currentVal)}" placeholder="${esc(defaultSafe)}"${disabled ? " disabled" : ""}>`
        + `</div>`;
    }).join("");
  }

  function preRenderPng() {
    const myGen = ++preRenderGen;
    preRenderedFile = null;
    const card = ctx.cards?.[activeCardIndex];
    if (!card) return;
    const filename = `rearview-${ctx.storyYear}-${card.slot + 1}-${card.id.replace(/^k-/, "")}.png`;
    Promise.resolve()
      .then(() => renderCardToBlob(activeCardIndex, ctx))
      .then(blob => {
        if (myGen !== preRenderGen || !blob) return;
        try {
          preRenderedFile = new File([blob], filename, { type: "image/png" });
        } catch {
          preRenderedFile = null;
        }
      })
      .catch(() => {
        if (myGen === preRenderGen) preRenderedFile = null;
      });
  }

  function refresh() {
    syncCheckboxesFromOpts();
    renderPreview();
    if (dialog && dialog.open) {
      preRenderPng();
    }
  }

  function open(cardIndex = ctx.activeIdx || 0) {
    if (!dialog) return;
    const maxIdx = Math.max(0, (ctx.cards?.length || 1) - 1);
    activeCardIndex = Math.max(0, Math.min(maxIdx, Number(cardIndex) || 0));
    lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;

    syncCheckboxesFromOpts();
    renderPreview();
    renderRenameInputs();
    preRenderPng();

    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    if (shareNativeBtn) shareNativeBtn.focus({ preventScroll: true });
  }

  function close() {
    preRenderGen++;
    preRenderedFile = null;
    if (!dialog) return;
    if (typeof dialog.close === "function" && dialog.open) {
      dialog.close();
    } else {
      dialog.removeAttribute("open");
    }
    if (lastFocusedEl && lastFocusedEl.isConnected) {
      lastFocusedEl.focus({ preventScroll: true });
    }
    lastFocusedEl = null;
  }

  const onDialogClick = e => {
    if (e.target === dialog) close();
  };
  const onDialogCancel = () => {
    preRenderGen++;
    preRenderedFile = null;
    if (lastFocusedEl && lastFocusedEl.isConnected) {
      setTimeout(() => lastFocusedEl?.focus({ preventScroll: true }), 0);
    }
  };
  if (dialog) {
    dialog.addEventListener("click", onDialogClick);
    dialog.addEventListener("cancel", onDialogCancel);
  }
  if (closeBtn) closeBtn.addEventListener("click", close);

  const onPrivacyChange = () => {
    ctx.opts.hidePlaces = Boolean(hideAddrCheck?.checked);
    ctx.opts.hideMoney = Boolean(hideMoneyCheck?.checked);
    ctx.opts.showSafe = Boolean(safeZoneCheck?.checked);
    if (typeof ctx.onPrivacyToggle === "function") {
      ctx.onPrivacyToggle();
    } else {
      ctx.renderAll();
    }
    renderPreview();
    renderRenameInputs();
    preRenderPng();
  };

  if (hideAddrCheck) hideAddrCheck.addEventListener("change", onPrivacyChange);
  if (hideMoneyCheck) hideMoneyCheck.addEventListener("change", onPrivacyChange);
  if (safeZoneCheck) safeZoneCheck.addEventListener("change", onPrivacyChange);

  let renameDebounce = 0;
  const onRenameInput = e => {
    const input = e.target.closest("input.rename-input[data-place-key]");
    if (!input) return;
    const key = input.dataset.placeKey;
    const val = input.value.trim();
    if (!ctx.opts.nicknames) ctx.opts.nicknames = Object.create(null);
    if (val) {
      ctx.opts.nicknames[key] = val;
    } else {
      delete ctx.opts.nicknames[key];
    }
    clearTimeout(renameDebounce);
    renameDebounce = setTimeout(() => {
      ctx.renderAll({ keepPlayerIdx: true });
      renderPreview();
      preRenderPng();
    }, 120);
  };
  if (renameListEl) renameListEl.addEventListener("input", onRenameInput);

  // Synchronous Web Share trigger using pre-rendered File when supported
  const onShareNative = () => {
    const card = ctx.cards?.[activeCardIndex];
    const title = `Rearview ${ctx.storyYear}${card ? `: ${card.name}` : ""}`;

    if (
      preRenderedFile &&
      typeof navigator !== "undefined" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function" &&
      navigator.canShare({ files: [preRenderedFile] })
    ) {
      navigator.share({
        files: [preRenderedFile],
        title,
        text: `My ${ctx.storyYear} Rearview ride recap`
      }).then(() => {
        ctx.toast("Card shared.");
      }).catch(err => {
        if (err?.name !== "AbortError") {
          ctx.toast("Share canceled or unavailable. Try Download PNG instead.");
        }
      });
      return;
    }

    if (shareNativeBtn) shareNativeBtn.disabled = true;
    Promise.resolve()
      .then(() => shareCard(activeCardIndex, { ...ctx, preRenderedFile }))
      .then(outcome => {
        ctx.toast(outcome === "shared" ? "Card shared." : "PNG downloaded at 1080 by 1920.");
      })
      .catch(err => {
        if (err?.name !== "AbortError") {
          ctx.toast(err?.message || "Could not share this card.");
        }
      })
      .finally(() => {
        if (shareNativeBtn) shareNativeBtn.disabled = false;
      });
  };

  const onDownload = async () => {
    if (downloadBtn) downloadBtn.disabled = true;
    try {
      await downloadCardPng(activeCardIndex, { ...ctx, preRenderedFile });
      ctx.toast("Saved 1080 by 1920 PNG.");
    } catch (err) {
      ctx.toast(err?.message || "Could not render PNG.");
    } finally {
      if (downloadBtn) downloadBtn.disabled = false;
    }
  };

  const onCopy = async () => {
    if (copyBtn) copyBtn.disabled = true;
    try {
      const ok = await copyCardPng(activeCardIndex, { ...ctx, preRenderedFile });
      ctx.toast(ok ? "Card image copied to clipboard." : "Clipboard image copy is not supported in this browser. Use Download PNG instead.");
    } catch {
      ctx.toast("Could not copy image to clipboard. Use Download PNG instead.");
    } finally {
      if (copyBtn) copyBtn.disabled = false;
    }
  };

  // Post it on: copy (or save) the picture, then open the site in a new tab.
  const NETS = {
    ig: ["Instagram", "https://www.instagram.com/"],
    x: ["X", "https://x.com/compose/post"],
    fb: ["Facebook", "https://www.facebook.com/"],
    li: ["LinkedIn", "https://www.linkedin.com/feed/?shareActive=true"],
    wa: ["WhatsApp", "https://web.whatsapp.com/"],
    th: ["Threads", "https://www.threads.com/"]
  };
  const pasteKey = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent || "") ? "Cmd+V" : "Ctrl+V";
  const onNet = async e => {
    const btn = e.target.closest("button.net[data-net]");
    if (!btn || !NETS[btn.dataset.net]) return;
    const [name, url] = NETS[btn.dataset.net];
    // Open the tab now, while the click still counts, so pop-up blockers let it through.
    const tab = window.open("about:blank", "_blank");
    let msg;
    try {
      if (btn.dataset.net !== "ig" && await copyCardPng(activeCardIndex, { ...ctx, preRenderedFile })) {
        msg = `Copied. In ${name}, start a post and press ${pasteKey}.`;
      } else {
        await downloadCardPng(activeCardIndex, { ...ctx, preRenderedFile });
        msg = btn.dataset.net === "ig"
          ? "Saved. On Instagram, click Create, then pick the file from Downloads."
          : `This browser can't copy pictures, so it saved it. In ${name}, add the file from Downloads.`;
      }
    } catch {
      if (tab) tab.close();
      ctx.toast("Could not make the picture in this browser.");
      return;
    }
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else {
      window.open(url, "_blank", "noopener");
    }
    ctx.toast(msg);
  };

  if (prevBtn) prevBtn.addEventListener("click", () => move(-1));
  if (nextBtn) nextBtn.addEventListener("click", () => move(1));
  if (netsEl) netsEl.addEventListener("click", onNet);
  if (dialog) {
    dialog.addEventListener("keydown", e => {
      if (e.target.closest("input")) return;
      if (e.key === "ArrowLeft") move(-1);
      else if (e.key === "ArrowRight") move(1);
    });
  }
  if (shareNativeBtn) shareNativeBtn.addEventListener("click", onShareNative);
  if (downloadBtn) downloadBtn.addEventListener("click", onDownload);
  if (copyBtn) copyBtn.addEventListener("click", onCopy);

  return {
    open,
    close,
    refresh,
    destroy() {
      clearTimeout(renameDebounce);
      preRenderGen++;
      preRenderedFile = null;
      if (dialog) {
        dialog.removeEventListener("click", onDialogClick);
        dialog.removeEventListener("cancel", onDialogCancel);
      }
      if (closeBtn) closeBtn.removeEventListener("click", close);
      if (hideAddrCheck) hideAddrCheck.removeEventListener("change", onPrivacyChange);
      if (hideMoneyCheck) hideMoneyCheck.removeEventListener("change", onPrivacyChange);
      if (safeZoneCheck) safeZoneCheck.removeEventListener("change", onPrivacyChange);
      if (renameListEl) renameListEl.removeEventListener("input", onRenameInput);
      if (shareNativeBtn) shareNativeBtn.removeEventListener("click", onShareNative);
      if (downloadBtn) downloadBtn.removeEventListener("click", onDownload);
      if (copyBtn) copyBtn.removeEventListener("click", onCopy);
    }
  };
}
