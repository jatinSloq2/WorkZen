/** An EventSource with the shape the connection manager expects, so it handles retrying. */
import type { LiveSocket } from './socket-manager';

type Source = Pick<EventSource, 'addEventListener' | 'close'>;

export function createEventConnection(
  url: string,
  open: (url: string) => Source = (address) => new EventSource(address),
): LiveSocket {
  const source = open(url);
  return {
    on(event, handler) {
      // The manager closes on the first error, so the browser never retries behind its back.
      if (event === 'connect') source.addEventListener('open', () => handler());
      else if (event === 'connect_error') source.addEventListener('error', () => handler());
      else if (event !== 'disconnect') {
        source.addEventListener(event, (e) => {
          try {
            handler(JSON.parse((e as MessageEvent<string>).data));
          } catch {
            // A malformed event is ignored.
          }
        });
      }
    },
    close: () => source.close(),
  };
}
