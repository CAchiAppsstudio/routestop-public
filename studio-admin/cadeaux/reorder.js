(() => {
  function mount({ list, announcement, enabled, move }) {
    let drag = null;

    function frame() {
      if (!drag || drag.pointer === null) return;
      if (drag.moved) {
        const height = window.innerHeight;
        const edge = Math.min(64, height / 5);
        const speed = drag.y < edge ? -Math.ceil(Math.min(16, (edge - drag.y) / 3))
          : drag.y > height - edge ? Math.ceil(Math.min(16, (drag.y - height + edge) / 3)) : 0;
        if (speed) {
          window.scrollBy(0, speed);
          point(drag.y);
        }
      }
      drag.frame = requestAnimationFrame(frame);
    }

    function placement(index) {
      const current = drag;
      current.target = index;
      for (const row of current.rows) delete row.dataset.drop;
      if (!current.moved || index === current.from) return;
      const others = current.rows.filter(row => row !== current.row);
      const next = others[index];
      (next || others.at(-1)).dataset.drop = next ? "before" : "after";
    }

    function point(y) {
      const others = drag.rows.filter(row => row !== drag.row);
      const next = others.findIndex(row => {
        const rect = row.getBoundingClientRect();
        return y < rect.top + rect.height / 2;
      });
      placement(next < 0 ? others.length : next);
    }

    function start(grip, pointer, y) {
      if (!enabled() || grip.disabled || drag) return false;
      const row = grip.closest("[data-gift-id]");
      if (!row) return false;
      const rows = [...list.children].filter(item => item.dataset.priorityGroup === row.dataset.priorityGroup);
      const from = rows.indexOf(row);
      if (from < 0 || rows.length < 2) return false;
      drag = { rows, row, grip, from, target: from, pointer, y, startY: y, moved: false };
      if (pointer === null) {
        row.dataset.grabbed = "true";
        announcement.textContent = "Cadeau saisi. Position " + (from + 1) + " sur " + rows.length + ".";
      }
      return true;
    }

    function finish(shouldSave, announce = true) {
      const current = drag;
      if (!current) return;
      drag = null;
      if (current.frame) cancelAnimationFrame(current.frame);
      if (current.pointer !== null && current.grip.hasPointerCapture?.(current.pointer)) {
        current.grip.releasePointerCapture(current.pointer);
      }
      for (const row of current.rows) delete row.dataset.drop;
      delete current.row.dataset.grabbed;
      if (shouldSave && current.moved && current.from !== current.target && enabled()) {
        announcement.textContent = "";
        return move(current.row.dataset.giftId, current.rows[current.target].dataset.giftId);
      }
      if (announce && current.pointer === null) announcement.textContent = "Ordre inchangé.";
    }

    list.addEventListener("pointerdown", event => {
      const grip = event.target.closest("[data-action=reorder]");
      if (!grip || event.button !== 0 || event.isPrimary === false || !start(grip, event.pointerId, event.clientY)) return;
      try { grip.setPointerCapture(event.pointerId); }
      catch { finish(false, false); return; }
      event.preventDefault();
      grip.focus({ preventScroll: true });
      drag.frame = requestAnimationFrame(frame);
    });
    list.addEventListener("pointermove", event => {
      if (!drag || drag.pointer !== event.pointerId) return;
      drag.y = event.clientY;
      if (Math.abs(drag.startY - drag.y) >= 5) drag.moved = true;
      if (!drag.moved) return;
      drag.row.dataset.grabbed = "true";
      point(drag.y);
    });
    list.addEventListener("pointerup", event => {
      if (drag?.pointer !== event.pointerId) return;
      if (drag.moved) point(event.clientY);
      finish(true);
    });
    for (const type of ["pointercancel", "lostpointercapture"]) {
      list.addEventListener(type, event => {
        if (drag?.pointer === event.pointerId) finish(false);
      });
    }
    function keyboard(grip) {
      if (drag?.grip === grip && drag.pointer === null) finish(true);
      else start(grip, null, 0);
    }
    list.addEventListener("click", event => {
      const grip = event.target.closest("[data-action=reorder]");
      if (grip && event.detail === 0) keyboard(grip);
    });
    list.addEventListener("focusout", event => {
      if (drag?.pointer === null && event.target === drag.grip) finish(false);
    });
    list.addEventListener("keydown", event => {
      const grip = event.target.closest("[data-action=reorder]");
      if (!grip) return;
      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        if (!event.repeat) keyboard(grip);
        return;
      }
      if (!drag || drag.grip !== grip || drag.pointer !== null) return;
      if (event.key === "Escape" || event.key === "Tab") {
        if (event.key === "Escape") event.preventDefault();
        finish(false);
        return;
      }
      const offsets = { ArrowUp: -1, ArrowDown: 1 };
      if (!Object.hasOwn(offsets, event.key)) return;
      event.preventDefault();
      drag.moved = true;
      placement(Math.max(0, Math.min(drag.rows.length - 1, drag.target + offsets[event.key])));
      announcement.textContent = "Position " + (drag.target + 1) + " sur " + drag.rows.length + ".";
    });

    return { cancel() { finish(false, false); announcement.textContent = ""; } };
  }
  window.StudioGiftReorder = { mount };
})();
