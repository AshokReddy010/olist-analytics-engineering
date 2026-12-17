import { snapshotKey } from "./client";

describe("snapshotKey", () => {
  it("sorts query parameters so the same request always finds the same recording", () => {
    const a = snapshotKey(new URL("http://x/base/api/sales/breakdown?state=SP&by=category"));
    const b = snapshotKey(new URL("http://x/api/sales/breakdown?by=category&state=SP"));
    expect(a).toBe("/api/sales/breakdown?by=category&state=SP");
    expect(b).toBe(a);
  });
});
