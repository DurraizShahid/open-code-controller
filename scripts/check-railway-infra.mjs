#!/usr/bin/env node

/**
 * Railway infrastructure health check.
 * Verifies all services in the analytics-system project are running.
 * 
 * Run: railway link --project analytics-system first, then:
 *   node scripts/check-railway-infra.mjs
 * 
 * Exit codes:
 *   0 = all services healthy
 *   1 = one or more services unhealthy
 */

import { execSync } from "child_process";

const REQUIRED_SERVICES = [
  "Postgres",
  "Redis",
  "glitchtip-web",
  "clickhouse",
  "swetrix-api",
  "swetrix-fe",
  "swetrix-proxy",
];

console.log(`\n  Railway Infrastructure — Service Status\n`);

let allHealthy = true;

try {
  const output = execSync("railway service list --json", {
    encoding: "utf-8",
    timeout: 15000,
  });

  const services = JSON.parse(output);
  const serviceMap = {};
  for (const s of services) {
    serviceMap[s.name] = s;
  }

  for (const name of REQUIRED_SERVICES) {
    const svc = serviceMap[name];
    if (!svc) {
      console.log(`  ✗ ${name}: NOT FOUND`);
      allHealthy = false;
      continue;
    }

    const healthy = svc.status === "SUCCESS" && !svc.deploymentStopped;
    const replicas = svc.replicas?.running ?? 0;
    const label = healthy ? "✓" : "✗";
    const statusText = svc.status === "SUCCESS" 
      ? `running (${replicas} replica(s))${svc.deploymentStopped ? ", STOPPED" : ""}`
      : svc.status;

    console.log(`  ${label} ${name}: ${statusText}`);

    if (!healthy) {
      allHealthy = false;
    }
  }

  // Check domains
  console.log(`\n  Public Domains:`);
  for (const s of services) {
    if (s.url) {
      console.log(`    ${s.name}: ${s.url}`);
    }
  }

  // Summary
  const healthyCount = services.filter(s => s.status === "SUCCESS" && !s.deploymentStopped).length;
  const totalCount = services.length;
  console.log(`\n  ${healthyCount}/${totalCount} services healthy\n`);

  process.exit(allHealthy ? 0 : 1);
} catch (err) {
  console.error(`\n  ✗ Failed to check infrastructure: ${err.message}`);
  console.error(`\n  Make sure you're logged in and linked to the analytics-system project:`);
  console.error(`    railway login`);
  console.error(`    railway link --project analytics-system\n`);
  process.exit(1);
}
