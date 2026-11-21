import assert from "node:assert/strict";
import test from "node:test";
import {
  computeFilterMargin,
  encodeDisplacement,
  isLiquidGlassSupported,
  resolveBorderRadius,
} from "../src/liquidGlass.ts";

test("isLiquidGlassSupported gates strictly on Chromium engines", () => {
  assert.equal(isLiquidGlassSupported({ userAgentData: { brands: [{ brand: "Chromium" }] } }), true);
  assert.equal(isLiquidGlassSupported({ userAgentData: { brands: [{ brand: "Google Chrome" }] } }), true);
  assert.equal(isLiquidGlassSupported({ userAgentData: { brands: [{ brand: "Microsoft Edge" }] } }), true);
  assert.equal(isLiquidGlassSupported({ userAgentData: { brands: [{ brand: "Safari" }] } }), false);
  assert.equal(
    isLiquidGlassSupported({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
    }),
    true,
  );
  assert.equal(
    isLiquidGlassSupported({
      userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15",
    }),
    false,
  );
  assert.equal(
    isLiquidGlassSupported({
      userAgent: "Mozilla/5.0 (X11; Linux x86_64; rv:132.0) Gecko/20100101 Firefox/132.0",
    }),
    false,
  );
  assert.equal(isLiquidGlassSupported(undefined), false);
});

test("resolveBorderRadius parses px and percent values and clamps to half the shorter side", () => {
  assert.equal(resolveBorderRadius("14px", 200, 100), 14);
  assert.equal(resolveBorderRadius("50%", 200, 80), 40);
  assert.equal(resolveBorderRadius("9999px", 200, 80), 40);
  assert.equal(resolveBorderRadius("invalid", 200, 80), 0);
  assert.equal(resolveBorderRadius("14px", 0, 80), 0);
});

test("computeFilterMargin expands past edge displacement and blur spread", () => {
  assert.equal(computeFilterMargin(10, 2), 10 / 2 + 3 * 2 * 0.35);
  assert.equal(computeFilterMargin(0, 0), 0);
});

test("encodeDisplacement subtracts feDisplacementMap neutral-128 bias and clamps bytes", () => {
  const scale = 20;
  const bias = scale * (128 / 255 - 0.5);
  assert.equal(encodeDisplacement(0, scale), 127);
  assert.equal(encodeDisplacement(bias, scale), 128);
  assert.equal(encodeDisplacement(100, scale), 255);
  assert.equal(encodeDisplacement(-100, scale), 0);
});
