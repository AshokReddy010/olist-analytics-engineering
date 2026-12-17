import { change, count, label, money, month, pct } from "./format";

describe("format", () => {
  it("shows large amounts compactly and small ones exactly", () => {
    expect(money(15_684_000)).toBe("R$15.68M");
    expect(money(160.18)).toBe("R$160.18");
    expect(money(63_984.99)).toBe("R$63.98K");
    expect(money(null)).toBe("–");
  });
  it("formats relative changes, rate differences and score differences differently", () => {
    expect(change(0.546, "relative")).toBe("+54.6%");
    expect(change(-0.007, "points")).toBe("−0.7 pts");
    expect(change(0.12, "score")).toBe("+0.12");
    expect(change(0, "relative")).toBe("±0.0%");
    expect(change(null, "relative")).toBe("–");
  });
  it("formats counts, rates, months and labels", () => {
    expect(count(97910)).toBe("97,910");
    expect(pct(0.068)).toBe("6.8%");
    expect(month("2018-03-01")).toBe("Mar 2018");
    expect(label("bed_bath_table")).toBe("Bed bath table");
  });
});
