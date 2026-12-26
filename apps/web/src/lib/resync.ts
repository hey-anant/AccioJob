import { useMatchStore } from '../store/useMatchStore';
import { api } from './api';

/** Reloads everything a disconnected client may have missed besides balls. */
export async function resync(matchId: string): Promise<void> {
  const [state, board, chat] = await Promise.allSettled([
    api.getState(matchId),
    api.getLeaderboard(matchId),
    api.getChat(matchId),
  ]);
  const store = useMatchStore.getState();
  if (board.status === 'fulfilled') store.setLeaderboard(board.value.leaderboard);
  if (chat.status === 'fulfilled') store.setChatMessages(chat.value.messages);
  useMatchStore.setState({
    panelError: board.status === 'rejected' || chat.status === 'rejected',
  });
  if (state.status !== 'fulfilled') return;
  // Far behind our cursor means the server was reset; slightly behind is just in flight.
  if (state.value.lastSeq + 50 < store.lastSeq) useMatchStore.setState({ balls: [], lastSeq: 0 });
  if (state.value.lastSeq >= useMatchStore.getState().lastSeq) {
    useMatchStore.getState().hydrateState(state.value);
  }
}
