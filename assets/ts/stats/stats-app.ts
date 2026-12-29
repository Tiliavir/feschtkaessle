import type { AppState, Event, ItemSoldInfo, Transaction } from '../shared/index';
import { Models, Sales, Storage, UI } from '../shared/index';

// ─── Stats Page ───────────────────────────────────────────────────────────────
const StatsApp = (() => {
  let state: AppState;
  let eventId: string | null = null;

  function currentEvent(): Event | null {
    return state.events.find((e) => e.id === eventId) || null;
  }

  function init(): void {
    eventId = new URLSearchParams(location.search).get('id');
    state = Storage.loadState();
    const event = currentEvent();

    if (!event) {
      const errEl = document.getElementById('stats-error');
      if (errEl) errEl.hidden = false;
      return;
    }

    const contentEl = document.getElementById('stats-content');
    if (contentEl) contentEl.hidden = false;

    const titleEl = document.getElementById('stats-event-name');
    if (titleEl) titleEl.textContent = `${event.name} - ${UI.formatDate(event.createdAt)}`;

    render(event);
    bindEvents();
    Storage.onExternalChange(() => {
      state = Storage.loadState();
      const current = currentEvent();
      if (current) render(current);
    });
  }

  function render(event: Event): void {
    renderStatCards(event);
    renderItemsTable(event);
    renderDevicesTable(event);
    renderCharts(event);
  }

  function bindEvents(): void {
    UI.on('btn-back-settings', 'click', () => {
      sessionStorage.setItem('vt-direction', 'back');
      const href = (document.getElementById('btn-back-settings') as HTMLElement).dataset.href;
      if (href) location.href = href;
    });

    UI.on('btn-export-csv', 'click', () => {
      const event = currentEvent();
      if (!event) return;
      // BOM so Excel reads the file as UTF-8 (umlauts).
      void UI.shareOrDownloadFile(
        `${Sales.fileBaseName(event)}.csv`,
        'text/csv',
        `\uFEFF${Sales.buildCsv(state, event)}`,
      );
    });

    UI.on('btn-export-sales', 'click', () => {
      const event = currentEvent();
      if (!event) return;
      void UI.shareOrDownloadFile(
        `${Sales.fileBaseName(event)}_verkaeufe.json`,
        'application/json',
        JSON.stringify(Sales.buildExport(state, event), null, 2),
      );
    });

    UI.on('btn-import-sales', 'click', () => {
      (document.getElementById('import-sales-file') as HTMLInputElement | null)?.click();
    });

    const fileInput = document.getElementById('import-sales-file') as HTMLInputElement | null;
    fileInput?.addEventListener('change', () => {
      const file = fileInput.files?.[0];
      if (!file) return;
      void importSales(file).finally(() => {
        fileInput.value = '';
      });
    });
  }

  async function importSales(file: File): Promise<void> {
    const event = currentEvent();
    if (!event) return;
    UI.setText('sales-status', '');
    UI.setText('sales-error', '');
    let data: ReturnType<typeof Sales.parseExport> = null;
    try {
      data = Sales.parseExport(JSON.parse(await file.text()));
    } catch {
      data = null;
    }
    if (!data) {
      UI.setText('sales-error', 'Die Datei ist kein Verkaufs-Export dieser App.');
      return;
    }
    if (
      data.event.name !== event.name &&
      !confirm(`Die Verkäufe gehören zu „${data.event.name}". Trotzdem zu „${event.name}" hinzufügen?`)
    ) {
      return;
    }
    let added = 0;
    let skipped = 0;
    const saved = UI.trySave(() => {
      state = Storage.updateEvent(event.id, (current) => {
        const result = Sales.merge(state, current, data);
        added = result.added;
        skipped = result.skipped;
        return result.event;
      });
    });
    const merged = currentEvent();
    if (!saved || !merged) return;
    render(merged);
    const suffix = skipped > 0 ? `, ${skipped} waren schon vorhanden` : '';
    UI.setText('sales-status', `${added} Transaktionen übernommen${suffix}.`);
  }

  function renderDevicesTable(event: Event): void {
    const tbody = document.getElementById('devices-table-body');
    if (!tbody) return;
    tbody.replaceChildren(
      ...Models.calculateDeviceTotals(event).map((device) => {
        const tr = document.createElement('tr');
        for (const text of [
          Sales.deviceLabel(state, event, device.deviceId),
          String(device.transactionCount),
          UI.formatCurrency(device.revenue),
        ]) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.appendChild(td);
        }
        return tr;
      }),
    );
  }

  function renderStatCards(event: Event): void {
    const container = document.getElementById('stat-cards');
    if (!container) return;
    container.replaceChildren();
    const totals = Models.calculateEventTotals(event);

    const cards = [
      { label: 'Umsatz', value: UI.formatCurrency(totals.revenue) },
      { label: 'Transaktionen', value: String(totals.transactionCount) },
    ];

    cards.forEach((card) => {
      const div = document.createElement('div');
      div.className = 'stat-card';
      const labelEl = document.createElement('div');
      labelEl.className = 'stat-card-label';
      labelEl.textContent = card.label;
      const valueEl = document.createElement('div');
      valueEl.className = 'stat-card-value';
      valueEl.textContent = card.value;
      div.appendChild(labelEl);
      div.appendChild(valueEl);
      container.appendChild(div);
    });
  }

  function renderItemsTable(event: Event): void {
    const tbody = document.getElementById('items-table-body');
    if (!tbody) return;
    tbody.replaceChildren();
    const entries = Models.calculateItemsSold(event);
    // The price is only shown where it tells two rows apart (price changed during the event).
    const soldAtSeveralPrices = (entry: ItemSoldInfo) => entries.filter((e) => e.name === entry.name).length > 1;

    if (entries.length === 0) {
      const tr = document.createElement('tr');
      const td = document.createElement('td');
      td.colSpan = 3;
      td.className = 'empty-hint';
      td.textContent = 'Keine Artikel verkauft.';
      tr.appendChild(td);
      tbody.appendChild(tr);
      return;
    }

    entries.forEach((entry: ItemSoldInfo) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      nameTd.textContent = soldAtSeveralPrices(entry)
        ? `${entry.name} (${UI.formatCurrency(entry.price)})`
        : entry.name;
      const qtyTd = document.createElement('td');
      qtyTd.textContent = String(entry.quantity);
      const revTd = document.createElement('td');
      revTd.textContent = UI.formatCurrency(entry.revenue);
      tr.appendChild(nameTd);
      tr.appendChild(qtyTd);
      tr.appendChild(revTd);
      tbody.appendChild(tr);
    });
  }

  function renderCharts(event: Event): void {
    const countContainer = document.getElementById('stats-chart-count');
    const amountContainer = document.getElementById('stats-chart-amount');
    if (!countContainer || !amountContainer) return;

    const transactions = event.transactions;
    if (transactions.length === 0) {
      countContainer.innerHTML = '<p class="empty-hint">Keine Transaktionen vorhanden.</p>';
      amountContainer.innerHTML = '<p class="empty-hint">Keine Transaktionen vorhanden.</p>';
      return;
    }

    const hourMap: Record<string, { label: string; count: number; amount: number }> = {};
    transactions.forEach((tx: Transaction) => {
      const date = new Date(tx.timestamp);
      const key = date.toISOString().slice(0, 13);
      if (!hourMap[key]) {
        hourMap[key] = { label: `${key.slice(11)}:00`, count: 0, amount: 0 };
      }
      hourMap[key].count += 1;
      hourMap[key].amount = Math.round((hourMap[key].amount + tx.total) * 100) / 100;
    });

    const keys = Object.keys(hourMap).sort((a, b) => a.localeCompare(b));
    const countData = keys.map((key) => ({ label: hourMap[key].label, value: hourMap[key].count }));
    const amountData = keys.map((key) => ({ label: hourMap[key].label, value: hourMap[key].amount }));

    drawLineChart(countContainer, countData, 'Anzahl Transaktionen pro Stunde');
    drawLineChart(amountContainer, amountData, 'Umsatz pro Stunde');
  }

  function drawLineChart(container: HTMLElement, data: { label: string; value: number }[], ariaLabel: string): void {
    container.innerHTML = '';

    const NS = 'http://www.w3.org/2000/svg';
    const width = 600;
    const height = 220;
    const padding = { top: 16, right: 12, bottom: 36, left: 52 };
    const innerW = width - padding.left - padding.right;
    const innerH = height - padding.top - padding.bottom;
    const maxVal = Math.max(
      1,
      data.reduce((m, d) => Math.max(d.value, m), 0),
    );
    const xStep = data.length > 1 ? innerW / (data.length - 1) : 0;

    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
    svg.setAttribute('width', '100%');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', ariaLabel);

    const axisX = document.createElementNS(NS, 'line');
    axisX.setAttribute('x1', String(padding.left));
    axisX.setAttribute('y1', String(padding.top + innerH));
    axisX.setAttribute('x2', String(padding.left + innerW));
    axisX.setAttribute('y2', String(padding.top + innerH));
    axisX.setAttribute('stroke', '#bbb');
    axisX.setAttribute('stroke-width', '1');
    svg.appendChild(axisX);

    const axisY = document.createElementNS(NS, 'line');
    axisY.setAttribute('x1', String(padding.left));
    axisY.setAttribute('y1', String(padding.top));
    axisY.setAttribute('x2', String(padding.left));
    axisY.setAttribute('y2', String(padding.top + innerH));
    axisY.setAttribute('stroke', '#bbb');
    axisY.setAttribute('stroke-width', '1');
    svg.appendChild(axisY);

    const yTickIntervals = 4;
    for (let t = 0; t <= yTickIntervals; t++) {
      const tickVal = Math.round(((maxVal * t) / yTickIntervals) * 100) / 100;
      const tickY = padding.top + innerH - (t / yTickIntervals) * innerH;
      const tickLabel = document.createElementNS(NS, 'text');
      tickLabel.setAttribute('x', String(padding.left - 6));
      tickLabel.setAttribute('y', String(tickY + 4));
      tickLabel.setAttribute('text-anchor', 'end');
      tickLabel.setAttribute('font-size', '9');
      tickLabel.setAttribute('fill', '#888');
      tickLabel.textContent = String(tickVal);
      svg.appendChild(tickLabel);

      if (t > 0) {
        const gridLine = document.createElementNS(NS, 'line');
        gridLine.setAttribute('x1', String(padding.left));
        gridLine.setAttribute('y1', String(tickY));
        gridLine.setAttribute('x2', String(padding.left + innerW));
        gridLine.setAttribute('y2', String(tickY));
        gridLine.setAttribute('stroke', '#eee');
        gridLine.setAttribute('stroke-width', '1');
        svg.appendChild(gridLine);
      }
    }

    let points = '';
    data.forEach((d, i) => {
      const x = padding.left + xStep * i;
      const y = padding.top + innerH - (d.value / maxVal) * innerH;
      points += `${x},${y} `;

      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', String(x));
      dot.setAttribute('cy', String(y));
      dot.setAttribute('r', '3');
      dot.setAttribute('fill', '#3498db');
      const title = document.createElementNS(NS, 'title');
      title.textContent = `${d.label}: ${d.value}`;
      dot.appendChild(title);
      svg.appendChild(dot);

      if (i === 0 || i === data.length - 1 || i % 2 === 0) {
        const label = document.createElementNS(NS, 'text');
        label.setAttribute('x', String(x));
        label.setAttribute('y', String(height - 10));
        label.setAttribute('text-anchor', 'middle');
        label.setAttribute('font-size', '10');
        label.setAttribute('fill', '#888');
        label.textContent = d.label;
        svg.appendChild(label);
      }
    });

    const polyline = document.createElementNS(NS, 'polyline');
    polyline.setAttribute('points', points.trim());
    polyline.setAttribute('fill', 'none');
    polyline.setAttribute('stroke', '#3498db');
    polyline.setAttribute('stroke-width', '2');
    svg.insertBefore(polyline, svg.childNodes[2] || null);

    container.appendChild(svg);
  }

  return { init };
})();

document.addEventListener('DOMContentLoaded', () => {
  StatsApp.init();
});
