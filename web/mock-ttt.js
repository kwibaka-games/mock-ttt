/**
 * Minimal per-game UI module.
 *
 * Contract: `render(container, { view, actions, myUserId, onAction })`.
 * It owns only `container`; the platform shell owns the room/chat chrome.
 */
export function render(container, { view, actions, myUserId, onAction }) {
  container.replaceChildren();

  const board = document.createElement('div');
  board.className = 'board';

  const spectator = !view.you;
  const canMove =
    !spectator &&
    view.status === 'playing' &&
    view.turn === myUserId &&
    Array.isArray(actions) &&
    actions.some((action) => action?.type === 'move');

  for (let index = 0; index < 9; index += 1) {
    const value = view.board?.[index] ?? '';
    const cell = document.createElement('button');
    cell.className = 'cell';
    cell.textContent = value;
    if (value === 'X') cell.classList.add('x');
    if (value === 'O') cell.classList.add('o');
    cell.disabled = !canMove || !!value;
    if (canMove && !value) {
      cell.classList.add('playable');
      cell.addEventListener('click', () => onAction({ type: 'move', cell: index }));
    }
    board.appendChild(cell);
  }
  container.appendChild(board);

  const status = document.createElement('div');
  status.className = 'muted';
  if (view.status === 'finished') {
    status.textContent = view.winner ? '对局结束' : '平局';
  } else if (view.status === 'playing') {
    status.textContent = spectator
      ? '观战中'
      : view.turn === myUserId
        ? '轮到你'
        : '等待对手';
  } else {
    status.textContent = '等待双方准备…';
  }
  container.appendChild(status);
}
