// The few parts of WebTorrent that this app uses. The package has no types.
declare module 'webtorrent/dist/webtorrent.min.js' {
  type Done = (error: Error | null, data?: Uint8Array) => void;
  export interface PieceStore {
    put: (piece: number, data: Uint8Array<ArrayBuffer>, done?: Done) => void;
    get: (piece: number, range: { offset?: number; length?: number } | Done | undefined, done?: Done) => void;
    close: (done?: Done) => void;
    destroy: (done?: Done) => void;
  }
  // An addition to the BitTorrent protocol (BEP 10). Its name is on the prototype.
  export interface Extension {
    onExtendedHandshake: (handshake: Record<string, unknown>) => void;
    onMessage: (data: Uint8Array) => void;
  }
  // One connection to another reader.
  export interface Wire {
    readonly peerId: string;
    readonly peerPieces: { get: (piece: number) => boolean };
    readonly extendedHandshake: Record<string, unknown>;
    use: (extension: new (wire: Wire) => Extension) => void;
    extended: (name: string, data: Uint8Array) => void;
    on: (event: 'close', listener: () => void) => void;
    destroy: () => void;
  }
  export interface Swarm {
    readonly torrentFile?: Uint8Array<ArrayBuffer>;
    readonly downloaded: number;
    readonly received: number;
    readonly uploaded: number;
    readonly numPeers: number;
    readonly ready: boolean;
    select: (first: number, last: number, priority: number) => void;
    on: ((event: 'error', listener: (error: Error) => void) => void) & ((event: 'wire', listener: (wire: Wire) => void) => void);
  }
  export default class WebTorrent {
    constructor(options: Record<string, unknown>);
    add: (torrent: string | Uint8Array, options: Record<string, unknown>) => Swarm;
    on: (event: 'error', listener: (error: Error) => void) => void;
    destroy: () => void;
  }
}
