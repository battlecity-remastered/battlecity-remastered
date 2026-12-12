import test from "node:test";
import assert from "node:assert/strict";
import { createClientState } from "../src/app/state.js";
import { createPlayerCollisionWorld } from "../src/gameplay/player-movement.js";
import { createLiveRadarSites } from "../src/render/three/inventory-radar.js";
import { createLobbyManager } from "../src/ui/lobby/LobbyManager.js";

function city() {
  const state = createClientState();
  state.local.city = 1;
  state.buildings.set("shared", {
    id: "shared",
    tileX: 1,
    tileY: 2,
    type: 100,
    cityId: 1,
    health: 10,
    maxHealth: 10,
    population: 0,
    ownerId: "m",
  });
  return state;
}

test("collision snapshots survive replay, same-size replacements and in-place moves", () => {
  const state = city();
  state.defenses.set("d", {
    id: "d",
    tileX: 3,
    tileY: 4,
    type: 10,
    cityId: 1,
    health: 10,
    maxHealth: 10,
    ownerId: "m",
  });
  const read = () => createPlayerCollisionWorld(state).blocks;
  const initial = read();
  const building = state.buildings.get("shared")!;
  building.health--;
  assert.equal(read(), initial);
  building.type = 300;
  assert.equal(read()[0]!.height, 144);
  assert.equal(initial[0]!.height, 96);
  state.defenses.get("d")!.tileY++;
  assert.equal(read()[1]!.y, 240);
  assert.equal(initial[1]!.y, 192);
  state.buildings.clear();
  state.buildings.set("b", { ...building, id: "b", tileX: 10 });
  assert.equal(read()[0]!.x, 480);
  state.defenses.clear();
  assert.equal(read().length, 1);
  state.buildings.clear();
  assert.deepEqual(read(), []);
});

class ElementStub extends EventTarget {
  style = {};
  dataset = {};
  className = "";
  textContent = "";
  classList = { add() {}, toggle() {} };
  children: ElementStub[] = [];
  parentElement?: ElementStub;
  attrs = new Map<string, string>();
  setAttribute(k: string, v: string) {
    this.attrs.set(k, v);
  }
  appendChild(node: ElementStub) {
    node.parentElement = this;
    this.children.push(node);
  }
  append(...nodes: ElementStub[]) {
    nodes.forEach((n) => this.appendChild(n));
  }
  replaceChildren() {
    this.children = [];
  }
  remove() {
    if (this.parentElement)
      this.parentElement.children = this.parentElement.children.filter(
        (n) => n !== this,
      );
  }
}

function mockDocument(t: test.TestContext) {
  const nodes: ElementStub[] = [];
  const createElement = () => {
    const node = new ElementStub();
    nodes.push(node);
    return node;
  };
  for (const [key, value] of Object.entries({
    document: {
      createElement,
      createElementNS: createElement,
      getElementById: () => null,
      head: new ElementStub(),
    },
    window: Object.assign(new EventTarget(), { location: { search: "" } }),
  })) {
    const descriptor = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value, configurable: true });
    t.after(() => {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  return nodes;
}

test("radar reuses local and full markers and independently removes matching IDs", (t) => {
  mockDocument(t);
  const state = city(),
    local = new ElementStub(),
    full = new ElementStub();
  state.remotePlayers.set("shared", {
    id: "shared",
    city: 2,
    x: 0,
    y: 0,
    direction: 0,
  });
  const sync = createLiveRadarSites(
    local as unknown as Element,
    full as unknown as Element,
  );
  sync(state, { x: 0, y: 0 });
  const first = local.children[0]!,
    map = full.children[0]!;
  assert.equal(local.children.length, 2);
  assert.equal(first.attrs.get("visibility"), "visible");
  const site = state.buildings.get("shared")!;
  site.tileX = 80;
  site.cityId = 2;
  state.remotePlayers.get("shared")!.cloakedUntil = Date.now() + 5000;
  sync(state, { x: 0, y: 0 });
  assert.equal(local.children.length, 1);
  assert.equal(full.children.length, 1);
  assert.equal(local.children[0], first);
  assert.equal(full.children[0], map);
  assert.equal(first.attrs.get("visibility"), "hidden");
  assert.equal(map.attrs.get("cx"), "81.5");
  assert.equal(map.attrs.get("fill"), "#e3a26d");
  state.buildings.clear();
  sync(state, { x: 0, y: 0 });
  assert.equal(local.children.length + full.children.length, 0);
});

test("hidden lobby processes status but defers finance reads until shown", (t) => {
  const nodes = mockDocument(t);
  t.mock.method(globalThis, "fetch", async () => ({ ok: false }));
  const state = city();
  state.ui.showIntroModal = false;
  const reads = t.mock.method(state.cityFinance, "entries");
  const lobby = createLobbyManager(
    state,
    null,
    new ElementStub() as unknown as HTMLElement,
  );
  try {
    state.local.id = "me";
    state.lobby.deniedReason = "busy";
    lobby.render();
    assert.equal(reads.mock.callCount(), 0);
    assert.equal(
      nodes.find((n) => n.className === "lobby-status")?.textContent,
      "Join denied: busy",
    );
    state.local.id = null;
    lobby.render();
    assert.equal(reads.mock.callCount(), 1);
  } finally {
    lobby.dispose();
  }
});
