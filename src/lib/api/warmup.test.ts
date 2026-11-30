import { ADMIN_WRITE_WARM_INTERVAL_MS, warmAdminWrite } from "./warmup";

describe("warmAdminWrite", () => {
  it("never pings from tests", () => {
    expect(warmAdminWrite(0)).toBe(false);
    expect(warmAdminWrite(ADMIN_WRITE_WARM_INTERVAL_MS * 10)).toBe(false);
  });
});
