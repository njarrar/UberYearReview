/**
 * Unified Import Drawer controller (#importDrawer dialog), inline import panel sync,
 * in-app WebView warning banner, 48h calendar reminder, and Gmail Search Filter helper.
 */

import { GMAIL_QUERY } from "../domain/receipts/sender.js";
import { preloadGis, isInAppWebView } from "../services/gmail.js";
import { downloadIcsReminder } from "../services/export.js";

async function copyText(str) {
  if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
    await navigator.clipboard.writeText(str);
    return true;
  }
  const ta = document.createElement("textarea");
  ta.value = str;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export function createImportDrawer(ctx) {
  const dialog = document.getElementById("importDrawer");
  const closeBtn = document.getElementById("closeImportDrawer");
  const pickFileDrawerBtn = document.getElementById("drawerPickFile");
  const pickFileInlineBtn = document.getElementById("pickFileInline");
  const fileInput = document.getElementById("file");
  const icsDrawerBtn = document.getElementById("drawerIcsBtn");
  const icsInlineBtn = document.getElementById("icsInlineBtn");
  const copyFilterBtn = document.getElementById("drawerCopyFilter");
  const mergeToggle = document.getElementById("drawerMergeToggle");
  const drawerStatus = document.getElementById("drawerStatus");
  const inlineStatus = document.getElementById("status");
  const resumeBtn = document.getElementById("importResumeBtn");

  const drawerGmailBtn = document.getElementById("drawerGmailBtn");
  const inlineGmailBtn = document.getElementById("gmailInlineBtn");
  const drawerGmailStop = document.getElementById("drawerGmailStop");
  const inlineGmailStop = document.getElementById("gmailStop");
  const drawerGprog = document.getElementById("drawerGprog");
  const inlineGprog = document.getElementById("gprog");
  const drawerGstatus = document.getElementById("drawerGstatus");
  const inlineGstatus = document.getElementById("gstatus");

  const gpill = document.getElementById("gpill");
  const gpillDismiss = document.getElementById("gpillDismiss");

  const webviewBanner = document.getElementById("webviewBanner");
  const copyUrlBtn = document.getElementById("copyUrlBtn");

  let savedCheckpoint = null;
  let lastFocusedEl = null;
  let pillAutoHideTimer = 0;

  // Detect embedded in-app WebViews (Instagram, TikTok, WhatsApp, etc.)
  if (webviewBanner && isInAppWebView()) {
    webviewBanner.hidden = false;
  }

  const onCopyUrl = async () => {
    try {
      const ok = await copyText(window.location.href);
      ctx.toast(ok ? "Link copied. Paste it into Safari or Chrome." : "Copy the URL from your browser bar.");
    } catch {
      ctx.toast("Copy the URL from your browser bar.");
    }
  };
  if (copyUrlBtn) copyUrlBtn.addEventListener("click", onCopyUrl);

  function open() {
    if (!dialog) return;
    lastFocusedEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (typeof dialog.showModal === "function") {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute("open", "");
    }
    const focusTarget = dialog.querySelector("#drawerPickFile") || closeBtn;
    if (focusTarget) focusTarget.focus({ preventScroll: true });
  }

  function close() {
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
    if (lastFocusedEl && lastFocusedEl.isConnected) {
      setTimeout(() => lastFocusedEl?.focus({ preventScroll: true }), 0);
    }
  };
  if (dialog) {
    dialog.addEventListener("click", onDialogClick);
    dialog.addEventListener("cancel", onDialogCancel);
  }
  if (closeBtn) closeBtn.addEventListener("click", close);

  const triggerFilePicker = () => {
    if (fileInput) fileInput.click();
  };
  if (pickFileDrawerBtn) pickFileDrawerBtn.addEventListener("click", triggerFilePicker);
  if (pickFileInlineBtn) pickFileInlineBtn.addEventListener("click", triggerFilePicker);

  const onIcsClick = () => {
    try {
      downloadIcsReminder(48);
      ctx.toast("Calendar reminder (.ics) downloaded for 48 hours from now.");
    } catch {
      ctx.toast("Could not build calendar reminder.");
    }
  };
  if (icsDrawerBtn) icsDrawerBtn.addEventListener("click", onIcsClick);
  if (icsInlineBtn) icsInlineBtn.addEventListener("click", onIcsClick);

  const onCopyFilter = async () => {
    try {
      const ok = await copyText(GMAIL_QUERY);
      ctx.toast(ok ? "Gmail search filter copied to clipboard." : `Filter: ${GMAIL_QUERY}`);
    } catch {
      ctx.toast("Could not copy filter. Try copying from the Privacy guide.");
    }
  };
  if (copyFilterBtn) copyFilterBtn.addEventListener("click", onCopyFilter);

  const onGmailHover = () => {
    preloadGis().catch(() => {});
  };
  const rangeSelects = Array.from(document.querySelectorAll("[data-gmail-range]"));
  const onRangeChange = (ev) => {
    rangeSelects.forEach(sel => {
      if (sel !== ev.target) sel.value = ev.target.value;
    });
  };
  rangeSelects.forEach(sel => sel.addEventListener("change", onRangeChange));
  const getGmailRange = () => (rangeSelects[0] ? rangeSelects[0].value : "all");

  const onGmailStart = () => {
    ctx.startGmailImport(null, getGmailRange());
  };
  const onGmailStop = () => {
    ctx.stopGmailImport();
  };
  const onResumeClick = () => {
    if (savedCheckpoint) {
      ctx.startGmailImport(savedCheckpoint);
    }
  };

  [drawerGmailBtn, inlineGmailBtn].forEach(btn => {
    if (!btn) return;
    btn.addEventListener("pointerenter", onGmailHover, { once: true });
    btn.addEventListener("focus", onGmailHover, { once: true });
    btn.addEventListener("click", onGmailStart);
  });
  [drawerGmailStop, inlineGmailStop].forEach(btn => {
    if (btn) btn.addEventListener("click", onGmailStop);
  });
  if (resumeBtn) resumeBtn.addEventListener("click", onResumeClick);

  function hidePill() {
    if (pillAutoHideTimer) {
      clearTimeout(pillAutoHideTimer);
      pillAutoHideTimer = 0;
    }
    if (gpill) {
      gpill.hidden = true;
      gpill.textContent = "";
      gpill.classList.remove("err");
    }
    if (gpillDismiss) gpillDismiss.hidden = true;
  }

  if (gpillDismiss) gpillDismiss.addEventListener("click", hidePill);

  function setPill(msg, err = false, autoHideMs = 0) {
    if (pillAutoHideTimer) {
      clearTimeout(pillAutoHideTimer);
      pillAutoHideTimer = 0;
    }
    if (!gpill) return;
    if (!msg) {
      hidePill();
      return;
    }
    gpill.textContent = msg;
    gpill.title = msg;
    gpill.classList.toggle("err", Boolean(err));
    gpill.hidden = false;
    if (gpillDismiss) gpillDismiss.hidden = false;
    if (autoHideMs > 0) {
      pillAutoHideTimer = setTimeout(hidePill, autoHideMs);
    }
  }

  function setFileStatus(msg, err = false) {
    [drawerStatus, inlineStatus].forEach(el => {
      if (!el) return;
      el.textContent = msg || "";
      el.classList.toggle("err", Boolean(err));
    });
  }

  function setGmailBusy(busy) {
    [drawerGmailBtn, inlineGmailBtn].forEach(btn => {
      if (btn) btn.disabled = Boolean(busy);
    });
    [drawerGmailStop, inlineGmailStop].forEach(btn => {
      if (btn) btn.hidden = !busy;
    });
    rangeSelects.forEach(sel => {
      sel.disabled = Boolean(busy);
    });
    [drawerGprog, inlineGprog].forEach(prog => {
      if (!prog) return;
      prog.hidden = !busy;
      if (busy) prog.removeAttribute("value");
    });
    if (resumeBtn && busy) {
      resumeBtn.hidden = true;
    }
  }

  function setGmailProgress(pct, msg, err = false, autoHideMs = 0) {
    [drawerGstatus, inlineGstatus].forEach(el => {
      if (!el) return;
      el.textContent = msg || "";
      el.classList.toggle("err", Boolean(err));
    });
    [drawerGprog, inlineGprog].forEach(prog => {
      if (!prog || prog.hidden) return;
      if (typeof pct === "number" && Number.isFinite(pct) && pct > 0) {
        prog.max = 1;
        prog.value = Math.min(1, Math.max(0, pct));
      } else {
        prog.removeAttribute("value");
      }
    });
    setPill(msg, err, autoHideMs);
  }

  function showResume(checkpoint) {
    savedCheckpoint = checkpoint || null;
    if (!resumeBtn) return;
    if (savedCheckpoint && Array.isArray(savedCheckpoint.ids) && savedCheckpoint.ids.length > 0) {
      const done = Array.isArray(savedCheckpoint.processedIds) ? savedCheckpoint.processedIds.length : 0;
      const total = savedCheckpoint.ids.length;
      resumeBtn.textContent = `Resume Gmail import (${done.toLocaleString("en-US")} / ${total.toLocaleString("en-US")})`;
      resumeBtn.hidden = false;
    } else {
      resumeBtn.hidden = true;
    }
  }

  return {
    open,
    close,
    isOpen: () => Boolean(dialog && dialog.open),
    isMergeEnabled: () => Boolean(mergeToggle && mergeToggle.checked),
    setMergeEnabled(val) {
      if (mergeToggle) mergeToggle.checked = Boolean(val);
    },
    setFileStatus,
    setGmailBusy,
    setGmailProgress,
    setPill,
    hidePill,
    showResume,
    destroy() {
      hidePill();
      if (dialog) {
        dialog.removeEventListener("click", onDialogClick);
        dialog.removeEventListener("cancel", onDialogCancel);
      }
      if (closeBtn) closeBtn.removeEventListener("click", close);
      if (copyUrlBtn) copyUrlBtn.removeEventListener("click", onCopyUrl);
      if (pickFileDrawerBtn) pickFileDrawerBtn.removeEventListener("click", triggerFilePicker);
      if (pickFileInlineBtn) pickFileInlineBtn.removeEventListener("click", triggerFilePicker);
      if (icsDrawerBtn) icsDrawerBtn.removeEventListener("click", onIcsClick);
      if (icsInlineBtn) icsInlineBtn.removeEventListener("click", onIcsClick);
      if (copyFilterBtn) copyFilterBtn.removeEventListener("click", onCopyFilter);
      if (resumeBtn) resumeBtn.removeEventListener("click", onResumeClick);
      if (gpillDismiss) gpillDismiss.removeEventListener("click", hidePill);
      [drawerGmailBtn, inlineGmailBtn].forEach(btn => {
        if (btn) btn.removeEventListener("click", onGmailStart);
      });
      [drawerGmailStop, inlineGmailStop].forEach(btn => {
        if (btn) btn.removeEventListener("click", onGmailStop);
      });      rangeSelects.forEach(sel => sel.removeEventListener("change", onRangeChange));
    }
  };
}
