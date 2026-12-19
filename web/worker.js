'use strict';

// A dedicated worker per tab. Keep the simulation and IndexedDB off the UI
// thread. The relative URLs also work when Pages serves a repository subpath.
const resource = file => new URL(file + self.location.search, self.location.href).href;
importScripts(resource('orbit-engine.js'), resource('storage.js'));

async function boot() {
  const engine = await createOrbit({ locateFile: resource });
  const storage = await OrbitStorage.open(engine.FS);
  const request = engine.cwrap('orbit_request', 'string', ['string']);
  return async body => {
    const json = request(body);
    if (!json) throw new Error('Empty response from the Orbit engine');
    const reply = JSON.parse(json);
    if (reply.game) await storage.flush(reply);
    return reply;
  };
}

let session;
// The caller normally waits for each response. This queue additionally
// protects filesystem commits if two messages are ever posted back-to-back.
let queue = Promise.resolve();
self.onmessage = ({ data: { id, body } }) => {
  queue = queue.then(async () => {
    try {
      if (!session) session = boot();
      const request = await session;
      self.postMessage({id, reply: await request(body)});
    } catch (error) {
      self.postMessage({id, failure:error?.code === 'conflict' ? 'conflict' : 'engine'});
    }
  });
};
