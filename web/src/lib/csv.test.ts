import { toCsv } from "./csv";

describe("toCsv", () => {
  it("quotes commas, quotes and line breaks (RFC 4180)", () => {
    const csv = toCsv([{ a: "x,y", b: 'say "hi"', c: "line\nbreak", d: null }]);
    expect(csv).toBe('a,b,c,d\r\n"x,y","say ""hi""","line\nbreak",');
  });
  it("keeps the requested column order", () => {
    expect(toCsv([{ a: 1, b: 2 }], ["b", "a"])).toBe("b,a\r\n2,1");
  });
  it("returns an empty string for no rows", () => {
    expect(toCsv([])).toBe("");
  });
});
