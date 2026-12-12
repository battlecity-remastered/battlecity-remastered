import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { connect, evaluate } from "./cdp.mjs";

const [label, copy = "crop"] = process.argv.slice(2);
assert.ok(["full", "crop"].includes(copy), "Expected full or crop");
assert.ok(
    label && /^[a-zA-Z0-9_-]+$/.test(label),
    "Supply a new evidence label",
);
const root = "docs/performance/evidence/" + label;
const debug = process.env.PERF_CDP ?? "http://127.0.0.1:9223";
const url = process.env.PERF_URL ?? "http://127.0.0.1:8221";
const tab = await (
    await fetch(debug + "/json/new?about:blank", { method: "PUT" })
).json();
const client = await connect(tab.webSocketDebuggerUrl);
const errors = [];
client.on("Runtime.exceptionThrown", (e) => errors.push(e.exceptionDetails));
client.on("Runtime.consoleAPICalled", (e) => {
    if (e.type === "error")
        errors.push(e.args.map((a) => a.value ?? a.description));
});
try {
    await client.send("Runtime.enable");
    await client.send("Emulation.setDeviceMetricsOverride", {
        width: 1280,
        height: 720,
        deviceScaleFactor: 1,
        mobile: false,
    });
    await client.send("Page.navigate", {
        url: url + "/performance.html?demo=1",
    });
    for (let i = 0; i < 240 && !errors.length; i++) {
        if (await evaluate(client, "!!window.benchmark?.ready")) break;
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    assert.deepEqual(errors, []);
    const data = await evaluate(
        client,
        `window.benchmark.shadows(${copy === "crop"})`,
        true,
    );
    assert.deepEqual(errors, []);
    const hits = data.samples.filter(
        (r) =>
            r.status === "hit" &&
            r.frame >= 8 &&
            !data.comparisons.some((c) => c.frame === r.frame),
    );
    const median = (values) => {
        const ordered = values.sort((a, b) => a - b);
        return (
            (ordered[Math.floor((ordered.length - 1) / 2)] +
                ordered[Math.floor(ordered.length / 2)]) /
            2
        );
    };
    const controls = new Map(
        data.samples
            .filter((r) => r.mode === "control")
            .map((r) => [r.frame, r]),
    );
    data.medianSaving = Object.fromEntries(
        ["cpu", "gpu", "calls", "triangles"].map((k) => [
            k,
            median(hits.map((r) => controls.get(r.frame)[k] - r[k])),
        ]),
    );
    console.log(hits.length, "timed hits", data.medianSaving);
    await mkdir(root);
    await writeFile(
        root + "/shadows.json",
        JSON.stringify(data, null, 2) + "\n",
    );
    console.log(
        data.gpu,
        data.comparisons,
        Object.fromEntries(
            ["hit", "fill", "moving"].map((s) => [
                s,
                data.samples.filter((r) => r.status === s).length,
            ]),
        ),
    );
    assert.equal(data.comparisons.length, 10);
    assert.ok(data.comparisons.every((r) => r.different === 0));
    assert.ok(hits.length > 0);
    assert.deepEqual(data.mapSize, [2048, 2048]);
    assert.deepEqual(data.framebuffer, [1280, 720]);
    const status = new Map(
        data.samples
            .filter((r) => r.mode === "candidate")
            .map((r) => [r.frame, r.status]),
    );
    assert.equal(status.size, 120);
    for (let frame = 40; frame < 60; frame++)
        assert.equal(status.get(frame), "moving");
    for (const frame of [1, 60, 72]) assert.equal(status.get(frame), "fill");
} finally {
    client.close();
    await fetch(debug + "/json/close/" + tab.id);
}
