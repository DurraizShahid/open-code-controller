#!/usr/bin/env node

/**
 * Health check for Railway analytics-system services.
 * Run: node scripts/check-analytics-health.mjs
 * 
 * Exit codes:
 *   0 = all healthy
 *   1 = one or more checks failed
 */

const SWETRIX_URL = "https://swetrix-proxy-production.up.railway.app";
const GLITCHTIP_URL = "https://glitchtip-web-production-8fd0.up.railway.app";

const CHECKS = [
  {
    name: "GlitchTip dashboard",
    url: GLITCHTIP_URL,
    expectedStatus: 200,
  },
  {
    name: "Swetrix proxy (FE redirect)",
    url: SWETRIX_URL,
    expectedStatus: [200, 302],
    followRedirect: true,
  },
  {
    name: "Swetrix API /backend/ping",
    url: `${SWETRIX_URL}/backend/ping`,
    expectedStatus: [200, 404],
    // 404 is acceptable (endpoint exists but may redirect depending on routing)
    // We're primarily checking the connection isn't timing out
  },
  {
    name: "Swetrix API /backend (reachable)",
    url: `${SWETRIX_URL}/backend/`,
    expectedStatus: [200, 301, 302, 404],
  },
];

let allPassed = true;
let results = [];

for (const check of CHECKS) {
  const expected = Array.isArray(check.expectedStatus) 
    ? check.expectedStatus 
    : [check.expectedStatus];

  try {
    const response = await fetch(
      check.url,
      { redirect: check.followRedirect ? "follow" : "manual" }
    );
    
    const status = response.status;
    const passed = expected.includes(status);

    if (passed) {
      results.push({ name: check.name, status: "PASS", detail: `${status}` });
    } else {
      results.push({ name: check.name, status: "FAIL", detail: `Expected ${expected.join("|")}, got ${status}` });
      allPassed = false;
    }
  } catch (err) {
    results.push({ name: check.name, status: "FAIL", detail: err.message });
    allPassed = false;
  }
}

// Print results
const passCount = results.filter(r => r.status === "PASS").length;
const failCount = results.filter(r => r.status === "FAIL").length;

console.log(`\n  Railway Analytics — Health Check\n`);
console.log(`  ${passCount} passed, ${failCount} failed\n`);

for (const r of results) {
  const icon = r.status === "PASS" ? "✓" : "✗";
  console.log(`  ${icon} ${r.name}: ${r.status} (${r.detail})`);
}

console.log(`\n  Swetrix:    ${SWETRIX_URL}`);
console.log(`  GlitchTip:  ${GLITCHTIP_URL}\n`);

process.exit(allPassed ? 0 : 1);
