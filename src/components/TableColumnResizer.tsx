import { useEffect } from 'react';

const MIN_COL_W = 48;

function attachResizers() {
  const headers = document.querySelectorAll<HTMLTableCellElement>('table.t thead th');
  headers.forEach(th => {
    if (th.querySelector(':scope > .col-resizer')) return;
    if (getComputedStyle(th).position === 'static') th.style.position = 'relative';

    const handle = document.createElement('span');
    handle.className = 'col-resizer';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('data-tip', 'Drag to resize column · Double-click to reset');

    handle.addEventListener('mousedown', (ev: MouseEvent) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();

      const table = th.closest('table');
      if (table) {
        // Lock current column widths before switching to fixed layout so sibling columns stay steady
        const row = th.parentElement;
        if (row) {
          Array.from(row.children).forEach(cell => {
            const c = cell as HTMLElement;
            if (!c.style.width && c.getBoundingClientRect().width > 0) {
              c.style.width = `${Math.round(c.getBoundingClientRect().width)}px`;
            }
          });
        }
        table.style.tableLayout = 'fixed';
      }

      const startX = ev.clientX;
      const startW = Math.max(MIN_COL_W, Math.round(th.getBoundingClientRect().width) || MIN_COL_W);
      handle.classList.add('resizing');
      document.body.classList.add('col-resizing-active');

      const onMove = (m: MouseEvent) => {
        const w = Math.max(MIN_COL_W, Math.round(startW + (m.clientX - startX)));
        th.style.width = `${w}px`;
        th.style.minWidth = `${w}px`;
      };

      const onUp = () => {
        handle.classList.remove('resizing');
        document.body.classList.remove('col-resizing-active');
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
      };

      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });

    handle.addEventListener('dblclick', (ev: MouseEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      th.style.width = '';
      th.style.minWidth = '';
      const table = th.closest('table');
      if (table) {
        const anyCustom = Array.from(table.querySelectorAll('thead th')).some(c => !!(c as HTMLElement).style.width);
        if (!anyCustom) table.style.tableLayout = '';
      }
    });

    th.appendChild(handle);
  });
}

/** Global observer attaching Excel-style column resize handles to every data table header across all views. */
export const TableColumnResizer: React.FC = () => {
  useEffect(() => {
    attachResizers();
    let raf = 0;
    const observer = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        attachResizers();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => {
      observer.disconnect();
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return null;
};
