import type { GameMetadata } from '../../protocol/protocol.js';

export const MOCK_GAME: GameMetadata = {
  id: 'mock-ttt',
  name: 'Mock Tic-Tac-Toe',
  version: '0.1.0',
  protocol: 1,
  minPlayers: 2,
  maxPlayers: 2,
  description: '用于协议联调的最小井字棋（完全信息，观战者可发言）',
  author: 'kwibaka',
  spectatorChat: true,
};
