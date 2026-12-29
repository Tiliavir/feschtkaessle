import { Storage } from './storage';
import { UI } from './ui';

// ─── Unreadable data ──────────────────────────────────────────────────────────
// Notice of layouts/partials/recovery.html: stored data could not be read and was set aside.
// The download lets the user keep it (and repair it); only then is it worth discarding.
function render(): void {
  const section = document.getElementById('recovery');
  if (section) section.hidden = Storage.getUnreadable().length === 0;
}

function bind(): void {
  UI.on('btn-recovery-download', 'click', () => {
    Storage.getUnreadable().forEach((raw, index) => {
      UI.downloadFile(`feschtkaessle_sicherung_${index + 1}.json`, 'application/json', raw);
    });
  });
  UI.on('btn-recovery-discard', 'click', () => {
    if (!confirm('Die nicht lesbaren Daten endgültig löschen?')) return;
    Storage.discardUnreadable();
    render();
  });
  render();
}

export const Recovery = { bind };
