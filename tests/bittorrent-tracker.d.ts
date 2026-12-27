// The package has no types. The tests only start a tracker and stop it.
declare module 'bittorrent-tracker/server' {
  export default class Server {
    constructor(options: Record<string, unknown>);
    listen(port: number, host: string, ready: () => void): void;
    on(event: string, listener: (value: unknown) => void): void;
    ws: { address: () => { port: number } };
    close(): void;
  }
}
