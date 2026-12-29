import Pusher from 'pusher-js/react-native';

const pusherKey = process.env.EXPO_PUBLIC_PUSHER_KEY || '';
const pusherCluster = process.env.EXPO_PUBLIC_PUSHER_CLUSTER || '';

// Guard against Expo's SSR/static-render pass in Node.js, where WebSocket is not
// defined and pusher-js crashes at module load time. In production (device/browser)
// this guard is false and Pusher initialises normally.
const isNode =
  typeof window === 'undefined' ||
  typeof WebSocket === 'undefined';

export const pusher = isNode
  ? (null as unknown as Pusher)
  : new Pusher(pusherKey, {
      cluster: pusherCluster,
      forceTLS: true,
    });

export default pusher;
