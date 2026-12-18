/** The layout of a large world, off the page's own thread: one input in, how far along it is, then the places. */

import { settle, type SettleInput } from './settle';

export type SettleSaid = { done: number } | { at: Float64Array };

const post = self.postMessage.bind(self) as (said: SettleSaid) => void;

self.addEventListener('message', (ev: MessageEvent<SettleInput>) => {
  post({ at: settle(ev.data, (done) => post({ done })) });
});
