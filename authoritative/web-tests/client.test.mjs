import assert from "node:assert/strict";
import { afterAll, beforeAll, test } from "bun:test";

// client.js is the page script, so it runs here against a minimal page and transport.
const elements = new Map();
const windowTarget = new EventTarget();
const transports = [];
const originals = {};

function element(selector) {
  if (!elements.has(selector)) {
    const target = new EventTarget();
    target.value = "";
    target.textContent = "";
    target.blur = () => {};
    target.getContext = () => new Proxy({}, { get: () => () => {}, set: () => true });
    elements.set(selector, target);
  }
  return elements.get(selector);
}

function welcomeFrame(playerId) {
  const bytes = new Uint8Array(18);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, 1);
  view.setUint8(1, 3);
  view.setUint32(2, playerId);
  view.setUint16(6, 20);
  view.setUint8(8, 16);
  return bytes;
}

class FakeWebTransport {
  constructor() {
    this.isClosed = false;
    this.sent = [];
    this.waiting = [];
    this.ready = new Promise((resolve, reject) => {
      this.accept = resolve;
      this.refuse = reject;
    });
    this.closed = new Promise(() => {});
    this.incomingUnidirectionalStreams = new ReadableStream({
      start: (controller) =>
        controller.enqueue(new ReadableStream({ start: (stream) => stream.enqueue(welcomeFrame(7)) })),
    });
    this.datagrams = {
      readable: new ReadableStream(),
      writable: new WritableStream({
        write: (bytes) => {
          this.sent.push(bytes);
          for (const resolve of this.waiting.splice(0)) resolve(bytes);
        },
      }),
    };
    transports.push(this);
  }

  nextInput() {
    return new Promise((resolve) => this.waiting.push(resolve)).then((bytes) => {
      const view = new DataView(bytes.buffer);
      return { horizontal: view.getInt8(6), vertical: view.getInt8(7) };
    });
  }

  close() {
    this.isClosed = true;
    this.refuse(new Error("closed before ready"));
  }
}

function key(type, code, target = null) {
  const event = new Event(type, { cancelable: true });
  Object.defineProperties(event, { code: { value: code }, target: { value: target } });
  windowTarget.dispatchEvent(event);
  return event;
}

function submit() {
  element("#connect-form").dispatchEvent(new Event("submit", { cancelable: true }));
  return new Promise((resolve) => setTimeout(resolve));
}

beforeAll(async () => {
  const globals = {
    document: { querySelector: element },
    window: windowTarget,
    WebTransport: FakeWebTransport,
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
  };
  for (const [name, value] of Object.entries(globals)) {
    originals[name] = Object.getOwnPropertyDescriptor(globalThis, name);
    Object.defineProperty(globalThis, name, { configurable: true, value, writable: true });
  }
  await import("../web/client.js");
});

afterAll(() => {
  element("#disconnect").dispatchEvent(new Event("click"));
  for (const [name, descriptor] of Object.entries(originals)) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete globalThis[name];
  }
});

test("movement letters can be typed into the endpoint field", () => {
  const typed = ["KeyW", "KeyA", "KeyS", "KeyD"].map((code) => key("keydown", code, element("#endpoint")));
  assert.deepEqual(typed.map((event) => event.defaultPrevented), [false, false, false, false]);
  assert.equal(key("keydown", "KeyW").defaultPrevented, true);
  key("keyup", "KeyW");
});

test("a superseded connection attempt does not close its replacement", async () => {
  await submit();
  await submit();
  const [first, second] = transports.slice(-2);
  assert.equal(first.isClosed, true);
  assert.equal(second.isClosed, false);
});

test("losing window focus releases held movement keys", async () => {
  await submit();
  const transport = transports.at(-1);
  transport.accept();
  key("keydown", "KeyD");
  assert.deepEqual(await transport.nextInput(), { horizontal: 1, vertical: 0 });

  // The browser delivers no keyup for a key released while another window has focus.
  windowTarget.dispatchEvent(new Event("blur"));
  assert.deepEqual(await transport.nextInput(), { horizontal: 0, vertical: 0 });
});
