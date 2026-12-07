import { describe, expect, it } from "vitest";
import { isPublicPath } from "./access";

describe("isPublicPath", () => {
  it("lets the sign-in page, its form target and the health check through", () => {
    expect(isPublicPath("/login")).toBe(true);
    expect(isPublicPath("/auth/sign-in")).toBe(true);
    expect(isPublicPath("/api/health")).toBe(true);
  });

  it("protects everything else, including paths that only look similar", () => {
    for (const pathname of ["/", "/orders", "/orders/1", "/customers", "/api/orders", "/login/extra", "/api/health/details", "/auth/sign-out"]) {
      expect(isPublicPath(pathname)).toBe(false);
    }
  });
});
