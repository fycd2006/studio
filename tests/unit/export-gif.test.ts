import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildRotationGifFrames,
  encodeRgbaFramesToGif,
} from "../../src/lib/export-gif";
import { REST } from "../../src/lib/rotation-itinerary";
import type { RotationTableData } from "../../src/types/plan";

function makeSolidFrame(
  width: number,
  height: number,
  rgba: [number, number, number, number],
  delayMs: number,
) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) {
    data[i] = rgba[0];
    data[i + 1] = rgba[1];
    data[i + 2] = rgba[2];
    data[i + 3] = rgba[3];
  }
  return { data, width, height, delayMs };
}

describe("buildRotationGifFrames", () => {
  it("回傳多輪結構化資料，含對戰資訊與休息狀態", () => {
    const table: RotationTableData = {
      id: "tbl-1",
      campId: "camp-1",
      ownerId: "owner-1",
      title: "大地闖關跑關表",
      day: "Day 1",
      stations: [
        { id: "s1", name: "水火箭", location: "操場", lead: "小明", assistant: "" },
        { id: "s2", name: "電路迷宮", location: "<b>中庭</b>", lead: "小華", assistant: "" },
      ],
      rounds: [
        { cells: ["第 1 小隊 vs 第 2 小隊", REST] },
        { cells: ["第 3 小隊 vs 第 1 小隊", "第 2 小隊"] },
      ],
      teamOrders: [
        { id: "t1", name: "第 1 小隊", stations: ["s1", "s1"] },
        { id: "t2", name: "第 2 小隊", stations: ["s1", "s2"] },
        { id: "t3", name: "第 3 小隊", stations: [REST, "s1"] },
      ],
    };

    const frames = buildRotationGifFrames(table);
    assert.equal(frames.length, 2);

    assert.equal(frames[0].roundLabel, "第 1 輪");
    assert.equal(frames[0].roundIndex, 0);
    assert.equal(frames[0].totalRounds, 2);
    assert.deepEqual(frames[0].rows, [
      {
        teamName: "第 1 小隊",
        stationLabel: "水火箭",
        detail: "vs 第 2 小隊",
        location: "操場",
        isRest: false,
      },
      {
        teamName: "第 2 小隊",
        stationLabel: "水火箭",
        detail: "vs 第 1 小隊",
        location: "操場",
        isRest: false,
      },
      {
        teamName: "第 3 小隊",
        stationLabel: "休息",
        detail: "",
        location: "",
        isRest: true,
      },
    ]);

    assert.equal(frames[1].roundLabel, "第 2 輪");
    assert.equal(frames[1].roundIndex, 1);
    assert.equal(frames[1].totalRounds, 2);
    assert.equal(frames[1].rows[1].stationLabel, "電路迷宮");
    assert.equal(frames[1].rows[1].location, "中庭");
    assert.equal(frames[1].rows[1].isRest, false);
  });

  it("沒有輪次時回傳空陣列", () => {
    const emptyTable: RotationTableData = {
      id: "tbl-empty",
      campId: "camp-1",
      ownerId: "owner-1",
      title: "空表",
      day: "Day 2",
      stations: [],
      rounds: [],
      teamOrders: [],
    };

    assert.deepEqual(buildRotationGifFrames(emptyTable), []);
  });
});

describe("encodeRgbaFramesToGif", () => {
  it("將合成 RGBA 影格編碼為合法的 GIF89a 位元組", async () => {
    const bytes = await encodeRgbaFramesToGif([
      makeSolidFrame(8, 6, [246, 242, 235, 255], 750), // #F6F2EB
      makeSolidFrame(8, 6, [192, 63, 12, 255], 1200),  // #C03F0C
    ]);

    assert.ok(bytes instanceof Uint8Array);
    assert.ok(bytes.length > 20);
    // GIF89a signature: 0x47 0x49 0x46 0x38 0x39 0x61
    assert.deepEqual(Array.from(bytes.slice(0, 6)), [0x47, 0x49, 0x46, 0x38, 0x39, 0x61]);
    // GIF trailer byte: 0x3B
    assert.equal(bytes[bytes.length - 1], 0x3b);
  });

  it("沒有影格時應拋出錯誤", async () => {
    await assert.rejects(() => encodeRgbaFramesToGif([]));
  });
});
