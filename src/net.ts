// Talks to a chain's servers. Nodes asks one question at a time and moves on when a server fails.
// Line is one live connection that carries every watched coin of a chain.
import * as z from 'zod';

const TIMEOUT_MS = 5000;
const AVOID_MS = 2000, AVOID_MOST_MS = 300_000; // a server that fails is left alone, twice as long each time
const QUIET_MS = 20_000; // silence after which a live connection has to prove it still works
const OPEN_MS = 10_000; // time to connect, and to confirm what was asked for
const STEADY_MS = 20_000; // a connection that dies sooner than this means the server is refusing

// Where to ask. own: the user's servers, which replace every public one.
export interface Servers { own?: string[]; calls?: string[]; live: string[] }

// Asks a chain one question and checks the shape of the answer. Null when every server that answered had nothing to say.
export type Call = <T>(answer: z.ZodType<T>, method: string, params?: unknown[], urls?: string[]) => Promise<T | null>;

export class Busy extends Error {
  readonly retryAfter: number; // seconds
  constructor(message: string, retryAfter: number) { super(message); this.retryAfter = retryAfter; }
}

export const reason = (error: unknown) => (error instanceof Error ? error.message : String(error));

const Answer = z.union([
  z.object({ error: z.object({ message: z.string().default('no reason given') }) }),
  z.object({ result: z.unknown() }).refine((answer) => 'result' in answer),
]);

export class Nodes {
  private readonly name: string;
  private readonly own: string[] | undefined;
  private readonly calls: string[];
  private readonly live: string[];
  private readonly strikes = new Map<string, number>();
  private readonly avoidUntil = new Map<string, number>();

  constructor(name: string, { own, calls = [], live }: Servers) {
    this.name = name;
    this.own = own;
    this.calls = calls;
    this.live = live;
  }

  failed(url: string) {
    const strikes = (this.strikes.get(url) ?? 0) + 1;
    this.strikes.set(url, strikes);
    this.avoidUntil.set(url, Date.now() + Math.min(AVOID_MS * 2 ** (strikes - 1), AVOID_MOST_MS));
  }
  worked(url: string) { this.strikes.set(url, 0); }
  private isBad(url: string) { return Date.now() < (this.avoidUntil.get(url) ?? 0); }

  // Working servers first, then ones not already in use, then the order they are listed in.
  private best(urls: string[], used?: string) {
    const strikes = (url: string) => this.strikes.get(url) ?? 0;
    return urls.toSorted((a, b) => Number(this.isBad(a)) - Number(this.isBad(b)) || Number(a === used) - Number(b === used) || strikes(a) - strikes(b));
  }

  // Undefined while every server is being left alone.
  liveUrl(used?: string) { return this.best(this.live, used).find((url) => !this.isBad(url)); }

  call: Call = async (shape, method, params = [], urls = this.calls) => {
    let failure: unknown, empty = false;
    for (const url of this.best(this.own ?? urls)) {
      try {
        const response = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }), signal: AbortSignal.timeout(TIMEOUT_MS) });
        const { success, data: answer } = Answer.safeParse(await response.json().catch(() => null));
        if (response.status === 429) throw new Busy(`the ${this.name} feed is busy`, Math.min(Number(response.headers.get('retry-after')) || 2, 12));
        if (!success) throw new Error(`the ${this.name} feed answered ${response.status}`);
        if ('error' in answer) { this.worked(url); failure = new Error(answer.error.message); continue; } // this server cannot answer this question, but it works
        if (answer.result === null) { this.worked(url); empty = true; continue; }
        const result = shape.safeParse(answer.result);
        if (!result.success) throw new Error(`the ${this.name} feed sent an answer I cannot read`);
        this.worked(url);
        return result.data;
      } catch (error) { this.failed(url); failure = error; }
    }
    if (empty) return null;
    throw failure ?? new Error(`no server is set up for ${this.name}`);
  };
}

// For questions that always have an answer.
export async function must<T>(asked: Promise<T | null>): Promise<T> {
  const answer = await asked;
  if (answer === null) throw new Error('the feed sent an empty answer');
  return answer;
}

// ---------- live connections ----------

export interface Ask { method: string; params: unknown[] }

const Message = z.object({
  id: z.union([z.number(), z.string(), z.null()]).optional(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string().default('no reason given') }).nullish(),
  params: z.object({ subscription: z.union([z.string(), z.number()]), result: z.unknown() }).optional(),
});
const Subscription = z.union([z.string(), z.number()]);
type Subscription = z.infer<typeof Subscription>;

export class Line<W extends Ask> {
  readonly url: string;
  readonly opened = Date.now();
  private readonly unsubscribe: string;
  private readonly socket: WebSocket;
  private readonly asked = new Map<string, { id: number; at: number; sub?: Subscription }>(); // sub = the server's number for it, once confirmed
  private readonly keys = new Map<Subscription, string>();
  private wanted = new Map<string, W>();
  private nextId = 1;
  private heard = Date.now();
  private pinged = 0;
  private answers = false;

  constructor(url: string, unsubscribe: string, onEvent: (wanted: W, update: unknown) => void, onLost: () => void) {
    this.url = url;
    this.unsubscribe = unsubscribe;
    this.socket = new WebSocket(url.replace(/^http/, 'ws'));
    this.socket.addEventListener('open', () => { this.heard = Date.now(); this.sync(this.wanted); });
    this.socket.addEventListener('message', ({ data }) => { try { this.receive(Message.parse(JSON.parse(String(data))), onEvent); } catch (error) { console.log('unreadable update:', reason(error)); } });
    this.socket.addEventListener('close', onLost);
    this.socket.addEventListener('error', onLost);
  }

  private get ready() { return this.socket.readyState === 1; }
  get steady() { return Date.now() - this.opened > STEADY_MS; }
  get isLive() { return this.ready && this.asked.size > 0 && [...this.asked.values()].every((entry) => entry.sub !== undefined); }
  close() { try { this.socket.close(); } catch {} }
  private send(id: number, method: string, params: unknown[]) { this.socket.send(JSON.stringify({ jsonrpc: '2.0', id, method, params })); }

  // Asks for what is new and drops what is no longer wanted.
  sync(wanted: Map<string, W>) {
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

  private receive({ id, result, error, params }: z.infer<typeof Message>, onEvent: (wanted: W, update: unknown) => void) {
    this.heard = Date.now();
    if (id === 0) this.answers = true;
    if (id !== undefined) {
      const [key, entry] = [...this.asked].find(([, entry]) => entry.id === id) ?? [];
      if (!key || !entry) return;
      if (error) { console.log('subscription refused:', error.message); return this.close(); }
      entry.sub = Subscription.parse(result);
      this.keys.set(entry.sub, key);
      return;
    }
    const wanted = params && this.wanted.get(this.keys.get(params.subscription) ?? '');
    if (wanted) onEvent(wanted, params.result);
  }

  // A connection can look open long after it died. One that used to answer and stopped is dead.
  isDead(): boolean {
    if (!this.ready) return Date.now() - this.opened > OPEN_MS;
    if ([...this.asked.values()].some((entry) => entry.sub === undefined && Date.now() - entry.at > OPEN_MS)) return true;
    if (this.pinged > this.heard) return this.answers;
    if (Date.now() - this.heard > QUIET_MS) { this.pinged = Date.now(); this.send(0, this.unsubscribe, ['0x0']); } // any reply will do, even a refusal
    return false;
  }
}
