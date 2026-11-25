import type { WebSocket } from 'ws';
import type {
  GameToPlatform,
  PlatformToGame,
  Seat,
} from '../../protocol/protocol.js';
import { MOCK_GAME } from './metadata.js';

const WIN_LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
] as const;

interface Match {
  id: string;
  seats: Seat[];
  board: string[];
  turn: number;
  status: 'waiting' | 'playing' | 'finished';
  seq: number;
  ready: Set<string>;
  started: boolean;
  winner: string | null;
}

interface View {
  board: string[];
  you: string | null;
  players: { userId: string; name: string; seat: number }[];
  turn: string | null;
  status: string;
  winner: string | null;
}

function winnerOf(board: string[]): string | null {
  for (const line of WIN_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) {
      return board[a]!;
    }
  }
  return null;
}

export class MockGame {
  private readonly matches = new Map<string, Match>();

  constructor(private readonly send: (message: GameToPlatform) => void) {}

  getMetadata(): typeof MOCK_GAME {
    return MOCK_GAME;
  }

  handle(message: PlatformToGame): void {
    switch (message.t) {
      case 'match.create':
        this.create(message.matchId, message.seats);
        return;
      case 'player.ready':
        this.ready(message.matchId, message.playerId);
        return;
      case 'action':
        this.action(message.matchId, message.playerId, message.action);
        return;
      case 'player.connection':
        if (message.connected) this.sendViewToPlayer(message.matchId, message.playerId);
        return;
      case 'match.abort':
        this.matches.delete(message.matchId);
        return;
      default:
        return;
    }
  }

  private create(matchId: string, seats: Seat[]): void {
    if (seats.length !== 2) {
      this.send({
        v: 1,
        t: 'error',
        matchId,
        code: 'E_PLAYERS',
        message: 'this mock game needs exactly 2 players',
      });
      return;
    }
    const match: Match = {
      id: matchId,
      seats,
      board: Array<string>(9).fill(''),
      turn: 0,
      status: 'waiting',
      seq: 1,
      ready: new Set(),
      started: false,
      winner: null,
    };
    this.matches.set(matchId, match);
    this.sendViews(match);
  }

  private ready(matchId: string, playerId: string): void {
    const match = this.matches.get(matchId);
    if (!match || match.started) return;
    if (!match.seats.some((seat) => seat.userId === playerId)) return;
    match.ready.add(playerId);
    if (match.seats.every((seat) => match.ready.has(seat.userId))) {
      match.started = true;
      match.status = 'playing';
      this.send({ v: 1, t: 'match.started', matchId });
      this.sendViews(match);
    }
  }

  private action(matchId: string, playerId: string, action: unknown): void {
    const match = this.matches.get(matchId);
    if (!match || match.status !== 'playing' || !match.started) return;

    const seatIndex = match.seats.findIndex((seat) => seat.userId === playerId);
    if (seatIndex < 0 || seatIndex !== match.turn) {
      this.send({
        v: 1,
        t: 'error',
        matchId,
        playerId,
        code: 'E_TURN',
        message: 'not your turn',
      });
      return;
    }
    if (!action || typeof action !== 'object' || (action as { type?: string }).type !== 'move') {
      this.send({
        v: 1,
        t: 'error',
        matchId,
        playerId,
        code: 'E_ILLEGAL',
        message: 'expected { type: "move", cell }',
      });
      return;
    }
    const cell = Number((action as { cell?: unknown }).cell);
    if (!Number.isInteger(cell) || cell < 0 || cell > 8 || match.board[cell]) {
      this.send({
        v: 1,
        t: 'error',
        matchId,
        playerId,
        code: 'E_ILLEGAL',
        message: 'cell is not available',
      });
      return;
    }

    match.board[cell] = seatIndex === 0 ? 'X' : 'O';
    match.seq += 1;
    const winningSymbol = winnerOf(match.board);
    if (winningSymbol) {
      match.status = 'finished';
      match.winner = match.seats[seatIndex]!.userId;
      this.sendViews(match);
      this.send({
        v: 1,
        t: 'result',
        matchId,
        result: { winners: [match.winner], status: 'won', board: match.board },
      });
      return;
    }
    if (match.board.every((value) => value !== '')) {
      match.status = 'finished';
      this.sendViews(match);
      this.send({
        v: 1,
        t: 'result',
        matchId,
        result: { winners: [], status: 'draw', board: match.board },
      });
      return;
    }

    match.turn = (match.turn + 1) % match.seats.length;
    this.sendViews(match);
  }

  private viewFor(match: Match, userId: string | null): View {
    const current = match.seats[match.turn];
    return {
      board: [...match.board],
      you: userId,
      players: match.seats.map((seat) => ({
        userId: seat.userId,
        name: seat.name,
        seat: seat.seat,
      })),
      turn: match.status === 'finished' ? null : (current?.userId ?? null),
      status: match.status,
      winner: match.winner,
    };
  }

  private sendViews(match: Match): void {
    for (const seat of match.seats) {
      const actions =
        match.status === 'playing' &&
        match.started &&
        match.seats[match.turn]?.userId === seat.userId
          ? [{ type: 'move' }]
          : [];
      this.send({
        v: 1,
        t: 'view',
        matchId: match.id,
        to: `player:${seat.userId}`,
        seq: match.seq,
        view: this.viewFor(match, seat.userId),
        actions,
      });
    }
    this.send({
      v: 1,
      t: 'view',
      matchId: match.id,
      to: 'spectator',
      seq: match.seq,
      view: this.viewFor(match, null),
      actions: [],
    });
  }

  private sendViewToPlayer(matchId: string, playerId: string): void {
    const match = this.matches.get(matchId);
    if (!match) return;
    this.send({
      v: 1,
      t: 'view',
      matchId,
      to: `player:${playerId}`,
      seq: match.seq,
      view: this.viewFor(match, playerId),
      actions:
        match.status === 'playing' && match.seats[match.turn]?.userId === playerId
          ? [{ type: 'move' }]
          : [],
    });
  }
}

export type { WebSocket };
