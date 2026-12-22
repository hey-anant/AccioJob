import { EventEmitter } from 'node:events';

export interface RealtimeEnvelope {
  matchId: string;
  seq?: number;
  payload: string;
}

export interface RealtimeBus {
  publish: (envelope: RealtimeEnvelope) => void;
  onMessage: (listener: (envelope: RealtimeEnvelope) => void) => () => void;
}

export class InMemoryEventBus extends EventEmitter implements RealtimeBus {
  publish(envelope: RealtimeEnvelope): void {
    this.emit('message', envelope);
  }

  onMessage(listener: (envelope: RealtimeEnvelope) => void): () => void {
    this.on('message', listener);
    return () => {
      this.off('message', listener);
    };
  }
}
