#!/usr/bin/env node
require('dotenv').config();

const redisClient = require('../src/config/redis');

const iterations = Number(process.env.BENCHMARK_ITERATIONS || 100);
const backendDelayMs = Number(process.env.BENCHMARK_DELAY_MS || 20);
const cacheKey = 'benchmark:latency:notes-list';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function simulateBackendCall() {
  await sleep(backendDelayMs);
  return {
    success: true,
    items: Array.from({ length: 5 }, (_, index) => ({ id: index + 1, title: `note-${index + 1}` })),
  };
}

async function benchmarkWithoutCache() {
  const latencies = [];

  for (let index = 0; index < iterations; index += 1) {
    const start = process.hrtime.bigint();
    await simulateBackendCall();
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    latencies.push(elapsedMs);
  }

  const total = latencies.reduce((sum, value) => sum + value, 0);
  return {
    averageMs: total / latencies.length,
    minMs: Math.min(...latencies),
    maxMs: Math.max(...latencies),
  };
}

async function benchmarkWithCache() {
  await redisClient.del(cacheKey);
  const warmupResult = await simulateBackendCall();
  await redisClient.setEx(cacheKey, 300, JSON.stringify(warmupResult));

  const latencies = [];

  for (let index = 0; index < iterations; index += 1) {
    const start = process.hrtime.bigint();
    const cachedValue = await redisClient.get(cacheKey);
    if (cachedValue === null) {
      throw new Error('Expected cached value to be present');
    }
    const elapsedMs = Number(process.hrtime.bigint() - start) / 1e6;
    latencies.push(elapsedMs);
  }

  const total = latencies.reduce((sum, value) => sum + value, 0);
  return {
    averageMs: total / latencies.length,
    minMs: Math.min(...latencies),
    maxMs: Math.max(...latencies),
  };
}

async function main() {
  console.log(`Starting latency benchmark over ${iterations} iterations with backend delay ${backendDelayMs}ms...`);

  await redisClient.connect();
  await redisClient.del(cacheKey);

  const withoutCache = await benchmarkWithoutCache();
  const withCache = await benchmarkWithCache();

  console.log('\nLatency summary');
  console.log('----------------');
  console.log(`Without Redis cache: avg=${withoutCache.averageMs.toFixed(3)}ms min=${withoutCache.minMs.toFixed(3)}ms max=${withoutCache.maxMs.toFixed(3)}ms`);
  console.log(`With Redis cache:    avg=${withCache.averageMs.toFixed(3)}ms min=${withCache.minMs.toFixed(3)}ms max=${withCache.maxMs.toFixed(3)}ms`);
  console.log(`Improvement: ${(withoutCache.averageMs - withCache.averageMs).toFixed(3)}ms faster on average`);

  await redisClient.quit();
}

main().catch((error) => {
  console.error('Latency benchmark failed:', error.message);
  process.exitCode = 1;
});
