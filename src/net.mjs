// Talks to a chain's servers. Nodes asks one question at a time and moves on when a server fails.
// Line is one live connection that carries every watched coin of a chain.

const TIMEOUT_MS = 5000;
const AVOID_MS = 2000, AVOID_MOST_MS = 300_000; // a server that fails is left alone, twice as long each time
const QUIET_MS = 20_000; // silence after which a live connection has to prove it still works
const OPEN_MS = 10_000; // time to connect, and to confirm what was asked for
const STEADY_MS = 20_000; // a connection that dies sooner than this means the server is refusing

export class Nodes {
  strikes = {};
  avoidUntil = {};

  // own: the user's servers, which replace every public one.
  constructor(name, { own, calls, live }) { Object.assign(this, { name, own, calls: own ?? calls, live }); }

  failed(url) {
    this.strikes[url] = (this.strikes[url] ?? 0) + 1;
    this.avoidUntil[url] = Date.now() + Math.min(AVOID_MS * 2 ** (this.strikes[url] - 1), AVOID_MOST_MS);
  }
  worked(url) { this.strikes[url] = 0; }
  isBad(url) { return Date.now() < this.avoidUntil[url]; }

  // Working servers first, then ones not already in use, then the order they are listed in.
  best(urls, used) {
    const strikes = (url) => this.strikes[url] ?? 0;
    return urls.toSorted((a, b) => this.isBad(a) - this.isBad(b) || (a === used) - (b === used) || strikes(a) - strikes(b));
  }

  // Undefined while every server is being left alone.
  liveUrl(used) { return this.best(this.live, used).find((url) => !this.isBad(url)); }

  call = async (method, params = [], urls = this.calls) => {
    let failure, empty = false;
    for (const url of this.best(this.own ?? urls)) {
      try {
        const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(TIMEOUT_MS) });
        const answer = await response.json().catch(() => null);
        if (response.status === 429) throw Object.assign(new Error(`the ${this.name} feed is busy`), { retryAfter: Math.min(Number(response.headers.get('retry-after')) || 2, 12) });
        if (!(answer?.error || 'result' in (answer ?? {}))) throw new Error(`the ${this.name} feed answered ${response.status}`);
        this.worked(url);
        if (answer.error) { failure = new Error(answer.error.message); continue; } // this server cannot answer this question, but it works
        if (answer.result !== null) return answer.result;
        empty = true;
      } catch (error) { this.failed(url); failure = error; }
    }
    if (empty) return null;
    throw failure ?? new Error(`no server is set up for ${this.name}`);
  };
}

export class Line {
  asked = new Map(); // key → { id, at, sub }   sub = the server's number for it, once confirmed
  keys = new Map(); // sub → key
  wanted = new Map(); // key → { method, params, ... }
  nextId = 1;
  opened = Date.now();
  heard = Date.now();

  constructor(url, unsubscribe, onEvent, onLost) {
    Object.assign(this, { url, unsubscribe });
    this.socket = new WebSocket(url.replace(/^http/, 'ws'));
    this.socket.addEventListener('open', () => { this.heard = Date.now(); this.sync(this.wanted); });
    this.socket.addEventListener('message', ({ data }) => { try { this.receive(JSON.parse(data), onEvent); } catch (error) { console.log('unreadable update:', error.message); } });
    this.socket.addEventListener('close', onLost);
    this.socket.addEventListener('error', onLost);
  }

  get ready() { return this.socket.readyState === 1; }
  get steady() { return Date.now() - this.opened > STEADY_MS; }
  get isLive() { return this.ready && this.asked.size > 0 && [...this.asked.values()].every((entry) => entry.sub !== undefined); }
  close() { try { this.socket.close(); } catch {} }
  send(id, method, params) { this.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })); }

  // Asks for what is new and drops what is no longer wanted.
  sync(wanted) {
    this.wanted = wanted;
    if (!this.ready) return;
    for (const [key, { sub }] of this.asked) {
      if (wanted.has(key)) continue;
      this.asked.delete(key);
      if (sub !== undefined) { this.keys.delete(sub); this.send(this.nextId++, this.unsubscribe, [sub]); }
    }
    for (const [key, { method, params }] of wanted) {
      if (this.asked.has(key)) continue;
      const id = this.nextId++;
      this.asked.set(key, { id, at: Date.now() });
      this.send(id, method, params);
    }
  }

  receive({ id, result, error, params }, onEvent) {
    this.heard = Date.now();
    if (id === 0) this.answers = true;
    if (id !== undefined) {
      const key = [...this.asked].find(([, entry]) => entry.id === id)?.[0];
      if (!key) return;
      if (error) { console.log('subscription refused:', error.message); return this.close(); }
      this.asked.get(key).sub = result;
      this.keys.set(result, key);
      return;
    }
    const wanted = this.wanted.get(this.keys.get(params?.subscription));
    if (wanted) onEvent(wanted, params.result);
  }

  // A connection can look open long after it died. One that used to answer and stopped is dead.
  isDead() {
    if (!this.ready) return Date.now() - this.opened > OPEN_MS;
    if ([...this.asked.values()].some((entry) => entry.sub === undefined && Date.now() - entry.at > OPEN_MS)) return true;
    if (this.pinged > this.heard) return !!this.answers;
    if (Date.now() - this.heard > QUIET_MS) { this.pinged = Date.now(); this.send(0, this.unsubscribe, ['0x0']); } // any reply will do, even a refusal
    return false;
  }
}
